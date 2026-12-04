/**
 * VectorForge Auth, Token Economy & Supabase Configuration
 *
 * Để bật bảo mật thật phía Server (PostgreSQL RLS + Google/Facebook OAuth thật):
 * 1. Chạy file `supabase/schema.sql` trong Supabase SQL Editor.
 * 2. Dán SUPABASE_URL và SUPABASE_ANON_KEY vào bên dưới rồi chạy `npm run build`.
 *    (Xem hướng dẫn chi tiết 5 phút tại `supabase/SETUP_AUTH_GUIDE.md`).
 *
 * Khi 2 giá trị dưới đây đang để trống, app tự chạy Chế độ Test Local trên trình duyệt
 * để bạn trải nghiệm đầy đủ màn hình đăng nhập, 1000 token, hồi 300/ngày, Modal Zalo & Admin Dashboard.
 */

export const SUPABASE_URL = 'https://dffvvxxnhslwjjmwvmqt.supabase.co';
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImRmZnZ2eHhuaHNsd2pqbXd2bXF0Iiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYzNjUxNDUsImV4cCI6MjExMTk0MTE0NX0.zWzxHh4JZyI7XPEuNoNDFJUnUQGnPiss1rmbdn6RkoY';

// Admin roles are enforced 100% server-side in Supabase PostgreSQL RLS (never exposed in client bundle!)
export const ADMIN_EMAILS: readonly string[] = [];

// Bật/tắt nút Facebook OAuth trên giao diện (đặt true sau khi gắn Facebook App ID trong Supabase)
export const ENABLE_FACEBOOK_OAUTH = false;

export const ZALO_SUPPORT_GROUP_URL = 'https://zalo.me/g/aumzs3jzsgdt6ty0vxri';

export const INITIAL_SIGNUP_TOKENS = 1000;
export const DAILY_REFILL_FLOOR = 300; // Hồi về đúng 300 mỗi ngày (không cộng dồn)

export type TokenActionCode =
  | 'vector_trace'
  | 'vector_export'
  | 'batch_item'
  | 'upscale_classic'
  | 'upscale_esrgan_2x'
  | 'upscale_esrgan_4x'
  | 'upscale_esrgan_8x'
  | 'upscale_cloud_ai'
  | 'face_restore'
  | 'ai_matting'
  | 'ai_bg_restore'
  | 'layer_decompose'
  | 'ai_generate_image'
  | 'photo_studio_apply'
  | 'photo_studio_ai_erase'
  | 'photo_studio_face_restore';

export interface TokenActionSpec {
  code: TokenActionCode;
  labelVi: string;
  labelEn: string;
  cost: number;
  category: 'vector' | 'upscale' | 'layers' | 'photo';
}

export const TOKEN_ACTIONS: Record<TokenActionCode, TokenActionSpec> = {
  vector_trace: {
    code: 'vector_trace',
    labelVi: 'Vector hóa ảnh / Áp dụng Preset mới',
    labelEn: 'Vectorize Image / Preset',
    cost: 10,
    category: 'vector',
  },
  vector_export: {
    code: 'vector_export',
    labelVi: 'Xuất / Copy file Vector (.SVG, .AI, .EPS, .PDF, .DXF)',
    labelEn: 'Export / Copy Vector File',
    cost: 15,
    category: 'vector',
  },
  batch_item: {
    code: 'batch_item',
    labelVi: 'Xử lý hàng loạt (mỗi ảnh trong gói ZIP)',
    labelEn: 'Batch Export (per image)',
    cost: 10,
    category: 'vector',
  },
  upscale_classic: {
    code: 'upscale_classic',
    labelVi: 'Upscale Cổ điển (Catmull-Rom)',
    labelEn: 'Classic Upscale',
    cost: 5,
    category: 'upscale',
  },
  upscale_esrgan_2x: {
    code: 'upscale_esrgan_2x',
    labelVi: 'AI Real-ESRGAN Upscale 2×',
    labelEn: 'Real-ESRGAN AI 2×',
    cost: 25,
    category: 'upscale',
  },
  upscale_esrgan_4x: {
    code: 'upscale_esrgan_4x',
    labelVi: 'AI Real-ESRGAN Upscale 4×',
    labelEn: 'Real-ESRGAN AI 4×',
    cost: 40,
    category: 'upscale',
  },
  upscale_esrgan_8x: {
    code: 'upscale_esrgan_8x',
    labelVi: 'AI Real-ESRGAN Upscale 8×',
    labelEn: 'Real-ESRGAN AI 8×',
    cost: 60,
    category: 'upscale',
  },
  upscale_cloud_ai: {
    code: 'upscale_cloud_ai',
    labelVi: 'Làm nét ảnh bằng AI Cloud (Gemini / OpenAI / GPU)',
    labelEn: 'Cloud AI Enhance',
    cost: 35,
    category: 'upscale',
  },
  face_restore: {
    code: 'face_restore',
    labelVi: 'AI Làm rõ nét Khuôn mặt & Tóc (GFPGAN / GPEN)',
    labelEn: 'AI Face & Hair Restoration',
    cost: 45,
    category: 'upscale',
  },
  ai_matting: {
    code: 'ai_matting',
    labelVi: 'AI Tách chủ thể sạch nền (RMBG-1.4 / MODNet)',
    labelEn: 'AI Subject Matting',
    cost: 30,
    category: 'layers',
  },
  ai_bg_restore: {
    code: 'ai_bg_restore',
    labelVi: 'AI Khôi phục nền hậu kỳ (LaMa / MI-GAN / Cloud)',
    labelEn: 'AI Background Inpaint',
    cost: 40,
    category: 'layers',
  },
  layer_decompose: {
    code: 'layer_decompose',
    labelVi: 'Tách Poster đa lớp tự động (Magic Layers)',
    labelEn: 'Auto Multi-Layer Decompose',
    cost: 20,
    category: 'layers',
  },
  ai_generate_image: {
    code: 'ai_generate_image',
    labelVi: 'Tạo ảnh mới từ Prompt AI → Vector',
    labelEn: 'AI Text-to-Image Generation',
    cost: 30,
    category: 'upscale',
  },
  photo_studio_apply: {
    code: 'photo_studio_apply',
    labelVi: 'Photo Studio — Lưu / Xuất ảnh đã chỉnh sửa',
    labelEn: 'Photo Studio Export / Apply',
    cost: 10,
    category: 'photo',
  },
  photo_studio_ai_erase: {
    code: 'photo_studio_ai_erase',
    labelVi: 'Photo Studio — Xóa vật thể AI (LaMa Neural)',
    labelEn: 'Photo Studio AI Object Eraser',
    cost: 35,
    category: 'photo',
  },
  photo_studio_face_restore: {
    code: 'photo_studio_face_restore',
    labelVi: 'Photo Studio — Làm nét khuôn mặt & tóc AI',
    labelEn: 'Photo Studio AI Face Restore',
    cost: 45,
    category: 'photo',
  },
};

export function isAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const clean = email.trim().toLowerCase();
  return (ADMIN_EMAILS as readonly string[]).includes(clean);
}
