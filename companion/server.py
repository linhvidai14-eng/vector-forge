"""
VectorForge Local GPU Companion (Optional)
Run Real-ESRGAN (2x/4x/8x) & Qwen-Image-Layered locally on an NVIDIA GPU for free!

Install:
  pip install fastapi uvicorn pillow numpy
  # For Real-ESRGAN: pip install realesrgan basicsr
  # For Qwen-Image-Layered: pip install diffusers>=0.36 transformers torch accelerate

Run:
  python companion/server.py
Then point VectorForge's Upscale / Magic Layers endpoint to http://127.0.0.1:8787
"""

import base64
import io
from typing import List, Optional

from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from PIL import Image

app = FastAPI(title="VectorForge Local GPU Companion")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["*"],
    allow_headers=["*"],
)


class UpscaleRequest(BaseModel):
    image: str
    scale: int = 4
    model: str = "RealESRGAN_x4plus_anime_6B"


class DecomposeRequest(BaseModel):
    image: str
    num_layers: int = 6


def decode_data_url(data_url: str) -> Image.Image:
    raw = data_url.split(",", 1)[1] if "," in data_url else data_url
    return Image.open(io.BytesIO(base64.b64decode(raw))).convert("RGBA")


def encode_png_data_url(img: Image.Image) -> str:
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    b64 = base64.b64encode(buf.getvalue()).decode("ascii")
    return f"data:image/png;base64,{b64}"


@app.get("/health")
def health():
    return {"ok": True, "service": "vectorforge-gpu-companion"}


@app.post("/api/upscale")
def upscale(req: UpscaleRequest):
    img = decode_data_url(req.image)
    scale = max(2, min(8, req.scale))

    try:
        import numpy as np
        from realesrgan import RealESRGANer
        from basicsr.archs.rrdbnet_arch import RRDBNet

        model_net = RRDBNet(num_in_ch=3, num_out_ch=3, num_feat=64, num_block=6, num_grow_ch=32, scale=4)
        upsampler = RealESRGANer(
            scale=4,
            model_path="https://github.com/xinntao/Real-ESRGAN/releases/download/v0.2.2.4/RealESRGAN_x4plus_anime_6B.pth",
            model=model_net,
            tile=256,
            half=True,
        )
        rgb = np.array(img.convert("RGB"))[:, :, ::-1]
        out_bgr, _ = upsampler.enhance(rgb, outscale=scale)
        out_img = Image.fromarray(out_bgr[:, :, ::-1])
        return {"image": encode_png_data_url(out_img)}
    except ImportError:
        # Clean Lanczos fallback if realesrgan weights aren't installed yet
        nw = min(8192, img.width * scale)
        nh = min(8192, img.height * scale)
        out_img = img.resize((nw, nh), Image.Resampling.LANCZOS)
        return {"image": encode_png_data_url(out_img), "fallback": "lanczos"}
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


@app.post("/api/decompose")
def decompose_layers(req: DecomposeRequest):
    img = decode_data_url(req.image)
    num_layers = max(2, min(10, req.num_layers))

    try:
        import torch
        from diffusers import QwenImageLayeredPipeline

        pipe = QwenImageLayeredPipeline.from_pretrained(
            "Qwen/Qwen-Image-Layered",
            torch_dtype=torch.bfloat16,
        ).to("cuda")
        output = pipe(
            image=img,
            layers=num_layers,
            num_inference_steps=30,
        )
        layers_out: List[dict] = []
        for idx, layer_img in enumerate(output.images[0]):
            layers_out.append({
                "name": f"Qwen Layer {idx + 1}",
                "dataUrl": encode_png_data_url(layer_img.convert("RGBA")),
            })
        return {"layers": layers_out}
    except ImportError as exc:
        raise HTTPException(
            status_code=501,
            detail=f"Qwen-Image-Layered requires PyTorch CUDA + latest diffusers: {exc}",
        )
    except Exception as exc:
        raise HTTPException(status_code=500, detail=str(exc))


if __name__ == "__main__":
    import uvicorn

    uvicorn.run(app, host="127.0.0.1", port=8787)
