import base64
import io
import math
import threading

import pytest
from fastapi.testclient import TestClient
from PIL import Image

from service import MODEL, PREPROCESSING, REVISION, ImageInput, TextInput, WeMMEngine, create_app


class StubEngine:
    def __init__(self):
        self.calls = []

    def encode(self, inputs, dimension):
        self.calls.append((inputs, dimension))
        return [[1.0] + [0.0] * (dimension - 1) for _ in inputs]


def png_base64():
    data = io.BytesIO()
    Image.new("RGB", (2, 2), "red").save(data, format="PNG")
    return base64.b64encode(data.getvalue()).decode()


@pytest.fixture
def client():
    engine = StubEngine()
    with TestClient(create_app(engine)) as client:
        yield client, engine


def test_identity_and_text_image_batch(client):
    http, engine = client
    identity = http.get("/health").json()
    assert identity["model"] == MODEL
    assert identity["revision"] == REVISION
    assert identity["preprocessing"] == PREPROCESSING
    response = http.post("/v1/embeddings", json={"inputs": [
        {"type": "text", "text": "红色方块"}, {"type": "image", "base64": png_base64()},
    ], "dimension": 64})
    assert response.status_code == 200
    result = response.json()
    assert result["revision"] == REVISION and result["dimension"] == 64
    assert len(result["vectors"]) == 2 and all(len(v) == 64 for v in result["vectors"])
    assert len(engine.calls) == 1


@pytest.mark.parametrize("payload", [
    {"inputs": [], "dimension": 64},
    {"inputs": [{"type": "text", "text": ""}], "dimension": 64},
    {"inputs": [{"type": "text", "text": "x"}], "dimension": 17},
    {"inputs": [{"type": "image", "base64": "https://example.com/a.png"}], "dimension": 64},
    {"inputs": [{"type": "image", "base64": base64.b64encode(b"not image").decode()}], "dimension": 64},
    {"inputs": [{"type": "text", "text": "x"}] * 9, "dimension": 64},
])
def test_invalid_input_is_rejected_before_inference(client, payload):
    http, engine = client
    assert http.post("/v1/embeddings", json=payload).status_code == 422
    assert not engine.calls


@pytest.mark.parametrize("result", [[], [[math.nan] * 64], [[0.0] * 64], [[1.0] * 63]])
def test_bad_engine_output_fails_closed(result):
    class Broken:
        def encode(self, inputs, dimension):
            return result

    with TestClient(create_app(Broken())) as client:
        response = client.post("/v1/embeddings", json={"inputs": [{"type": "text", "text": "x"}], "dimension": 64})
        assert response.status_code == 503
        assert response.json()["detail"] == "Embedding inference failed"


def test_inference_flow_uses_image_patch_size_and_normalizes_truncated_vectors():
    torch = pytest.importorskip("torch")
    seen = []

    class Inputs(dict):
        def to(self, device):
            assert device == "cpu"
            return self

    class Processor:
        def apply_chat_template(self, messages, **kwargs):
            seen.append(messages)
            return "prompt"

        def __call__(self, **kwargs):
            return Inputs({"input_ids": torch.tensor([[1]])})

    class Model:
        def embedding(self, **kwargs):
            return torch.arange(1, 2561, dtype=torch.float32).reshape(1, 2560)

    def vision(messages, **kwargs):
        assert kwargs["image_patch_size"] == 16
        return None, None, {}

    engine = WeMMEngine.__new__(WeMMEngine)
    engine.torch, engine.processor, engine.model = torch, Processor(), Model()
    engine.process_vision_info, engine.device, engine.lock = vision, "cpu", threading.Lock()
    vectors = engine.encode([TextInput(type="text", text="红色"), ImageInput(type="image", base64=png_base64())], 64)
    assert len(vectors) == 2 and all(len(v) == 64 for v in vectors)
    assert all(math.sqrt(sum(x * x for x in v)) == pytest.approx(1.0) for v in vectors)
    assert seen[0][0]["content"][0]["type"] == "text"
    assert seen[1][0]["content"][0]["type"] == "image"
