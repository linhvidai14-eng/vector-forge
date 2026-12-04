import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CalendarPlus,
  CheckCircle2,
  Coins,
  Database,
  History,
  Loader2,
  RefreshCw,
  Search,
  Shield,
  Users,
  X,
} from 'lucide-react';
import { isAdminEmail, ZALO_SUPPORT_GROUP_URL } from '../config/supabaseConfig';
import {
  adminListAllUsers,
  adminListRecentUsageLogs,
  adminUpdateUserAccount,
  getRuntimeSupabaseConfig,
  isSupabaseConfigured,
  saveRuntimeSupabaseConfig,
  type UsageLogEntry,
  type UserAccount,
} from '../services/authService';
import './authModals.css';

interface AdminDashboardModalProps {
  currentAdmin: UserAccount;
  onClose: () => void;
}

type AdminTab = 'users' | 'logs' | 'supabase';

export const AdminDashboardModal: React.FC<AdminDashboardModalProps> = ({
  currentAdmin,
  onClose,
}) => {
  const [tab, setTab] = useState<AdminTab>('users');
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [logs, setLogs] = useState<UsageLogEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'pro' | 'low' | 'banned'>('all');
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [customTokensMap, setCustomTokensMap] = useState<Record<string, string>>({});
  const [noteMap, setNoteMap] = useState<Record<string, string>>({});

  // Supabase connection settings
  const initialCfg = getRuntimeSupabaseConfig();
  const [sbUrl, setSbUrl] = useState(initialCfg.url);
  const [sbKey, setSbKey] = useState(initialCfg.anonKey);
  const isLiveSupabase = isSupabaseConfigured();

  const flashToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast((cur) => (cur === msg ? null : cur)), 3200);
  };

  const refreshAll = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const [uList, lList] = await Promise.all([
        adminListAllUsers(),
        adminListRecentUsageLogs(120),
      ]);
      setUsers(uList);
      setLogs(lList);
      const nextNotes: Record<string, string> = {};
      for (const u of uList) nextNotes[u.id] = u.adminNote;
      setNoteMap(nextNotes);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refreshAll();
  }, [refreshAll]);

  const filteredUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return users.filter((u) => {
      if (q && !u.email.toLowerCase().includes(q) && !u.displayName.toLowerCase().includes(q) && !u.adminNote.toLowerCase().includes(q)) {
        return false;
      }
      if (filterMode === 'pro') return u.planTier !== 'free' || u.role === 'admin';
      if (filterMode === 'low') return u.role !== 'admin' && u.planTier === 'free' && u.tokens < 100;
      if (filterMode === 'banned') return u.isBanned;
      return true;
    });
  }, [users, search, filterMode]);

  const stats = useMemo(() => {
    const totalUsers = users.length;
    const proUsers = users.filter((u) => u.planTier !== 'free' || u.role === 'admin').length;
    const totalActions = users.reduce((s, u) => s + u.totalActions, 0);
    const totalSpent = users.reduce((s, u) => s + u.totalTokensSpent, 0);
    return { totalUsers, proUsers, totalActions, totalSpent };
  }, [users]);

  const mutateUser = async (
    target: UserAccount,
    update: Parameters<typeof adminUpdateUserAccount>[0],
    successMsg: string
  ) => {
    setBusyUserId(target.id);
    setError(null);
    try {
      const updated = await adminUpdateUserAccount(update);
      setUsers((prev) => prev.map((u) => (u.id === updated.id ? updated : u)));
      flashToast(successMsg);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyUserId(null);
    }
  };

  const formatDate = (iso: string | null) => {
    if (!iso) return '—';
    try {
      return new Date(iso).toLocaleString('vi-VN', {
        day: '2-digit',
        month: '2-digit',
        year: 'numeric',
        hour: '2-digit',
        minute: '2-digit',
      });
    } catch {
      return iso;
    }
  };

  return (
    <div className="vf-modal-backdrop" onClick={onClose}>
      <div className="vf-modal-wide" onClick={(e) => e.stopPropagation()}>
        {/* Header */}
        <div className="vf-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
            <div
              style={{
                width: 34,
                height: 34,
                borderRadius: 9,
                background: 'linear-gradient(135deg, #10b981, #0ea5e9)',
                display: 'grid',
                placeItems: 'center',
                color: '#fff',
              }}
            >
              <Shield size={18} />
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>
                Bảng Quản Trị Admin — VectorForge
              </div>
              <div style={{ fontSize: 11.5, color: '#94a3b8' }}>
                Đang đăng nhập Admin: <strong style={{ color: '#6ee7b7' }}>{currentAdmin.email}</strong> (Không giới hạn ∞) •{' '}
                {isLiveSupabase ? (
                  <span style={{ color: '#4ade80' }}>Supabase Server RLS ✓</span>
                ) : (
                  <span style={{ color: '#fbbf24' }}>Chế độ Test Local</span>
                )}
              </div>
            </div>
          </div>

          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <button type="button" className="btn btn-sm" onClick={refreshAll} disabled={loading}>
              <RefreshCw size={13} className={loading ? 'spin' : ''} />
              Làm mới
            </button>
            <button type="button" className="btn btn-sm" onClick={onClose}>
              <X size={14} />
              Đóng
            </button>
          </div>
        </div>

        {/* Sub-Navigation */}
        <div
          style={{
            display: 'flex',
            gap: 6,
            padding: '10px 18px',
            background: '#0f131d',
            borderBottom: '1px solid rgba(255,255,255,0.08)',
          }}
        >
          <button
            type="button"
            className={`btn btn-sm ${tab === 'users' ? 'btn-primary' : ''}`}
            onClick={() => setTab('users')}
          >
            <Users size={13} />
            Tài khoản người dùng ({users.length})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tab === 'logs' ? 'btn-primary' : ''}`}
            onClick={() => setTab('logs')}
          >
            <History size={13} />
            Nhật ký sử dụng ({logs.length})
          </button>
          <button
            type="button"
            className={`btn btn-sm ${tab === 'supabase' ? 'btn-primary' : ''}`}
            onClick={() => setTab('supabase')}
          >
            <Database size={13} />
            Kết nối Bảo mật Supabase
          </button>
        </div>

        <div className="vf-modal-body">
          {toast && (
            <div className="alert-box alert-success">
              <CheckCircle2 size={13} style={{ display: 'inline', marginRight: 5 }} />
              {toast}
            </div>
          )}
          {error && <div className="alert-box alert-error">{error}</div>}

          {/* TAB 1: USERS */}
          {tab === 'users' && (
            <>
              <div className="vf-admin-stats">
                <div className="vf-stat-card">
                  <span>Tổng tài khoản</span>
                  <strong>{stats.totalUsers}</strong>
                </div>
                <div className="vf-stat-card">
                  <span>Pro / Admin vô hạn</span>
                  <strong style={{ color: '#6ee7b7' }}>{stats.proUsers}</strong>
                </div>
                <div className="vf-stat-card">
                  <span>Tổng lượt xử lý</span>
                  <strong style={{ color: '#7dd3fc' }}>{stats.totalActions.toLocaleString()}</strong>
                </div>
                <div className="vf-stat-card">
                  <span>Tổng Token đã dùng</span>
                  <strong style={{ color: '#fde68a' }}>{stats.totalSpent.toLocaleString()}</strong>
                </div>
              </div>

              {/* Search & Filters */}
              <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
                <div style={{ position: 'relative', flex: 1, minWidth: 220 }}>
                  <Search
                    size={13}
                    style={{ position: 'absolute', left: 10, top: '50%', transform: 'translateY(-50%)', color: '#64748b' }}
                  />
                  <input
                    type="text"
                    className="text-input"
                    style={{ paddingLeft: 30, width: '100%' }}
                    placeholder="Tìm theo email, tên hiển thị hoặc ghi chú Zalo..."
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
                {(
                  [
                    ['all', 'Tất cả'],
                    ['pro', 'Pro / Admin'],
                    ['low', 'Sắp hết Token (<100)'],
                    ['banned', 'Bị khóa'],
                  ] as const
                ).map(([id, lbl]) => (
                  <button
                    key={id}
                    type="button"
                    className={`btn btn-sm ${filterMode === id ? 'btn-primary' : ''}`}
                    onClick={() => setFilterMode(id)}
                  >
                    {lbl}
                  </button>
                ))}
              </div>

              {loading ? (
                <div style={{ textAlign: 'center', padding: 30, color: '#94a3b8' }}>
                  <Loader2 size={20} className="spin" /> Đang tải danh sách tài khoản...
                </div>
              ) : (
                <div style={{ overflowX: 'auto', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10 }}>
                  <table className="vf-admin-table">
                    <thead>
                      <tr>
                        <th>Tài khoản & Nguồn</th>
                        <th>Gói / Hạn dùng</th>
                        <th>Token & Lượt dùng</th>
                        <th>Gia hạn / Cấp Token nhanh</th>
                        <th>Ghi chú Zalo & Trạng thái</th>
                      </tr>
                    </thead>
                    <tbody>
                      {filteredUsers.map((u) => {
                        const isAdm = isAdminEmail(u.email) || u.role === 'admin';
                        const isBusy = busyUserId === u.id;
                        return (
                          <tr key={u.id}>
                            <td>
                              <div style={{ fontWeight: 600, color: '#f8fafc' }}>{u.email}</div>
                              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                                {u.displayName} • <span style={{ textTransform: 'uppercase' }}>{u.authProvider}</span>
                              </div>
                              <div style={{ fontSize: 10.5, color: '#64748b' }}>
                                Hoạt động: {formatDate(u.lastActiveAt)}
                              </div>
                            </td>

                            <td>
                              {isAdm ? (
                                <span className="vf-badge vf-badge-admin">ADMIN ∞</span>
                              ) : u.isBanned ? (
                                <span className="vf-badge vf-badge-banned">BỊ KHÓA</span>
                              ) : u.planTier === 'unlimited' ? (
                                <span className="vf-badge vf-badge-admin">VÔ HẠN ∞</span>
                              ) : u.planTier === 'pro' ? (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 3 }}>
                                  <span className="vf-badge vf-badge-pro">PRO GIA HẠN</span>
                                  <span style={{ fontSize: 10.5, color: '#c4b5fd' }}>
                                    Hạn: {formatDate(u.planExpiresAt)}
                                  </span>
                                </div>
                              ) : (
                                <span className="vf-badge vf-badge-free">FREE (300/ngày)</span>
                              )}
                            </td>

                            <td>
                              <div style={{ fontWeight: 700, color: isAdm ? '#6ee7b7' : '#fde68a' }}>
                                {isAdm ? '∞' : `${u.tokens.toLocaleString()} Token`}
                              </div>
                              <div style={{ fontSize: 11, color: '#94a3b8' }}>
                                Đã dùng: {u.totalTokensSpent.toLocaleString()} ({u.totalActions} lượt)
                              </div>
                            </td>

                            <td>
                              {isAdm ? (
                                <span style={{ fontSize: 11, color: '#64748b' }}>Quyền quản trị hệ thống</span>
                              ) : (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                                  <div style={{ display: 'flex', gap: 4, flexWrap: 'wrap' }}>
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      style={{ fontSize: 10.5, padding: '2px 7px' }}
                                      disabled={isBusy}
                                      onClick={() =>
                                        mutateUser(u, { targetId: u.id, addTokens: 1000 }, `Đã cộng +1.000 Token cho ${u.email}!`)
                                      }
                                    >
                                      <Coins size={10} /> +1.000
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      style={{ fontSize: 10.5, padding: '2px 7px' }}
                                      disabled={isBusy}
                                      onClick={() =>
                                        mutateUser(u, { targetId: u.id, addTokens: 5000 }, `Đã cộng +5.000 Token cho ${u.email}!`)
                                      }
                                    >
                                      +5.000
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm btn-primary"
                                      style={{ fontSize: 10.5, padding: '2px 7px' }}
                                      disabled={isBusy}
                                      onClick={() =>
                                        mutateUser(
                                          u,
                                          { targetId: u.id, planTier: 'pro', extendDays: 30 },
                                          `Đã gia hạn Pro không giới hạn +30 ngày cho ${u.email}!`
                                        )
                                      }
                                    >
                                      <CalendarPlus size={10} /> +30 ngày Pro
                                    </button>
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      style={{ fontSize: 10.5, padding: '2px 7px', color: '#6ee7b7' }}
                                      disabled={isBusy}
                                      onClick={() =>
                                        mutateUser(
                                          u,
                                          { targetId: u.id, planTier: u.planTier === 'unlimited' ? 'free' : 'unlimited' },
                                          u.planTier === 'unlimited'
                                            ? `Đã đưa ${u.email} về gói Free.`
                                            : `Đã nâng ${u.email} lên Không giới hạn (∞)!`
                                        )
                                      }
                                    >
                                      {u.planTier === 'unlimited' ? 'Về Free' : 'Gói ∞'}
                                    </button>
                                  </div>
                                  <div style={{ display: 'flex', gap: 4 }}>
                                    <input
                                      type="number"
                                      className="text-input"
                                      style={{ height: 24, width: 92, fontSize: 11 }}
                                      placeholder="Số token..."
                                      value={customTokensMap[u.id] ?? ''}
                                      onChange={(e) =>
                                        setCustomTokensMap((m) => ({ ...m, [u.id]: e.target.value }))
                                      }
                                    />
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      style={{ height: 24, fontSize: 10.5, padding: '0 7px' }}
                                      disabled={isBusy || !customTokensMap[u.id]}
                                      onClick={() => {
                                        const val = Number(customTokensMap[u.id]);
                                        if (!Number.isFinite(val)) return;
                                        mutateUser(
                                          u,
                                          { targetId: u.id, setTokens: Math.max(0, val) },
                                          `Đã đặt số dư ${u.email} = ${val.toLocaleString()} Token!`
                                        );
                                      }}
                                    >
                                      Đặt số dư
                                    </button>
                                  </div>
                                </div>
                              )}
                            </td>

                            <td>
                              {!isAdm && (
                                <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
                                  <div style={{ display: 'flex', gap: 4 }}>
                                    <input
                                      type="text"
                                      className="text-input"
                                      style={{ height: 24, fontSize: 11, minWidth: 120 }}
                                      placeholder="Ghi chú Zalo..."
                                      value={noteMap[u.id] ?? ''}
                                      onChange={(e) =>
                                        setNoteMap((m) => ({ ...m, [u.id]: e.target.value }))
                                      }
                                    />
                                    <button
                                      type="button"
                                      className="btn btn-sm"
                                      style={{ height: 24, fontSize: 10.5, padding: '0 7px' }}
                                      disabled={isBusy}
                                      onClick={() =>
                                        mutateUser(
                                          u,
                                          { targetId: u.id, adminNote: noteMap[u.id] ?? '' },
                                          `Đã lưu ghi chú cho ${u.email}.`
                                        )
                                      }
                                    >
                                      Lưu
                                    </button>
                                  </div>
                                  <button
                                    type="button"
                                    className="btn btn-sm"
                                    style={{
                                      height: 24,
                                      fontSize: 10.5,
                                      color: u.isBanned ? '#6ee7b7' : '#fca5a5',
                                      borderColor: u.isBanned ? 'rgba(52,211,153,0.4)' : 'rgba(248,113,113,0.4)',
                                    }}
                                    disabled={isBusy}
                                    onClick={() =>
                                      mutateUser(
                                        u,
                                        { targetId: u.id, isBanned: !u.isBanned },
                                        u.isBanned ? `Đã mở khóa ${u.email}!` : `Đã khóa tài khoản ${u.email}!`
                                      )
                                    }
                                  >
                                    <Ban size={11} />
                                    {u.isBanned ? 'Mở khóa tài khoản' : 'Khóa tài khoản'}
                                  </button>
                                </div>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </>
          )}

          {/* TAB 2: USAGE LOGS */}
          {tab === 'logs' && (
            <div style={{ overflowX: 'auto', border: '1px solid rgba(255,255,255,0.08)', borderRadius: 10 }}>
              <table className="vf-admin-table">
                <thead>
                  <tr>
                    <th>Thời gian</th>
                    <th>Tài khoản</th>
                    <th>Thao tác / Tính năng</th>
                    <th>Trừ Token</th>
                    <th>Còn lại</th>
                  </tr>
                </thead>
                <tbody>
                  {logs.length === 0 ? (
                    <tr>
                      <td colSpan={5} style={{ textAlign: 'center', color: '#94a3b8', padding: 24 }}>
                        Chưa có lịch sử sử dụng nào.
                      </td>
                    </tr>
                  ) : (
                    logs.map((l) => (
                      <tr key={l.id}>
                        <td style={{ fontSize: 11, color: '#94a3b8' }}>{formatDate(l.createdAt)}</td>
                        <td style={{ fontWeight: 500 }}>{l.userEmail}</td>
                        <td>{l.actionLabel}</td>
                        <td style={{ color: l.cost > 0 ? '#fca5a5' : '#6ee7b7', fontWeight: 600 }}>
                          {l.cost > 0 ? `-${l.cost}` : '0 (Admin/Pro)'}
                        </td>
                        <td style={{ color: '#fde68a' }}>{l.balanceAfter.toLocaleString()}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          )}

          {/* TAB 3: SUPABASE SECURITY CONNECTION */}
          {tab === 'supabase' && (
            <div style={{ display: 'flex', flexDirection: 'column', gap: 12 }}>
              <div className="alert-box alert-info" style={{ fontSize: 12, lineHeight: 1.55 }}>
                <strong>Kiến trúc bảo mật thật (Supabase Open-Source + PostgreSQL RLS):</strong>
                <br />• Chạy sẵn file <code>supabase/schema.sql</code> trong Supabase SQL Editor (hướng dẫn 5 phút tại <code>supabase/SETUP_AUTH_GUIDE.md</code>).
                <br />• Bật Google & Facebook OAuth trong Supabase Dashboard → dán <strong>Project URL</strong> & <strong>Anon Key</strong> vào <code>src/config/supabaseConfig.ts</code> (hoặc nhập test ngay bên dưới).
                <br />• Link nhóm Zalo hỗ trợ đã gắn sẵn trong app: <code>{ZALO_SUPPORT_GROUP_URL}</code>
              </div>

              <div className="field">
                <div className="field-row">
                  <span>Supabase Project URL</span>
                </div>
                <input
                  type="text"
                  className="text-input"
                  placeholder="https://xxxxxxxxxxxx.supabase.co"
                  value={sbUrl}
                  onChange={(e) => setSbUrl(e.target.value)}
                />
              </div>

              <div className="field">
                <div className="field-row">
                  <span>Supabase Anon / Public Key</span>
                </div>
                <input
                  type="password"
                  className="text-input"
                  placeholder="eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9..."
                  value={sbKey}
                  onChange={(e) => setSbKey(e.target.value)}
                />
              </div>

              <div style={{ display: 'flex', gap: 8 }}>
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => {
                    saveRuntimeSupabaseConfig(sbUrl, sbKey);
                    flashToast('Đã lưu cấu hình Supabase! Đang tải lại trang để kích hoạt chế độ bảo mật Server...');
                    setTimeout(() => window.location.reload(), 900);
                  }}
                >
                  Lưu & Kích hoạt Supabase ngay
                </button>
                {isLiveSupabase && (
                  <button
                    type="button"
                    className="btn"
                    onClick={() => {
                      saveRuntimeSupabaseConfig('', '');
                      setSbUrl('');
                      setSbKey('');
                      flashToast('Đã quay về Chế độ Test Local.');
                      setTimeout(() => window.location.reload(), 700);
                    }}
                  >
                    Ngắt kết nối (về Test Local)
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
