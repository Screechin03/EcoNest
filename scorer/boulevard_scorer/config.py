from __future__ import annotations

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Settings:
    mongodb_uri: str = os.getenv("MONGODB_URI", "mongodb://127.0.0.1:27017/econest")
    extractor: str = os.getenv("SCORER_EXTRACTOR", "auto")                       # auto | mlx | ollama | heuristic
    mlx_model: str = os.getenv("SCORER_MLX_MODEL", "mlx-community/Qwen3-8B-4bit")
    ollama_model: str = os.getenv("SCORER_OLLAMA_MODEL", "qwen3:4b")
    ollama_host: str = os.getenv("OLLAMA_HOST", "http://127.0.0.1:11434")
    batch: int = int(os.getenv("SCORER_BATCH", "200"))                           # texts per run, bounds CI time
    port: int = int(os.getenv("PORT", "8030"))
    poll_seconds: int = int(os.getenv("SCORER_POLL_SECONDS", "60"))


settings = Settings()
