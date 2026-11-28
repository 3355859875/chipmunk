"""Local text/image embeddings using the pinned Tencent WeMM-Embedding-4B model."""
from __future__ import annotations

import base64
import binascii
import io
import math
import os
import threading
import warnings
from contextlib import asynccontextmanager
from typing import Annotated, Literal, Protocol

from fastapi import FastAPI, HTTPException
from PIL import Image, UnidentifiedImageError
from pydantic import BaseModel, Field

MODEL = "tencent/WeMM-Embedding-4B"
REVISION = "41a4fafdd26252ddff05c025413af7e61e26f08e"
PREPROCESSING = "wemm-transformers-5.2.0-image16-v1"
DIMENSIONS = (64, 128, 256, 512, 1024, 2560)
MAX_IMAGE_BYTES = 10 * 1024 * 1024
MAX_IMAGE_PIXELS = 20_000_000


class TextInput(BaseModel):
    type: Literal["text"]
    text: str = Field(min_length=1, max_length=20_000)


class ImageInput(BaseModel):
    type: Literal["image"]
    # Raw base64 bytes, not an arbitrary URL or filesystem path.
    base64: str = Field(min_length=1, max_length=((MAX_IMAGE_BYTES + 2) // 3) * 4)


Input = Annotated[TextInput | ImageInput, Field(discriminator="type")]


class EmbedRequest(BaseModel):
    inputs: list[Input] = Field(min_length=1, max_length=8)
    dimension: int = 2560


class Engine(Protocol):
    def encode(self, inputs: list[TextInput | ImageInput], dimension: int) -> list[list[float]]: ...


def decode_image(encoded: str) -> Image.Image:
    try:
        raw = base64.b64decode(encoded, validate=True)
        if not raw or len(raw) > MAX_IMAGE_BYTES:
            raise ValueError("Image is empty or exceeds the size limit")
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(io.BytesIO(raw)) as image:
                if image.format not in {"PNG", "JPEG", "GIF", "WEBP"}:
                    raise ValueError("Unsupported image format")
                if image.width * image.height > MAX_IMAGE_PIXELS:
                    raise ValueError("Image exceeds the pixel limit")
                return image.convert("RGB")
    except (binascii.Error, UnidentifiedImageError, Image.DecompressionBombError, Image.DecompressionBombWarning, OSError) as exc:
        raise ValueError("Invalid or unsafe image") from exc


class WeMMEngine:
    def __init__(self) -> None:
        # Import the large optional dependencies only when starting inference.
        import torch
        from qwen_vl_utils import process_vision_info
        from transformers import AutoModel, AutoProcessor

        self.torch = torch
        self.process_vision_info = process_vision_info
        device = os.environ.get("WEMM_DEVICE", "auto")
        if device == "auto":
            device = "cuda" if torch.cuda.is_available() else "mps" if torch.backends.mps.is_available() else "cpu"
        if device not in {"cuda", "mps", "cpu"}:
            raise ValueError("WEMM_DEVICE must be auto, cuda, mps or cpu")
        self.device = device
        local_only = os.environ.get("WEMM_LOCAL_FILES_ONLY", "false").lower() in {"1", "true", "yes"}
        options = {"revision": REVISION, "trust_remote_code": True, "local_files_only": local_only}
        self.processor = AutoProcessor.from_pretrained(MODEL, **options)
        self.model = AutoModel.from_pretrained(MODEL, dtype=torch.bfloat16, **options).to(device)
        self.model.eval()
        self.lock = threading.Lock()

    def encode(self, inputs: list[TextInput | ImageInput], dimension: int) -> list[list[float]]:
        out = []
        # Serial inference avoids concurrent GPU model calls and unbounded memory spikes.
        with self.lock, self.torch.inference_mode():
            for item in inputs:
                content = {"type": "text", "text": item.text} if isinstance(item, TextInput) else {"type": "image", "image": decode_image(item.base64)}
                messages = [{"role": "user", "content": [content]}]
                prompt = self.processor.apply_chat_template(messages, tokenize=False, add_generation_prompt=False)
                images, videos, video_kwargs = self.process_vision_info(
                    messages, image_patch_size=16, return_video_kwargs=True, return_video_metadata=True,
                )
                # This endpoint accepts text or a single image, never video.
                inputs_for_model = self.processor(text=prompt, images=images, videos=videos,
                                                  video_metadata=None, return_tensors="pt", **video_kwargs).to(self.device)
                vector = self.model.embedding(**inputs_for_model).float()
                if vector.ndim != 2 or vector.shape != (1, 2560):
                    raise RuntimeError("Unexpected WeMM output shape")
                vector = self.torch.nn.functional.normalize(vector[..., :dimension], dim=-1)
                out.append(vector[0].cpu().tolist())
        return out


def create_app(engine: Engine | None = None) -> FastAPI:
    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.engine = engine if engine is not None else WeMMEngine()
        yield

    app = FastAPI(title="Chipmunk WeMM embedding service", lifespan=lifespan)

    @app.get("/health")
    def health():
        return {"model": MODEL, "revision": REVISION, "preprocessing": PREPROCESSING, "dimensions": DIMENSIONS}

    @app.post("/v1/embeddings")
    def embeddings(request: EmbedRequest):
        if request.dimension not in DIMENSIONS:
            raise HTTPException(422, "Unsupported dimension")
        # Validate images before inference even when an alternate engine is used.
        try:
            for item in request.inputs:
                if isinstance(item, ImageInput):
                    decode_image(item.base64)
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        try:
            vectors = app.state.engine.encode(request.inputs, request.dimension)
            if len(vectors) != len(request.inputs) or any(
                len(v) != request.dimension or not all(math.isfinite(x) for x in v)
                or not 0.999 <= math.sqrt(sum(x * x for x in v)) <= 1.001 for v in vectors
            ):
                raise RuntimeError("Invalid embedding output")
        except Exception as exc:
            raise HTTPException(503, "Embedding inference failed") from exc
        return {"model": MODEL, "revision": REVISION, "preprocessing": PREPROCESSING,
                "dimension": request.dimension, "vectors": vectors}

    return app


app = create_app()
