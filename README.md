# VectorForge — Open-Source Image to Vector & Magic Layers Studio

**VectorForge** is a fast, 100% browser-based open-source studio that converts raster images (`PNG`, `JPG`, `WebP`, `BMP`) into crisp, editable vector graphics (`SVG`, `AI`, `EPS`, `PDF`, `DXF`), with built-in **Magic Layer Decomposition**, **Local Smooth Brush**, **Auto Text Protection**, and **2×–8× AI Upscaling**.

---

## Key Features

- **3 One-Click Quick Presets:**
  - 🎨 **Cartoon / Illustration:** Smooth organic Bézier curves + salient 24-color palette.
  - 📷 **Photo / 3D:** Up to 64-color palette with automatic anchor-point reduction.
  - 🔤 **With Text & Logo:** Crisp rectilinear edges + Auto Text Protection.
- **Clean-Room Shared-Edge Planar Graph + Cubic Bézier Engine (MIT):**
  - Runs off the main thread in a **Web Worker** (~200–450 ms!).
  - **Exact Shared-Edge Planar Topology:** Adjacent color regions share exact mathematically reversed Cubic Bézier curves (**zero hairline white gaps**).
  - **Auto Text & Sharp Shape Protection:** Automatically detects high-contrast text strokes and rectilinear shapes so smoothing never melts typography.
  - **Local Smooth Brush (`Cọ làm tròn nét cục bộ`):** Paint directly over jagged 3D shading zones (e.g., hair/clouds) to selectively round curves and slash anchor points without touching text!
  - **2–64 Color Chroma-Salient Palettes:** 14 suggested presets (`2` → `64`) + custom color-count slider + live canvas **Eyedropper**.
- **Magic Layers (`Tách Layer` — Canva Magic Layers Workflow):**
  - **Free In-Browser Auto Decompose:** Splits posters into transparent PNG layers (Logo/Header, Text clusters, Main Subject, Foreground Elements, plus an **auto-inpainted clean Background**!).
  - **Interactive Box Cutout:** Drag a box over any logo, text block, lotus flower, or character to extract a crisp transparent PNG layer with optional background inpainting.
  - **Qwen-Image-Layered Integration:** Connect to open-source [`QwenLM/Qwen-Image-Layered`](https://github.com/QwenLM/Qwen-Image-Layered) via the included `companion/server.py` (NVIDIA GPU) or Cloud API.
  - **Per-Layer Actions:** Toggle visibility, rename, **Copy PNG to Clipboard** (paste directly into Photoshop/Canva/PowerPoint!), **Download PNG**, **Send Layer to Vectorize**, **All PNGs `.ZIP`**, or **Export Multi-Layer `.SVG`** (named `<g>` groups for Adobe Illustrator!).
- **Pre-Vectorization Upscale (`2× / 4× / 8×`) & AI Enhance:**
  - **Local Free Progressive `2× / 4× / 8×` Upscaler:** Edge-preserving Bilateral denoise + multi-stage Catmull-Rom + Unsharp Mask + download full enhanced PNG.
  - **Google Gemini API (BYOK + Auto-Detect Models):** 1-click link to Google AI Studio + automatic model/tier detection (`GET /v1beta/models`).
  - **OpenRouter 1-Click Google OAuth PKCE:** Sign in with Google to receive an API key automatically in-browser.
  - **OpenAI (`gpt-image-1`) & Local Real-ESRGAN (`companion/server.py`)**.
- **Designer Canvas & Multi-Format Export:**
  - Drag & drop, `Ctrl+V` paste, Batch `.ZIP`, **Side-by-Side Dual View (`D`)**, **Split Curtain (`S`)**, **Paths Overlay (`P`)**, **Copy SVG (`Ctrl+V` into Illustrator)**, `.SVG`, `.AI`, `.EPS`, `.PDF`, `.DXF`.

---

## Quick Start

```bash
npm install
npm run dev
```

Open `http://localhost:5173`.

## Production Build & GitHub Pages

```bash
npm run build
```

Static bundle is emitted into `dist/` and deploys automatically to GitHub Pages via `.github/workflows/deploy.yml`.

## Optional Local NVIDIA GPU Companion

See [companion/README.md](companion/README.md) to run **Real-ESRGAN 2×–8×** and **Qwen-Image-Layered** offline on your own NVIDIA GPU.

## License

MIT License
