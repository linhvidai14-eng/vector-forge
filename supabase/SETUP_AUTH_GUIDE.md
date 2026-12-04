# Hướng Dẫn Kích Hoạt Bảo Mật Supabase (Email + Google + Facebook OAuth + Token Server)

> Hoàn thành trong **5 phút**, **0\$/tháng** (miễn phí 50.000 người dùng/tháng).
> Chống hack F12 tuyệt đối vì toàn bộ số dư Token, cơ chế hồi 300 token/ngày và quyền Admin chạy trên **PostgreSQL RLS + Server RPC**.

## Bước 1: Tạo Project Supabase miễn phí
1. Truy cập https://supabase.com/dashboard và đăng nhập (có thể dùng GitHub/Google).
2. Bấm **New Project** → đặt tên `vectorforge-auth`, chọn Region **Singapore** (nhanh nhất cho Việt Nam).
3. Chờ ~1 phút khởi tạo xong, mở mục **SQL Editor** → bấm **New Query**.
4. Mở file `supabase/schema.sql` trong thư mục dự án, copy toàn bộ dán vào SQL Editor rồi bấm **Run**.
   - Script tự tạo bảng `vf_profiles`, `vf_usage_logs`, bật RLS chống sửa token, cấp mặc định **1.000 token**, tự hồi **300 token/ngày (không cộng dồn, giờ VN UTC+7)** và gán quyền **Admin không giới hạn** cho:
     - `holi1512@gmail.com`
     - `linhvidai14@gmail.com`

## Bước 2: Bật Đăng nhập nhanh bằng Google & Facebook
1. Trong Supabase Dashboard, vào **Authentication → URL Configuration**:
   - **Site URL**: `http://127.0.0.1:5173` (khi lên web thì đổi thành domain web của bạn).
   - **Redirect URLs**: thêm `http://127.0.0.1:5173/**`, `http://localhost:5173/**`, và domain web của bạn.
2. Vào **Authentication → Providers → Google**:
   - Bật **Enable Sign in with Google**.
   - Tạo OAuth Client ID tại https://console.cloud.google.com/apis/credentials (Authorized Redirect URI lấy đúng dòng Callback URL mà Supabase hiển thị: `https://<PROJECT_REF>.supabase.co/auth/v1/callback`).
   - Dán `Client ID` và `Client Secret` vào Supabase → **Save**.
3. Vào **Authentication → Providers → Facebook**:
   - Bật **Enable Sign in with Facebook**.
   - Tạo App tại https://developers.facebook.com/apps → thêm **Facebook Login** → dán Callback URL của Supabase vào **Valid OAuth Redirect URIs**.
   - Dán `App ID` và `App Secret` vào Supabase → **Save**.

## Bước 3: Gắn `SUPABASE_URL` và `SUPABASE_ANON_KEY` vào VectorForge
1. Trong Supabase Dashboard, vào **Project Settings → API**:
   - Copy **Project URL** (`https://xxxx.supabase.co`).
   - Copy **anon / public key** (`eyJhbGci...`). *(Key `anon` an toàn khi đặt ở Frontend vì mọi bảng đều khóa bằng RLS!)*.
2. Mở file `src/config/supabaseConfig.ts` trong dự án và dán 2 giá trị vào `SUPABASE_URL` và `SUPABASE_ANON_KEY`, sau đó chạy lại `npm run build`.
   - Khi có cấu hình Supabase hợp lệ, VectorForge sẽ tự động chuyển từ **Chế độ Test Local** sang **Chế độ Bảo mật Supabase Thật (Server RLS)**!
