"""Pick a review-understanding backend from SCORER_EXTRACTOR: mlx | ollama | heuristic | auto."""
from __future__ import annotations

import logging

from .base import PROMPT_VERSION, Extractor, Signal  # noqa: F401
from .heuristic import HeuristicExtractor

log = logging.getLogger("scorer.extract")


def get_extractor(kind: str, mlx_model: str, ollama_model: str, ollama_host: str) -> Extractor:
    kind = (kind or "auto").lower()
    if kind == "heuristic":
        return HeuristicExtractor()
    errors = []
    if kind in ("mlx", "auto"):
        try:
            from .llm import MLXExtractor
            return MLXExtractor(mlx_model)
        except Exception as e:  # noqa: BLE001
            errors.append(f"mlx: {e}")
            if kind == "mlx":
                raise
    if kind in ("ollama", "auto"):
        try:
            from .llm import OllamaExtractor
            return OllamaExtractor(ollama_model, ollama_host)
        except Exception as e:  # noqa: BLE001
            errors.append(f"ollama: {e}")
            if kind == "ollama":
                raise
    log.warning("no local model available (%s); using the rule-based extractor", "; ".join(errors))
    return HeuristicExtractor()
