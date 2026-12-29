"""
Singleton wrapper for the embedding model that turns text into vectors.
Loaded once and reused, instead of reloading on every request.

Model: all-MiniLM-L6-v2 (384-dim vectors), run through fastembed (ONNX Runtime).
It gives the same vectors as the sentence-transformers version of this model
but needs about 150 MB of memory instead of ~1 GB of PyTorch, so the server
fits on small hosting plans. The model files (~90 MB) download on first use.
"""
from __future__ import annotations

from fastembed import TextEmbedding

MODEL_NAME = "sentence-transformers/all-MiniLM-L6-v2"

# Passages embedded at once. fastembed's default (256) pushed a 60-passage PDF to
# ~500 MB peak; 8 keeps a 200-passage PDF near 340 MB at the same speed, which
# fits a 512 MB hosting plan with room to spare (measured Dec 2026).
BATCH_SIZE = 8

_model: TextEmbedding | None = None


def get_model() -> TextEmbedding:
    global _model
    if _model is None:
        _model = TextEmbedding(MODEL_NAME)
    return _model


def embed_texts(texts: list[str]) -> list[list[float]]:
    if not texts:
        return []
    return [vector.tolist() for vector in get_model().embed(texts, batch_size=BATCH_SIZE)]
