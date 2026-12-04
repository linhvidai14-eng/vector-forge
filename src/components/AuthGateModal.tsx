import React, { useState } from 'react';
import {
  Coins,
  ExternalLink,
  Loader2,
  Lock,
  Mail,
  MessageCircle,
  ShieldCheck,
  Sparkles,
  UserPlus,
} from 'lucide-react';
import {
  ADMIN_EMAILS,
  DAILY_REFILL_FLOOR,
  INITIAL_SIGNUP_TOKENS,
  ZALO_SUPPORT_GROUP_URL,
} from '../config/supabaseConfig';
import {
  isSupabaseConfigured,
  signInWithEmail,
  signInWithSocial,
  signUpWithEmail,
  type UserAccount,
} from '../services/authService';
import './authModals.css';

interface AuthGateModalProps {
  onAuthenticated: (acc: UserAccount) => void;
}

export const AuthGateModal: React.FC<AuthGateModalProps> = ({ onAuthenticated }) => {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);

  const isLiveSupabase = isSupabaseConfigured();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      if (mode === 'register') {
        const res = await signUpWithEmail(email, password, displayName);
        if (res.needsEmailConfirmation) {
          setInfo(
            'Đã gửi email xác nhận tài khoản! Hãy kiểm tra hộp thư (kể cả Spam) để kích hoạt và nhận ngay 1.000 token miễn phí.'
          );
        } else if (res.account) {
          onAuthenticated(res.account);
        }
      } else {
        const acc = await signInWithEmail(email, password);
        onAuthenticated(acc);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  const handleSocial = async (provider: 'google' | 'facebook', presetEmail?: string) => {
    setError(null);
    setInfo(null);
    setBusy(true);
    try {
      const targetEmail = presetEmail ?? email;
      const acc = await signInWithSocial(provider, targetEmail);
      if (acc) onAuthenticated(acc);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="vf-modal-backdrop">
      <div className="vf-auth-card">
        {/* Header */}
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', textAlign: 'center', gap: 6 }}>
          <div
            style={{
              width: 44,
              height: 44,
              borderRadius: 12,
              background: 'linear-gradient(135deg, #4f8cff 0%, #8b5cf6 100%)',
              display: 'grid',
              placeItems: 'center',
              color: '#fff',
              boxShadow: '0 6px 20px rgba(79, 140, 255, 0.4)',
            }}
          >
            <Sparkles size={22} />
          </div>
          <h2 style={{ fontSize: 19, fontWeight: 700, letterSpacing: '-0.02em' }}>
            Đăng nhập VectorForge Studio
          </h2>
          <p style={{ fontSize: 12, color: '#94a3b8', lineHeight: 1.45 }}>
            Chuyển ảnh sang Vector siêu nét, Tách Layer AI, Upscale Real-ESRGAN, Làm nét khuôn mặt GFPGAN & Photo Studio.
          </p>
        </div>

        {/* Gift Banner */}
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 9,
            padding: '9px 12px',
            borderRadius: 10,
            background: 'rgba(245, 158, 11, 0.12)',
            border: '1px solid rgba(251, 191, 36, 0.35)',
            fontSize: 11.5,
            color: '#fde68a',
            lineHeight: 1.4,
          }}
        >
          <Coins size={18} style={{ flexShrink: 0, color: '#fbbf24' }} />
          <span>
            Tài khoản mới nhận ngay <strong>{INITIAL_SIGNUP_TOKENS.toLocaleString()} Token</strong> miễn phí — tự động hồi lại <strong>{DAILY_REFILL_FLOOR} Token mỗi ngày</strong> (không cộng dồn).
          </span>
        </div>

        {!isLiveSupabase && (
          <div
            style={{
              padding: '8px 10px',
              borderRadius: 8,
              background: 'rgba(56, 189, 248, 0.1)',
              border: '1px solid rgba(56, 189, 248, 0.3)',
              fontSize: 11,
              color: '#bae6fd',
              lineHeight: 1.4,
            }}
          >
            <ShieldCheck size={12} style={{ display: 'inline', marginRight: 4, verticalAlign: '-2px' }} />
            <strong>Chế độ Test Local</strong> (chưa dán khóa Supabase — có thể gắn Supabase thật trong mục <em>Quản trị Admin → Kết nối Supabase</em>).
          </div>
        )}

        {/* Quick Social OAuth Buttons */}
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
          <button
            type="button"
            className="vf-social-btn vf-social-google"
            disabled={busy}
            onClick={() => handleSocial('google')}
          >
            <svg width="16" height="16" viewBox="0 0 24 24">
              <path
                fill="#EA4335"
                d="M12 5.04c1.9 0 3.53.66 4.84 1.9l3.6-3.6C18.23 1.24 15.37 0 12 0 7.31 0 3.25 2.69 1.28 6.61l4.19 3.25C6.46 6.89 9.01 5.04 12 5.04z"
              />
              <path
                fill="#4285F4"
                d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47c-.29 1.48-1.14 2.73-2.4 3.58l3.73 2.9c2.18-2.01 3.69-4.97 3.69-8.72z"
              />
              <path
                fill="#FBBC05"
                d="M5.47 14.14A7.13 7.13 0 0 1 5.09 12c0-.74.13-1.46.38-2.14L1.28 6.61A11.98 11.98 0 0 0 0 12c0 1.94.46 3.77 1.28 5.39l4.19-3.25z"
              />
              <path
                fill="#34A853"
                d="M12 24c3.24 0 5.95-1.07 7.93-2.91l-3.73-2.9c-1.08.72-2.45 1.16-4.2 1.16-2.99 0-5.54-1.85-6.53-4.51l-4.19 3.25C3.25 21.31 7.31 24 12 24z"
              />
            </svg>
            Đăng nhập / Đăng ký nhanh bằng Google
          </button>

          <button
            type="button"
            className="vf-social-btn vf-social-facebook"
            disabled={busy}
            onClick={() => handleSocial('facebook')}
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor">
              <path d="M24 12.073C24 5.405 18.627 0 12 0S0 5.405 0 12.073C0 18.1 4.388 23.094 10.125 24v-8.437H7.078v-3.49h3.047V9.413c0-3.025 1.792-4.697 4.533-4.697 1.312 0 2.686.236 2.686.236v2.97h-1.514c-1.491 0-1.956.93-1.956 1.886v2.265h3.328l-.532 3.49h-2.796V24C19.612 23.094 24 18.1 24 12.073z" />
            </svg>
            Đăng nhập / Đăng ký nhanh bằng Facebook
          </button>
        </div>

        {/* Local Sandbox Quick Admin Shortcuts (ONLY shown when running unconfigured local sandbox) */}
        {!isLiveSupabase && (
          <div style={{ display: 'flex', flexDirection: 'column', gap: 5 }}>
            <div style={{ fontSize: 10.5, color: '#94a3b8', textAlign: 'center' }}>
              Test nhanh Local (1 chạm):
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: 6 }}>
              {ADMIN_EMAILS.map((adm) => (
                <button
                  key={adm}
                  type="button"
                  className="btn btn-sm"
                  style={{
                    fontSize: 10.5,
                    borderColor: 'rgba(52, 211, 153, 0.4)',
                    color: '#a7f3d0',
                  }}
                  disabled={busy}
                  onClick={() => handleSocial('google', adm)}
                >
                  Admin: {adm.split('@')[0]}
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="vf-divider-line">hoặc dùng Email & Mật khẩu</div>

        {/* Mode Tabs */}
        <div className="segmented cols-2">
          <button
            type="button"
            className={`seg-btn ${mode === 'login' ? 'active' : ''}`}
            onClick={() => {
              setMode('login');
              setError(null);
            }}
          >
            Đăng nhập
          </button>
          <button
            type="button"
            className={`seg-btn ${mode === 'register' ? 'active' : ''}`}
            onClick={() => {
              setMode('register');
              setError(null);
            }}
          >
            Đăng ký (+1000 Token)
          </button>
        </div>

        <form onSubmit={handleSubmit} style={{ display: 'flex', flexDirection: 'column', gap: 9 }}>
          {mode === 'register' && (
            <div className="field">
              <div className="field-row">
                <span>Tên hiển thị</span>
              </div>
              <input
                type="text"
                className="text-input"
                placeholder="VD: Minh Designer"
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
              />
            </div>
          )}

          <div className="field">
            <div className="field-row">
              <span>
                <Mail size={11} style={{ display: 'inline', marginRight: 4 }} />
                Email
              </span>
            </div>
            <input
              type="email"
              className="text-input"
              placeholder="name@gmail.com"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />
          </div>

          <div className="field">
            <div className="field-row">
              <span>
                <Lock size={11} style={{ display: 'inline', marginRight: 4 }} />
                Mật khẩu
              </span>
            </div>
            <input
              type="password"
              className="text-input"
              placeholder="Tối thiểu 6 ký tự"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
          </div>

          {error && <div className="alert-box alert-error">{error}</div>}
          {info && <div className="alert-box alert-success">{info}</div>}

          <button type="submit" className="btn btn-primary" disabled={busy} style={{ height: 38 }}>
            {busy ? (
              <Loader2 size={14} className="spin" />
            ) : mode === 'register' ? (
              <UserPlus size={14} />
            ) : (
              <Lock size={14} />
            )}
            {mode === 'register' ? 'Đăng ký & Nhận 1.000 Token' : 'Đăng nhập vào phần mềm'}
          </button>
        </form>

        {/* Zalo Support Group Footer */}
        <a
          href={ZALO_SUPPORT_GROUP_URL}
          target="_blank"
          rel="noopener noreferrer"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 6,
            fontSize: 11.5,
            color: '#7dd3fc',
            textDecoration: 'none',
            paddingTop: 4,
          }}
        >
          <MessageCircle size={13} />
          <span>Nhóm Zalo hỗ trợ & hướng dẫn sử dụng</span>
          <ExternalLink size={11} />
        </a>
      </div>
    </div>
  );
};
