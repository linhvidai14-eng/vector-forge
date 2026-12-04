import React, { useState } from 'react';
import {
  Check,
  Clock,
  Coins,
  Copy,
  ExternalLink,
  MessageCircle,
  Sparkles,
  X,
} from 'lucide-react';
import {
  DAILY_REFILL_FLOOR,
  TOKEN_ACTIONS,
  ZALO_SUPPORT_GROUP_URL,
} from '../config/supabaseConfig';
import {
  getNextVietnamRefillCountdown,
  isAccountUnlimited,
  type UserAccount,
} from '../services/authService';
import './authModals.css';

interface TokenLimitModalProps {
  account: UserAccount;
  shortage?: {
    actionLabel: string;
    required: number;
    balance: number;
    banned?: boolean;
  } | null;
  onClose: () => void;
}

export const TokenLimitModal: React.FC<TokenLimitModalProps> = ({
  account,
  shortage,
  onClose,
}) => {
  const [copiedEmail, setCopiedEmail] = useState(false);
  const unlimited = isAccountUnlimited(account);
  const countdown = getNextVietnamRefillCountdown();

  const handleCopyEmail = async () => {
    try {
      await navigator.clipboard.writeText(account.email);
      setCopiedEmail(true);
      setTimeout(() => setCopiedEmail(false), 2000);
    } catch {
      // ignore
    }
  };

  return (
    <div className="vf-modal-backdrop" onClick={onClose}>
      <div
        className="vf-auth-card"
        style={{ maxWidth: 540 }}
        onClick={(e) => e.stopPropagation()}
      >
        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <Coins size={18} color="#fbbf24" />
            <h3 style={{ fontSize: 16, fontWeight: 700 }}>
              {shortage?.banned
                ? 'Tài khoản đang bị tạm khóa'
                : shortage
                ? 'Bạn đã hết Token cho thao tác này'
                : 'Thông tin Token & Gia hạn tài khoản'}
            </h3>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={14} />
          </button>
        </div>

        {/* Shortage Warning */}
        {shortage && !shortage.banned && (
          <div className="alert-box alert-error" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
            Thao tác <strong>{shortage.actionLabel}</strong> cần{' '}
            <strong>{shortage.required} Token</strong>, nhưng tài khoản của bạn hiện còn{' '}
            <strong>{shortage.balance} Token</strong>.
          </div>
        )}

        {shortage?.banned && (
          <div className="alert-box alert-error" style={{ fontSize: 12.5, lineHeight: 1.5 }}>
            Tài khoản <strong>{account.email}</strong> hiện đang bị tạm khóa bởi Admin. Hãy liên hệ
            nhóm Zalo bên dưới để được kiểm tra & mở khóa.
          </div>
        )}

        {/* Current Balance & Daily Refill Summary */}
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: '1fr 1fr',
            gap: 8,
          }}
        >
          <div className="vf-stat-card">
            <span>Số dư hiện tại</span>
            <strong style={{ color: unlimited ? '#6ee7b7' : '#fde68a' }}>
              {unlimited ? '∞ Không giới hạn' : `${account.tokens.toLocaleString()} Token`}
            </strong>
          </div>
          <div className="vf-stat-card">
            <span>
              <Clock size={11} style={{ display: 'inline', marginRight: 4 }} />
              Tự hồi {DAILY_REFILL_FLOOR} Token sau
            </span>
            <strong style={{ fontSize: 15, color: '#7dd3fc' }}>{countdown}</strong>
          </div>
        </div>

        {/* Zalo Upgrade & Support CTA */}
        <div className="vf-zalo-banner">
          <div style={{ fontSize: 13, fontWeight: 700, color: '#e0f2fe', display: 'flex', alignItems: 'center', gap: 6 }}>
            <MessageCircle size={15} color="#38bdf8" />
            Cần dùng nhiều hơn, Gia hạn không giới hạn hoặc Hướng dẫn?
          </div>
          <p style={{ fontSize: 12, color: '#cbd5e1', lineHeight: 1.5 }}>
            Mỗi ngày hệ thống tự hồi lại tối đa <strong>{DAILY_REFILL_FLOOR} Token</strong> (không cộng dồn). Nếu bạn có nhu cầu làm việc nhiều hơn, muốn <strong>Admin gia hạn gói Pro / cấp thêm Token</strong> hoặc cần <strong>hướng dẫn sử dụng chi tiết</strong>, hãy liên hệ trực tiếp qua nhóm Zalo chính thức:
          </p>
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
            <a
              href={ZALO_SUPPORT_GROUP_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="vf-zalo-btn"
              style={{ flex: 1 }}
            >
              <MessageCircle size={15} />
              Liên hệ nhóm Zalo Hỗ trợ & Gia hạn
              <ExternalLink size={13} />
            </a>
            <button
              type="button"
              className="btn btn-sm"
              style={{ height: 38 }}
              onClick={handleCopyEmail}
              title="Copy email tài khoản của bạn để gửi cho Admin trong nhóm Zalo"
            >
              {copiedEmail ? <Check size={13} color="#4ade80" /> : <Copy size={13} />}
              {copiedEmail ? 'Đã copy Email!' : 'Copy Email'}
            </button>
          </div>
          <div style={{ fontSize: 11, color: '#93c5fd' }}>
            Email tài khoản của bạn: <strong>{account.email}</strong> (gửi email này trong nhóm Zalo để Admin gia hạn ngay).
          </div>
        </div>

        {/* Transparent Token Cost Schedule */}
        <div
          style={{
            background: '#0f131d',
            border: '1px solid rgba(255,255,255,0.08)',
            borderRadius: 10,
            padding: 10,
          }}
        >
          <div
            style={{
              fontSize: 11,
              fontWeight: 700,
              textTransform: 'uppercase',
              color: '#94a3b8',
              marginBottom: 8,
              display: 'flex',
              alignItems: 'center',
              gap: 5,
            }}
          >
            <Sparkles size={12} color="#fbbf24" />
            Bảng chi phí Token theo từng lượt render / thao tác
          </div>
          <div style={{ display: 'flex', flexDirection: 'column', gap: 4, maxHeight: 200, overflowY: 'auto' }}>
            {Object.values(TOKEN_ACTIONS).map((item) => (
              <div
                key={item.code}
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  fontSize: 11.5,
                  padding: '4px 6px',
                  borderRadius: 6,
                  background: 'rgba(255,255,255,0.025)',
                }}
              >
                <span style={{ color: '#cbd5e1' }}>{item.labelVi}</span>
                <strong style={{ color: '#fde68a', whiteSpace: 'nowrap', marginLeft: 8 }}>
                  {item.cost} Token
                </strong>
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
};
