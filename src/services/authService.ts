/**
 * VectorForge Auth, Token Economy & Admin Service
 *
 * Dual-mode architecture:
 *  - PRODUCTION (Supabase Configured): Real Supabase Auth (Email + Google + Facebook OAuth),
 *    server-side PostgreSQL RLS + atomic SECURITY DEFINER RPCs (`vf_get_my_account`,
 *    `vf_consume_tokens`, `vf_admin_list_users`, `vf_admin_update_user`, `vf_admin_recent_logs`).
 *  - LOCAL SANDBOX (when SUPABASE_URL & SUPABASE_ANON_KEY are blank):
 *    Full local preview on localhost/127.0.0.1 so Admins can test Signup (1,000 tokens),
 *    Daily 300 non-stacking refill, Token deduction, Zalo upgrade prompt, and Admin Dashboard
 *    immediately before deploying Supabase.
 */

import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import {
  DAILY_REFILL_FLOOR,
  INITIAL_SIGNUP_TOKENS,
  isAdminEmail,
  SUPABASE_ANON_KEY,
  SUPABASE_URL,
  TOKEN_ACTIONS,
  type TokenActionCode,
} from '../config/supabaseConfig';

export interface UserAccount {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string;
  authProvider: string;
  role: 'user' | 'admin' | 'guest';
  isGuest?: boolean;
  tokens: number;
  totalTokensSpent: number;
  totalActions: number;
  lastRefillDay: string; // YYYY-MM-DD (VN UTC+7)
  planTier: 'free' | 'pro' | 'unlimited';
  planExpiresAt: string | null;
  isBanned: boolean;
  adminNote: string;
  createdAt: string;
  lastActiveAt: string;
}

export interface UsageLogEntry {
  id: string;
  userId: string;
  userEmail: string;
  actionCode: string;
  actionLabel: string;
  cost: number;
  balanceAfter: number;
  createdAt: string;
}

export interface ConsumeResult {
  ok: boolean;
  reason?: 'NOT_AUTHENTICATED' | 'BANNED' | 'INSUFFICIENT_TOKENS';
  unlimited?: boolean;
  balance: number;
  required?: number;
  cost?: number;
  actionLabel?: string;
}

export interface AdminUserUpdateParams {
  targetId: string;
  addTokens?: number;
  setTokens?: number | null;
  planTier?: 'free' | 'pro' | 'unlimited' | null;
  extendDays?: number | null;
  isBanned?: boolean | null;
  adminNote?: string | null;
}

const LS_RUNTIME_SB_KEY = 'vf_runtime_supabase_cfg_v1';
const LS_SANDBOX_DB_KEY = 'vf_local_auth_db_v1';
const LS_SANDBOX_SESSION_KEY = 'vf_local_auth_session_v1';
const LS_GUEST_TRIAL_KEY = 'vf_guest_trial_account_v1';
const GUEST_INITIAL_TOKENS = 300;

interface LocalSandboxDb {
  users: (UserAccount & { passwordHash: string })[];
  logs: UsageLogEntry[];
}

function getVietnamDateString(): string {
  // Asia/Ho_Chi_Minh is UTC+7 year-round
  const vnNow = new Date(Date.now() + 7 * 3600 * 1000);
  return vnNow.toISOString().slice(0, 10);
}

export function getNextVietnamRefillCountdown(): string {
  const nowUtc = Date.now();
  const vnMs = nowUtc + 7 * 3600 * 1000;
  const msInDay = 24 * 3600 * 1000;
  const rem = msInDay - (vnMs % msInDay);
  const hrs = Math.floor(rem / 3600000);
  const mins = Math.floor((rem % 3600000) / 60000);
  return `${hrs} giờ ${mins} phút`;
}

export function isAccountUnlimited(acc: UserAccount | null | undefined): boolean {
  if (!acc) return false;
  if (acc.role === 'admin' || isAdminEmail(acc.email)) return true;
  if (acc.planTier === 'unlimited') return true;
  if (acc.planTier === 'pro') {
    if (!acc.planExpiresAt) return true;
    return new Date(acc.planExpiresAt).getTime() >= Date.now();
  }
  return false;
}

function getEffectiveSupabaseCreds(): { url: string; anonKey: string } {
  if (SUPABASE_URL.trim() && SUPABASE_ANON_KEY.trim()) {
    return { url: SUPABASE_URL.trim(), anonKey: SUPABASE_ANON_KEY.trim() };
  }
  try {
    const raw = localStorage.getItem(LS_RUNTIME_SB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed?.url && parsed?.anonKey) {
        return { url: String(parsed.url).trim(), anonKey: String(parsed.anonKey).trim() };
      }
    }
  } catch {
    // ignore
  }
  return { url: '', anonKey: '' };
}

export function isSupabaseConfigured(): boolean {
  const { url, anonKey } = getEffectiveSupabaseCreds();
  return Boolean(url.startsWith('https://') && anonKey.length > 20);
}

export function saveRuntimeSupabaseConfig(url: string, anonKey: string): void {
  if (!url.trim() || !anonKey.trim()) {
    localStorage.removeItem(LS_RUNTIME_SB_KEY);
  } else {
    localStorage.setItem(
      LS_RUNTIME_SB_KEY,
      JSON.stringify({ url: url.trim(), anonKey: anonKey.trim() })
    );
  }
  cachedClient = null;
}

export function getRuntimeSupabaseConfig(): { url: string; anonKey: string } {
  return getEffectiveSupabaseCreds();
}

let cachedClient: SupabaseClient | null = null;

function getSupabase(): SupabaseClient | null {
  const { url, anonKey } = getEffectiveSupabaseCreds();
  if (!url || !anonKey) return null;
  if (!cachedClient) {
    cachedClient = createClient(url, anonKey, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
        detectSessionInUrl: true,
      },
    });
  }
  return cachedClient;
}

function mapSupabaseRow(row: any): UserAccount {
  const email = String(row.email || '').toLowerCase();
  const isAdm = row.role === 'admin' || isAdminEmail(email);
  return {
    id: String(row.id),
    email,
    displayName: String(row.display_name || email.split('@')[0] || 'User'),
    avatarUrl: String(row.avatar_url || ''),
    authProvider: String(row.auth_provider || 'email'),
    role: isAdm ? 'admin' : 'user',
    tokens: Number(row.tokens ?? 0),
    totalTokensSpent: Number(row.total_tokens_spent ?? 0),
    totalActions: Number(row.total_actions ?? 0),
    lastRefillDay: String(row.last_refill_day || getVietnamDateString()),
    planTier: isAdm ? 'unlimited' : (row.plan_tier || 'free'),
    planExpiresAt: row.plan_expires_at || null,
    isBanned: Boolean(row.is_banned),
    adminNote: String(row.admin_note || ''),
    createdAt: String(row.created_at || new Date().toISOString()),
    lastActiveAt: String(row.last_active_at || new Date().toISOString()),
  };
}

function mapLogRow(row: any): UsageLogEntry {
  return {
    id: String(row.id),
    userId: String(row.user_id),
    userEmail: String(row.user_email),
    actionCode: String(row.action_code),
    actionLabel: String(row.action_label),
    cost: Number(row.cost ?? 0),
    balanceAfter: Number(row.balance_after ?? 0),
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

// ============================================================================
// LOCAL SANDBOX STORE (Used ONLY when Supabase URL/Key are not yet configured)
// ============================================================================

function simpleHash(pw: string): string {
  let h = 2166136261;
  for (let i = 0; i < pw.length; i++) {
    h ^= pw.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return `h_${(h >>> 0).toString(16)}`;
}

function loadSandboxDb(): LocalSandboxDb {
  try {
    const raw = localStorage.getItem(LS_SANDBOX_DB_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as LocalSandboxDb;
      if (Array.isArray(parsed.users) && Array.isArray(parsed.logs)) {
        return parsed;
      }
    }
  } catch {
    // ignore
  }
  const today = getVietnamDateString();
  const nowIso = new Date().toISOString();
  const seeded: LocalSandboxDb = {
    users: [
      {
        id: 'admin-holi1512',
        email: 'holi1512@gmail.com',
        displayName: 'Admin Holi',
        avatarUrl: '',
        authProvider: 'google',
        role: 'admin',
        tokens: INITIAL_SIGNUP_TOKENS,
        totalTokensSpent: 0,
        totalActions: 0,
        lastRefillDay: today,
        planTier: 'unlimited',
        planExpiresAt: null,
        isBanned: false,
        adminNote: 'Quản trị viên chính',
        createdAt: nowIso,
        lastActiveAt: nowIso,
        passwordHash: simpleHash('admin123456'),
      },
      {
        id: 'admin-linhvidai14',
        email: 'linhvidai14@gmail.com',
        displayName: 'Admin Linh',
        avatarUrl: '',
        authProvider: 'google',
        role: 'admin',
        tokens: INITIAL_SIGNUP_TOKENS,
        totalTokensSpent: 0,
        totalActions: 0,
        lastRefillDay: today,
        planTier: 'unlimited',
        planExpiresAt: null,
        isBanned: false,
        adminNote: 'Quản trị viên chính',
        createdAt: nowIso,
        lastActiveAt: nowIso,
        passwordHash: simpleHash('admin123456'),
      },
    ],
    logs: [],
  };
  saveSandboxDb(seeded);
  return seeded;
}

function saveSandboxDb(db: LocalSandboxDb): void {
  localStorage.setItem(LS_SANDBOX_DB_KEY, JSON.stringify(db));
}

function applySandboxDailyRefill(user: UserAccount): boolean {
  const today = getVietnamDateString();
  let changed = false;

  if (isAdminEmail(user.email)) {
    if (user.role !== 'admin' || user.planTier !== 'unlimited') {
      user.role = 'admin';
      user.planTier = 'unlimited';
      user.isBanned = false;
      changed = true;
    }
  } else if (
    user.planTier !== 'free' &&
    user.planExpiresAt &&
    new Date(user.planExpiresAt).getTime() < Date.now()
  ) {
    user.planTier = 'free';
    user.planExpiresAt = null;
    changed = true;
  }

  if (user.lastRefillDay < today) {
    // Daily 300-token non-stacking refill
    user.tokens = Math.max(user.tokens, DAILY_REFILL_FLOOR);
    user.lastRefillDay = today;
    changed = true;
  }
  return changed;
}

function stripHash(u: UserAccount & { passwordHash?: string }): UserAccount {
  const { passwordHash: _ignored, ...rest } = u;
  return rest;
}

function loadGuestAccount(): UserAccount | null {
  try {
    const raw = localStorage.getItem(LS_GUEST_TRIAL_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as UserAccount;
    if (parsed && parsed.isGuest) return parsed;
  } catch {
    // ignore
  }
  return null;
}

function saveGuestAccount(guest: UserAccount): void {
  localStorage.setItem(LS_GUEST_TRIAL_KEY, JSON.stringify(guest));
}

/** Start or resume a one-time 300-token Guest Trial (NO daily refill!) */
export function startGuestTrial(): UserAccount {
  const existing = loadGuestAccount();
  if (existing) {
    existing.lastActiveAt = new Date().toISOString();
    saveGuestAccount(existing);
    localStorage.setItem(LS_SANDBOX_SESSION_KEY, '__guest__');
    return existing;
  }
  const nowIso = new Date().toISOString();
  const guest: UserAccount = {
    id: 'guest-trial',
    email: 'Khách dùng thử',
    displayName: 'Khách dùng thử',
    avatarUrl: '',
    authProvider: 'guest',
    role: 'guest',
    isGuest: true,
    tokens: GUEST_INITIAL_TOKENS,
    totalTokensSpent: 0,
    totalActions: 0,
    lastRefillDay: getVietnamDateString(),
    planTier: 'free',
    planExpiresAt: null,
    isBanned: false,
    adminNote: '',
    createdAt: nowIso,
    lastActiveAt: nowIso,
  };
  saveGuestAccount(guest);
  localStorage.setItem(LS_SANDBOX_SESSION_KEY, '__guest__');
  return guest;
}

// ============================================================================
// PUBLIC AUTH & TOKEN API
// ============================================================================

export async function getCurrentAccount(): Promise<UserAccount | null> {
  const sb = getSupabase();
  if (sb) {
    const { data: sessionRes } = await sb.auth.getSession();
    if (sessionRes?.session) {
      const { data, error } = await sb.rpc('vf_get_my_account');
      if (error) {
        console.error('vf_get_my_account error:', error);
        throw new Error(error.message);
      }
      return mapSupabaseRow(data);
    }
    // Check if user chose 300-token Guest Trial before signing up
    if (localStorage.getItem(LS_SANDBOX_SESSION_KEY) === '__guest__') {
      return loadGuestAccount();
    }
    return null;
  }

  // Local Sandbox mode
  const sid = localStorage.getItem(LS_SANDBOX_SESSION_KEY);
  if (!sid) return null;
  if (sid === '__guest__') {
    return loadGuestAccount();
  }
  const db = loadSandboxDb();
  const found = db.users.find((u) => u.id === sid);
  if (!found) {
    localStorage.removeItem(LS_SANDBOX_SESSION_KEY);
    return null;
  }
  if (applySandboxDailyRefill(found)) {
    saveSandboxDb(db);
  }
  return stripHash(found);
}

export function onAuthStateChanged(callback: (acc: UserAccount | null) => void): () => void {
  const sb = getSupabase();
  if (sb) {
    const { data } = sb.auth.onAuthStateChange(async (_event, session) => {
      if (!session) {
        callback(null);
      } else {
        try {
          const acc = await getCurrentAccount();
          callback(acc);
        } catch {
          callback(null);
        }
      }
    });
    return () => data.subscription.unsubscribe();
  }
  return () => {};
}

export async function signUpWithEmail(
  emailRaw: string,
  password: string,
  displayNameRaw?: string
): Promise<{ account: UserAccount | null; needsEmailConfirmation?: boolean }> {
  const email = emailRaw.trim().toLowerCase();
  const displayName = (displayNameRaw || email.split('@')[0] || 'User').trim();
  if (!email || !email.includes('@')) throw new Error('Vui lòng nhập địa chỉ email hợp lệ.');
  if (password.length < 6) throw new Error('Mật khẩu cần tối thiểu 6 ký tự.');

  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.auth.signUp({
      email,
      password,
      options: {
        data: { full_name: displayName },
        emailRedirectTo: `${window.location.origin}${window.location.pathname}`,
      },
    });
    if (error) throw new Error(error.message);
    if (!data.session) {
      return { account: null, needsEmailConfirmation: true };
    }
    const acc = await getCurrentAccount();
    return { account: acc };
  }

  // Local Sandbox mode
  const db = loadSandboxDb();
  if (db.users.some((u) => u.email.toLowerCase() === email)) {
    throw new Error('Email này đã được đăng ký — vui lòng chuyển sang mục Đăng nhập.');
  }
  const nowIso = new Date().toISOString();
  const isAdm = isAdminEmail(email);
  const nextUser: UserAccount & { passwordHash: string } = {
    id: `local-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    email,
    displayName,
    avatarUrl: '',
    authProvider: 'email',
    role: isAdm ? 'admin' : 'user',
    tokens: INITIAL_SIGNUP_TOKENS,
    totalTokensSpent: 0,
    totalActions: 0,
    lastRefillDay: getVietnamDateString(),
    planTier: isAdm ? 'unlimited' : 'free',
    planExpiresAt: null,
    isBanned: false,
    adminNote: '',
    createdAt: nowIso,
    lastActiveAt: nowIso,
    passwordHash: simpleHash(password),
  };
  db.users.unshift(nextUser);
  saveSandboxDb(db);
  localStorage.setItem(LS_SANDBOX_SESSION_KEY, nextUser.id);
  return { account: stripHash(nextUser) };
}

export async function signInWithEmail(emailRaw: string, password: string): Promise<UserAccount> {
  const email = emailRaw.trim().toLowerCase();
  if (!email || !password) throw new Error('Vui lòng nhập đầy đủ Email và Mật khẩu.');

  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.auth.signInWithPassword({ email, password });
    if (error) throw new Error(error.message);
    const acc = await getCurrentAccount();
    if (!acc) throw new Error('Không thể tải thông tin tài khoản.');
    return acc;
  }

  // Local Sandbox mode
  const db = loadSandboxDb();
  const found = db.users.find((u) => u.email.toLowerCase() === email);
  if (!found) {
    throw new Error('Không tìm thấy tài khoản với email này — hãy bấm "Đăng ký tài khoản mới".');
  }
  if (found.passwordHash !== simpleHash(password)) {
    throw new Error('Email hoặc mật khẩu chưa chính xác. Vui lòng kiểm tra lại.');
  }
  if (found.isBanned) {
    throw new Error('Tài khoản này đang bị tạm khóa. Vui lòng liên hệ Admin qua nhóm Zalo hỗ trợ.');
  }
  applySandboxDailyRefill(found);
  found.lastActiveAt = new Date().toISOString();
  saveSandboxDb(db);
  localStorage.setItem(LS_SANDBOX_SESSION_KEY, found.id);
  return stripHash(found);
}

/**
 * Quick OAuth Sign-In (Google or Facebook)
 * - With Supabase configured: launches real Google / Facebook OAuth redirect!
 * - In Local Sandbox mode: simulates instant OAuth login for the chosen email so you can test the full UX locally.
 */
export async function signInWithSocial(
  provider: 'google' | 'facebook',
  sandboxEmailOverride?: string
): Promise<UserAccount | null> {
  const sb = getSupabase();
  if (sb) {
    const { error } = await sb.auth.signInWithOAuth({
      provider,
      options: {
        redirectTo: `${window.location.origin}${window.location.pathname}`,
      },
    });
    if (error) throw new Error(error.message);
    return null; // Browser will redirect to Google / Facebook
  }

  // Without Supabase configured yet, guide user cleanly to Email/Password or Guest Trial
  if (!sandboxEmailOverride) {
    throw new Error(
      `Đăng nhập nhanh ${provider === 'google' ? 'Google' : 'Facebook'} đang được kích hoạt. Vui lòng dùng "Đăng ký bằng Email" (+1.000 Token) hoặc bấm "Dùng thử nhanh (300 Token)" ngay bên dưới!`
    );
  }
  const email = sandboxEmailOverride.trim().toLowerCase();
  if (!email.includes('@')) {
    throw new Error('Vui lòng nhập địa chỉ email hợp lệ.');
  }
  // Never allow unauthenticated social spoof of Admin emails when Supabase OAuth is not connected!
  if (isAdminEmail(email)) {
    throw new Error('Vui lòng đăng nhập bằng Email & Mật khẩu của bạn (hoặc bật Supabase Google OAuth).');
  }
  const db = loadSandboxDb();
  let found = db.users.find((u) => u.email.toLowerCase() === email);
  const nowIso = new Date().toISOString();
  if (!found) {
    const isAdm = isAdminEmail(email);
    found = {
      id: `oauth-${provider}-${Date.now()}`,
      email,
      displayName: email.split('@')[0],
      avatarUrl: '',
      authProvider: provider,
      role: isAdm ? 'admin' : 'user',
      tokens: INITIAL_SIGNUP_TOKENS,
      totalTokensSpent: 0,
      totalActions: 0,
      lastRefillDay: getVietnamDateString(),
      planTier: isAdm ? 'unlimited' : 'free',
      planExpiresAt: null,
      isBanned: false,
      adminNote: '',
      createdAt: nowIso,
      lastActiveAt: nowIso,
      passwordHash: simpleHash(`oauth_${provider}`),
    };
    db.users.unshift(found);
  } else {
    if (found.isBanned) {
      throw new Error('Tài khoản này đang bị tạm khóa. Vui lòng liên hệ Admin qua nhóm Zalo.');
    }
    found.authProvider = provider;
    applySandboxDailyRefill(found);
    found.lastActiveAt = nowIso;
  }
  saveSandboxDb(db);
  localStorage.setItem(LS_SANDBOX_SESSION_KEY, found.id);
  return stripHash(found);
}

export async function signOutAccount(): Promise<void> {
  const sb = getSupabase();
  if (sb) {
    await sb.auth.signOut();
  }
  localStorage.removeItem(LS_SANDBOX_SESSION_KEY);
}

/**
 * Atomically deducts tokens for a specific VectorForge render/action.
 * Admin accounts (`holi1512@gmail.com`, `linhvidai14@gmail.com`) and active Pro/Unlimited plans consume 0 tokens.
 */
export async function consumeActionTokens(
  actionCode: TokenActionCode,
  costOverride?: number,
  metadata?: Record<string, unknown>
): Promise<ConsumeResult> {
  const spec = TOKEN_ACTIONS[actionCode];
  const cost = Math.max(0, costOverride ?? spec.cost);

  // Guest Trial (300 tokens one-time, NO daily refill!)
  if (localStorage.getItem(LS_SANDBOX_SESSION_KEY) === '__guest__') {
    const guest = loadGuestAccount();
    if (!guest) {
      return { ok: false, reason: 'NOT_AUTHENTICATED', balance: 0, required: cost, actionLabel: spec.labelVi };
    }
    if (guest.tokens < cost) {
      return {
        ok: false,
        reason: 'INSUFFICIENT_TOKENS',
        balance: guest.tokens,
        required: cost,
        actionLabel: spec.labelVi,
      };
    }
    guest.tokens -= cost;
    guest.totalTokensSpent += cost;
    guest.totalActions += 1;
    guest.lastActiveAt = new Date().toISOString();
    saveGuestAccount(guest);
    return { ok: true, unlimited: false, balance: guest.tokens, cost, actionLabel: spec.labelVi };
  }

  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.rpc('vf_consume_tokens', {
      p_action_code: actionCode,
      p_action_label: spec.labelVi,
      p_cost: cost,
      p_metadata: metadata ?? {},
    });
    if (error) {
      throw new Error(error.message);
    }
    return {
      ok: Boolean(data?.ok),
      reason: data?.reason,
      unlimited: Boolean(data?.unlimited),
      balance: Number(data?.balance ?? 0),
      required: data?.required != null ? Number(data.required) : cost,
      cost: data?.cost != null ? Number(data.cost) : cost,
      actionLabel: spec.labelVi,
    };
  }

  // Local Sandbox mode
  const sid = localStorage.getItem(LS_SANDBOX_SESSION_KEY);
  if (!sid) {
    return { ok: false, reason: 'NOT_AUTHENTICATED', balance: 0, required: cost, actionLabel: spec.labelVi };
  }
  const db = loadSandboxDb();
  const user = db.users.find((u) => u.id === sid);
  if (!user) {
    return { ok: false, reason: 'NOT_AUTHENTICATED', balance: 0, required: cost, actionLabel: spec.labelVi };
  }
  applySandboxDailyRefill(user);

  if (user.isBanned) {
    return { ok: false, reason: 'BANNED', balance: user.tokens, required: cost, actionLabel: spec.labelVi };
  }

  const unlimited = isAccountUnlimited(user);
  if (unlimited) {
    user.totalActions += 1;
    user.lastActiveAt = new Date().toISOString();
    db.logs.unshift({
      id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      userId: user.id,
      userEmail: user.email,
      actionCode,
      actionLabel: spec.labelVi,
      cost: 0,
      balanceAfter: user.tokens,
      createdAt: user.lastActiveAt,
    });
    if (db.logs.length > 300) db.logs.length = 300;
    saveSandboxDb(db);
    return { ok: true, unlimited: true, balance: user.tokens, cost: 0, actionLabel: spec.labelVi };
  }

  if (user.tokens < cost) {
    saveSandboxDb(db);
    return {
      ok: false,
      reason: 'INSUFFICIENT_TOKENS',
      balance: user.tokens,
      required: cost,
      actionLabel: spec.labelVi,
    };
  }

  user.tokens -= cost;
  user.totalTokensSpent += cost;
  user.totalActions += 1;
  user.lastActiveAt = new Date().toISOString();
  db.logs.unshift({
    id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    userId: user.id,
    userEmail: user.email,
    actionCode,
    actionLabel: spec.labelVi,
    cost,
    balanceAfter: user.tokens,
    createdAt: user.lastActiveAt,
  });
  if (db.logs.length > 300) db.logs.length = 300;
  saveSandboxDb(db);

  return { ok: true, unlimited: false, balance: user.tokens, cost, actionLabel: spec.labelVi };
}

// ============================================================================
// ADMIN MANAGEMENT APIS (Only callable by holi1512@gmail.com / linhvidai14@gmail.com)
// ============================================================================

export async function adminListAllUsers(): Promise<UserAccount[]> {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.rpc('vf_admin_list_users');
    if (error) throw new Error(error.message);
    return Array.isArray(data) ? data.map(mapSupabaseRow) : [];
  }

  const cur = await getCurrentAccount();
  if (!cur || !isAdminEmail(cur.email)) {
    throw new Error('Chỉ tài khoản Admin mới có quyền xem danh sách người dùng.');
  }
  const db = loadSandboxDb();
  let changed = false;
  for (const u of db.users) {
    if (applySandboxDailyRefill(u)) changed = true;
  }
  if (changed) saveSandboxDb(db);
  return db.users
    .map(stripHash)
    .sort((a, b) => new Date(b.lastActiveAt).getTime() - new Date(a.lastActiveAt).getTime());
}

export async function adminUpdateUserAccount(params: AdminUserUpdateParams): Promise<UserAccount> {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.rpc('vf_admin_update_user', {
      p_target_id: params.targetId,
      p_add_tokens: params.addTokens ?? 0,
      p_set_tokens: params.setTokens ?? null,
      p_plan_tier: params.planTier ?? null,
      p_extend_days: params.extendDays ?? null,
      p_is_banned: params.isBanned ?? null,
      p_admin_note: params.adminNote ?? null,
    });
    if (error) throw new Error(error.message);
    return mapSupabaseRow(data);
  }

  const cur = await getCurrentAccount();
  if (!cur || !isAdminEmail(cur.email)) {
    throw new Error('Chỉ tài khoản Admin mới có quyền chỉnh sửa tài khoản.');
  }
  const db = loadSandboxDb();
  const target = db.users.find((u) => u.id === params.targetId);
  if (!target) throw new Error('Không tìm thấy tài khoản.');

  if (params.setTokens !== undefined && params.setTokens !== null) {
    target.tokens = Math.max(0, Math.round(params.setTokens));
  } else if (params.addTokens) {
    target.tokens = Math.max(0, target.tokens + Math.round(params.addTokens));
  }
  if (params.planTier) {
    target.planTier = params.planTier;
    if (params.planTier === 'free' || params.planTier === 'unlimited') {
      target.planExpiresAt = null;
    }
  }
  if (params.extendDays && params.extendDays > 0) {
    const baseMs = Math.max(
      Date.now(),
      target.planExpiresAt ? new Date(target.planExpiresAt).getTime() : 0
    );
    target.planTier = 'pro';
    target.planExpiresAt = new Date(baseMs + params.extendDays * 86400_000).toISOString();
  }
  if (typeof params.isBanned === 'boolean' && !isAdminEmail(target.email)) {
    target.isBanned = params.isBanned;
  }
  if (typeof params.adminNote === 'string') {
    target.adminNote = params.adminNote;
  }
  saveSandboxDb(db);
  return stripHash(target);
}

export async function adminListRecentUsageLogs(limit = 80): Promise<UsageLogEntry[]> {
  const sb = getSupabase();
  if (sb) {
    const { data, error } = await sb.rpc('vf_admin_recent_logs', { p_limit: limit });
    if (error) throw new Error(error.message);
    return Array.isArray(data) ? data.map(mapLogRow) : [];
  }

  const cur = await getCurrentAccount();
  if (!cur || !isAdminEmail(cur.email)) {
    throw new Error('Chỉ tài khoản Admin mới có quyền xem nhật ký hệ thống.');
  }
  const db = loadSandboxDb();
  return db.logs.slice(0, limit);
}
