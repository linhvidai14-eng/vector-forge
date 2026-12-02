# VectorForge Local GPU Companion (Optional)

Run **Real-ESRGAN (2× / 4× / 8×)** and **Qwen-Image-Layered (Canva Magic Layers equivalent)** 100% locally on your NVIDIA GPU for free!

## Setup

```bash
pip install fastapi uvicorn pillow numpy
# Optional: Real-ESRGAN 2x-8x GPU upscaling
pip install realesrgan basicsr
# Optional: Qwen-Image-Layered (requires NVIDIA GPU 16-24GB VRAM)
pip install torch diffusers transformers accelerate
```

## Run

```bash
python companion/server.py
```

Server starts at `http://127.0.0.1:8787`:
- Upscale endpoint: `http://127.0.0.1:8787/api/upscale`
- Magic Layers endpoint: `http://127.0.0.1:8787/api/decompose`

VectorForge connects to these endpoints automatically out of the box!
