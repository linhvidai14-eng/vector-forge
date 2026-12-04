import React from 'react';
import {
  BookOpen,
  ExternalLink,
  Image as ImageIcon,
  Layers,
  MessageCircle,
  ScanFace,
  Sliders,
  Sparkles,
  Wand2,
  X,
} from 'lucide-react';
import { ZALO_SUPPORT_GROUP_URL } from '../config/supabaseConfig';
import './authModals.css';

interface UserGuideModalProps {
  onClose: () => void;
}

const GUIDE_CARDS = [
  {
    icon: Sliders,
    color: '#60a5fa',
    title: '1. Chuyển ảnh sang Vector (SVG / AI / EPS / PDF / DXF)',
    steps: [
      'Mở ảnh từ máy, kéo thả hoặc bấm Ctrl+V dán trực tiếp ảnh từ Clipboard.',
      'Chọn 1 trong 4 nút Cấu hình nhanh: Hoạt hình, Ảnh chụp (64 màu), Logo / Text (thẳng cạnh sao/khung & tròn vòng cung) hoặc Tối đa (Siêu nét).',
      'Dùng Cọ làm tròn nét cục bộ để bo mượt riêng từng vùng mà không làm hỏng chữ. Bấm Copy SVG hoặc Tải .SVG / .AI / .EPS / .PDF / .DXF.',
    ],
  },
  {
    icon: Wand2,
    color: '#34d399',
    title: '2. Upscale AI Real-ESRGAN (2× – 8×) & Upscale tiếp nhiều vòng',
    steps: [
      'Vào tab Upscale AI → giữ mặc định AI Real-ESRGAN (Nét thật) → chọn 2×, 4× hoặc 8× → bấm Làm nét ảnh ngay (tải model 1 lần duy nhất, lưu cache vĩnh viễn).',
      'So sánh trực tiếp Ảnh gốc vs Sau Upscale ở chế độ 2 bên (D) hoặc Kéo trượt (S).',
      'Chuột phải vào ảnh sau Upscale → chọn "Thay thế ảnh gốc (để Upscale tiếp)" nếu muốn làm nét thêm vòng 2 hoặc chỉnh sửa/Vector hóa từ bản nét (có nút Hoàn tác bất cứ lúc nào).',
    ],
  },
  {
    icon: ScanFace,
    color: '#f472b6',
    title: '3. AI Làm rõ nét Khuôn mặt & Tóc (GFPGAN v1.4 / GPEN-256)',
    steps: [
      'Trong tab Upscale AI, cuộn xuống mục Làm rõ nét Khuôn mặt & Tóc → chọn GFPGAN v1.4 (512px) hoặc GPEN-256 (Nhanh).',
      'Bấm Làm rõ nét khuôn mặt & tóc ngay — AI tự tìm tất cả khuôn mặt, phục hồi mắt, lông mi, mũi, môi & sợi tóc trong khi giữ nguyên 100% nền gốc.',
      'Có thể tick "Tự làm nét khuôn mặt ngay sau khi bấm Upscale" để chạy liên hoàn 1 chạm.',
    ],
  },
  {
    icon: Layers,
    color: '#a78bfa',
    title: '4. Tách Layer AI (RMBG-1.4) & Khôi phục nền hậu kỳ (LaMa / MI-GAN)',
    steps: [
      'Vào tab Tách Layer → bấm Tách chủ thể AI (BRIA RMBG-1.4) để xóa nền sạch kể cả tóc và bóng mờ.',
      'Bấm Khôi phục nền sạch bằng LaMa Neural AI / MI-GAN v2 (miễn phí, giữ nguyên 100% chi tiết nền gốc).',
      'Mỗi layer đều có thể Copy PNG dán sang Canva/Photoshop, tải PNG riêng, gửi sang Vector hóa hoặc xuất SVG đa Layer.',
    ],
  },
  {
    icon: ImageIcon,
    color: '#38bdf8',
    title: '5. Photo Studio độc lập (Mở tab riêng chỉnh màu, Blur & Xóa vật thể AI)',
    steps: [
      'Bấm nút Chỉnh sửa ảnh trên thanh công cụ (hoặc icon ↗ kế bên để mở hẳn tab trình duyệt mới đồng bộ 2 chiều).',
      'Chỉnh Ánh sáng, Tương phản, Nhiệt độ màu, Độ bão hòa, kênh RGB, Sắc nét theo biểu đồ RGB Histogram hoặc bấm Cân bằng tự động.',
      'Dùng công cụ khoanh vùng (Vuông / Tròn / Tự do / Cọ chọn) để Blur vùng chọn, che Mosaic, Xóa vật thể AI (LaMa) hoặc Làm nét mặt AI riêng từng nhân vật.',
    ],
  },
];

export const UserGuideModal: React.FC<UserGuideModalProps> = ({ onClose }) => {
  return (
    <div className="vf-modal-backdrop" onClick={onClose}>
      <div className="vf-modal-wide" style={{ maxWidth: 820 }} onClick={(e) => e.stopPropagation()}>
        <div className="vf-modal-header">
          <div style={{ display: 'flex', alignItems: 'center', gap: 9 }}>
            <div
              style={{
                width: 32,
                height: 32,
                borderRadius: 9,
                background: 'linear-gradient(135deg, #4f8cff, #06b6d4)',
                display: 'grid',
                placeItems: 'center',
                color: '#fff',
              }}
            >
              <BookOpen size={17} />
            </div>
            <div>
              <div style={{ fontSize: 15, fontWeight: 700 }}>
                Hướng dẫn nhanh — VectorForge Studio
              </div>
              <div style={{ fontSize: 11.5, color: '#94a3b8' }}>
                Phím tắt khung ảnh: <strong>B</strong> (Ảnh gốc) • <strong>V</strong> (Vector/Sau nét) • <strong>S</strong> (Kéo trượt) • <strong>D</strong> (2 bên) • <strong>P</strong> (Đường Path) • <strong>Ctrl+V</strong> (Dán ảnh)
              </div>
            </div>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            <X size={14} />
            Đóng
          </button>
        </div>

        <div className="vf-modal-body">
          <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 10 }}>
            {GUIDE_CARDS.map((card) => {
              const Icon = card.icon;
              return (
                <div
                  key={card.title}
                  style={{
                    background: '#171c2b',
                    border: '1px solid rgba(255,255,255,0.08)',
                    borderRadius: 11,
                    padding: '12px 14px',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 6,
                  }}
                >
                  <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 700, fontSize: 13, color: '#f8fafc' }}>
                    <Icon size={16} color={card.color} />
                    <span>{card.title}</span>
                  </div>
                  <ul style={{ margin: '0 0 0 18px', padding: 0, display: 'flex', flexDirection: 'column', gap: 4, fontSize: 12, color: '#cbd5e1', lineHeight: 1.5 }}>
                    {card.steps.map((s) => (
                      <li key={s}>{s}</li>
                    ))}
                  </ul>
                </div>
              );
            })}
          </div>

          <div className="vf-zalo-banner">
            <div style={{ display: 'flex', alignItems: 'center', gap: 7, fontSize: 13, fontWeight: 700, color: '#e0f2fe' }}>
              <Sparkles size={15} color="#38bdf8" />
              Cần hướng dẫn chi tiết, góp ý tính năng hoặc gia hạn thêm Token?
            </div>
            <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 10, flexWrap: 'wrap' }}>
              <span style={{ fontSize: 12, color: '#cbd5e1' }}>
                Tham gia nhóm Zalo hỗ trợ chính thức để nhận hướng dẫn trực tiếp & gia hạn gói không giới hạn từ Admin.
              </span>
              <a
                href={ZALO_SUPPORT_GROUP_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="vf-zalo-btn"
              >
                <MessageCircle size={15} />
                Mở nhóm Zalo hỗ trợ
                <ExternalLink size={13} />
              </a>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
