# VectorForge Studio — AI Vectorize, Real-ESRGAN Upscale, Face Restore, Magic Layers & Photo Studio

[![Live Web App](https://img.shields.io/badge/Live%20Web%20App-VectorForge%20Studio-4f8cff?style=for-the-badge)](https://linhvidai14-eng.github.io/vector-forge/)
[![Zalo Support](https://img.shields.io/badge/Nh%C3%B3m%20Zalo-H%E1%BB%97%20tr%E1%BB%A3%20%26%20Gia%20h%E1%BA%A1n-0068ff?style=for-the-badge)](https://zalo.me/g/aumzs3jzsgdt6ty0vxri)
[![License: MIT](https://img.shields.io/badge/License-MIT-22c55e?style=for-the-badge)](LICENSE)

**VectorForge** là bộ công cụ xử lý hình ảnh & đồ họa vector chạy **100% trực tiếp trên trình duyệt (WebGPU / WebAssembly)**, tích hợp trọn gói 5 phòng máy chuyên sâu trong 1 giao diện duy nhất:

1. **Chuyển ảnh sang Vector siêu nét** (`SVG`, `AI`, `EPS`, `PDF`, `DXF`) với lõi hình học thẳng cạnh & vòng cung chuẩn xác.
2. **AI Upscale Real-ESRGAN x4plus (2×–8×)** tái tạo chi tiết thật trên GPU trình duyệt, không cần API key.
3. **AI Làm rõ nét Khuôn mặt & Tóc (GFPGAN v1.4 / GPEN-256 + OpenCV YuNet)** khôi phục mắt, lông mi, môi & sợi tóc giữ nguyên 100% nền gốc.
4. **Tách Layer AI (BRIA RMBG-1.4) & Khôi phục nền hậu kỳ (LaMa / MI-GAN Neural Inpainting)**.
5. **Photo Studio độc lập (mở tab riêng)** chỉnh màu, cân bằng ánh sáng, RGB Histogram, khoanh vùng Blur/Mosaic & Xóa vật thể AI.
6. **Hệ thống Tài khoản, Token theo lượt & Bảng Quản Trị Admin** hỗ trợ đăng nhập Google / Facebook qua **Supabase Open-Source (PostgreSQL RLS)**.

> 🌐 **Dùng ngay trên Web:** https://linhvidai14-eng.github.io/vector-forge/  
> 💬 **Nhóm Zalo hướng dẫn sử dụng & gia hạn Token:** https://zalo.me/g/aumzs3jzsgdt6ty0vxri

---

## 🖼️ Giới thiệu trực quan từng tính năng

### 1. Chuyển ảnh sang Vector siêu nét & Lõi Hình học chuẩn Logo/Text
- **4 cấu hình 1 chạm:** `Hoạt hình`, `Ảnh chụp (64 màu)`, `Logo / Text` (lõi hình học tự làm thẳng cạnh ngôi sao/khung chữ nhật & bo tròn vòng cung mượt giảm điểm neo), và **`Tối đa (Siêu nét)`** (không giới hạn màu, giữ độ phân giải lên tới 2048px).
- **Cọ làm tròn nét cục bộ (`Smooth Brush`)** + **Tự bảo vệ Chữ & Góc vuông** + **Xử lý hàng loạt nhiều ảnh (`.ZIP`)** kèm thanh chuyển nhanh nhiều ảnh và menu chuột phải **Copy PNG / Copy SVG**.

![Chuyển ảnh sang Vector siêu nét trên VectorForge](docs/images/01-vector-ultra-fidelity.png)

---

### 2. Upscale AI Real-ESRGAN x4plus (2×–8×) & Chuột phải thay thế ảnh gốc
- Tích hợp mạng nơ-ron **Real-ESRGAN x4plus (`34MB FP16` / `67MB FP32`)** chạy trực tiếp trên **WebGPU/WASM** (chỉ tải model 1 lần duy nhất và tự lưu cache trình duyệt), tái tạo chi tiết sắc nét thay vì nội suy mờ.
- Khung **So sánh trực tiếp Ảnh gốc vs Sau Upscale** (`2 bên` / `Kéo trượt`).
- **Chuột phải vào ảnh sau Upscale → `Thay thế ảnh gốc (để Upscale tiếp)`** + lịch sử **`Hoàn tác / Làm lại`** 15 bước.

![So sánh Trước và Sau khi Upscale 4x bằng Real-ESRGAN x4plus trên WebGPU](docs/images/02-realesrgan-upscale.png)

---

### 3. AI Làm rõ nét Khuôn mặt & Tóc chuyên sâu (`GFPGAN v1.4` + `GPEN-256` + `OpenCV YuNet`)
- Tự động nhận diện đa khuôn mặt bằng **OpenCV YuNet** và tái tạo chi tiết **mắt, lông mi, gọng kính, mũi, môi & từng sợi tóc** bằng **TencentARC GFPGAN v1.4 (512px)** hoặc **GPEN-BFR-256 (Nhanh)**.
- Hòa trộn viền mượt & cân bằng tông da tự nhiên — **giữ nguyên 100% nền gốc**, có tùy chọn **tự động làm nét khuôn mặt ngay sau khi Upscale** hoặc khoanh vùng làm nét riêng từng nhân vật trong Photo Studio.

![Làm rõ nét khuôn mặt và tóc 3 người bằng GFPGAN v1.4 giữ nguyên nền gốc](docs/images/03-gfpgan-face-restore.png)

---

### 4. Photo Studio độc lập (Mở tab riêng & Đồng bộ 2 chiều về VectorForge)
- Bấm **`Chỉnh sửa ảnh`** hoặc mở hẳn **1 tab trình duyệt riêng** (`?studio=photo`) đồng bộ dữ liệu ảnh 2 chiều không ảnh hưởng các tab khác.
- **Biểu đồ ánh sáng RGB Histogram thời gian thực**, **`Cân bằng tự động`**, đầy đủ thanh chỉnh **Ánh sáng** (Exposure, Brightness, Contrast, Highlights, Shadows, Whites, Blacks), **Màu sắc & Kênh RGB** (Temperature, Tint, Saturation, Vibrance, Hue, Red/Green/Blue), **Sắc nét / Clarity / Denoise / Vignette** và **8 bộ lọc màu nhanh**.
- **4 công cụ khoanh vùng** (`Vuông`, `Tròn/Elip`, `Tự do Lasso`, `Cọ tô vùng`) kèm thao tác 1 chạm: **Blur vùng chọn**, **Mosaic**, **Xóa vật thể AI (LaMa Neural)**, **Vá nhanh**, **Xóa trong suốt**, **Nét mặt AI**, cùng công cụ **Cắt ảnh (`Crop`), Xoay/Lật, Đổi cỡ & Xuất `.PNG/.JPG/.WEBP`**.

![VectorForge Photo Studio mở tab riêng với RGB Histogram, chỉnh màu và khoanh vùng Blur/Xóa AI](docs/images/04-photo-studio.png)

---

### 5. Tách Layer AI (`RMBG-1.4`) & Khôi phục nền hậu kỳ (`LaMa` / `MI-GAN Neural`)
- Tách sạch chủ thể (kèm khử viền lem màu & cắt bóng mờ) bằng **BRIA RMBG-1.4** / **MODNet** ngay trên trình duyệt.
- Khôi phục nền hậu kỳ giữ nguyên **100% nội dung ảnh gốc** bằng **Samsung LaMa (62MB)**, **MI-GAN v2 (28MB)** hoặc **Gemini Free API**.
- Xuất từng layer PNG, **Copy PNG vào Clipboard**, tải trọn bộ `.ZIP`, hoặc xuất **Multi-Layer `.SVG`** cho Illustrator.

![Tách Layer chủ thể RMBG-1.4 và khôi phục nền hậu kỳ Neural AI giữ nguyên 100% chữ và chi tiết gốc](docs/images/05-ai-layers-inpaint.png)

---

### 6. Trải nghiệm Dùng thử nhanh (300 Token), Đăng ký (+1.000 Token) & Hướng dẫn trong app
- **Dùng thử nhanh ngay (`300 Token`, không cần đăng ký):** Người mới có thể bấm vào trải nghiệm ngay mọi tính năng; khi hết 300 token hệ thống tự mời đăng ký tài khoản.
- **Đăng ký / Đăng nhập nhanh bằng Google, Facebook hoặc Email:** Tài khoản mới nhận ngay **`1.000 Token`** miễn phí, tự động hồi **`300 Token/ngày`** (không cộng dồn, theo giờ Việt Nam `UTC+7`).
- Tích hợp sẵn nút **`Hướng dẫn`** trực tiếp trên thanh công cụ phần mềm (tóm tắt 5 quy trình + phím tắt) và nút liên hệ **nhóm Zalo hỗ trợ & gia hạn Token**.
- Hỗ trợ kết nối bảo mật máy chủ **Supabase Open-Source (PostgreSQL RLS)** và **Bảng Quản Trị Admin** tự động nhận diện tài khoản quản trị viên.

![Màn hình Đăng nhập VectorForge Studio với nút Dùng thử nhanh 300 Token, Google, Facebook và Zalo hỗ trợ](docs/images/06-admin-auth-tokens.png)

---

## ⚙️ Cài đặt & Chạy Local

```bash
npm install
npm run dev
```

Mở trình duyệt tại **`http://127.0.0.1:5173/`**.

### Đóng gói Production

```bash
npm run build
```

Mã build tĩnh nằm trong `dist/` và tự động triển khai lên GitHub Pages qua [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml).

### Kích hoạt Bảo mật Supabase Server thật (Google & Facebook OAuth + RLS)
- Xem hướng dẫn 5 phút tại [`supabase/SETUP_AUTH_GUIDE.md`](supabase/SETUP_AUTH_GUIDE.md).
- File SQL Schema + RLS bảo mật nằm tại [`supabase/schema.sql`](supabase/schema.sql).

---

## 📜 Giấy phép

Phát hành theo giấy phép **MIT License**.
