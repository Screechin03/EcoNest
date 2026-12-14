"""Local LLM backends (Qwen) for review understanding: MLX on Apple silicon, Ollama anywhere."""
from __future__ import annotations

import logging
import time
from typing import Optional

import httpx
from pydantic import ValidationError

from .base import JSON_SCHEMA, SUMMARY_SYSTEM, SYSTEM, Signal, ground, parse_json, summary_prompt, user_prompt
from .heuristic import HeuristicExtractor

log = logging.getLogger("scorer.llm")


class _LLMExtractor:
    """Template: subclasses provide _chat(messages, json_mode, max_tokens) -> str."""
    quality = 10
    name = "llm"

    def __init__(self) -> None:
        self.fallback = HeuristicExtractor()
        self.stats = {"calls": 0, "failures": 0, "seconds": 0.0, "ungrounded_claims": 0, "ungrounded_highlights": 0}

    def _chat(self, messages: list[dict], json_mode: bool, max_tokens: int) -> str:  # pragma: no cover
        raise NotImplementedError

    def _timed(self, *a, **k) -> str:
        t0 = time.perf_counter()
        try:
            return self._chat(*a, **k)
        finally:
            self.stats["calls"] += 1
            self.stats["seconds"] += time.perf_counter() - t0

    def extract(self, text: str, stars: Optional[float], claim_ids: list[str]) -> Signal:
        messages = [{"role": "system", "content": SYSTEM}, {"role": "user", "content": user_prompt(text, stars, claim_ids)}]
        for attempt in range(2):
            try:
                raw = self._timed(messages, json_mode=True, max_tokens=500)
                sig, dropped = ground(parse_json(raw), text, claim_ids)
                self.stats["ungrounded_claims"] += dropped["claims"]
                self.stats["ungrounded_highlights"] += dropped["highlights"]
                return sig
            except (ValueError, ValidationError) as e:
                log.warning("unparseable model output (attempt %d): %s", attempt + 1, e)
        self.stats["failures"] += 1
        raise RuntimeError("model output failed validation twice")

    def summarize(self, title: str, highlights: list[str], concerns: list[str], pillars: dict) -> Optional[str]:
        try:
            out = self._timed(
                [{"role": "system", "content": SUMMARY_SYSTEM}, {"role": "user", "content": summary_prompt(title, highlights, concerns, pillars)}],
                json_mode=False, max_tokens=90,
            )
        except Exception as e:  # noqa: BLE001
            log.warning("summary failed: %s", e)
            return self.fallback.summarize(title, highlights, concerns, pillars)
        import re
        out = re.sub(r"<think>.*?</think>", "", out, flags=re.S).strip().strip('"').split("\n")[0]
        return out[:240] or None


class MLXExtractor(_LLMExtractor):
    """Qwen on Apple silicon via MLX. Loads once, then about 1-3 s per review on an M-series GPU."""

    def __init__(self, repo: str) -> None:
        super().__init__()
        from mlx_lm import load  # imported lazily: only installed with the `mlx` extra
        from mlx_lm.sample_utils import make_sampler

        t0 = time.perf_counter()
        self.model, self.tok = load(repo)
        self.sampler = make_sampler(temp=0.1)
        self.name = f"mlx:{repo}"
        log.info("loaded %s in %.1fs", repo, time.perf_counter() - t0)

    def _chat(self, messages: list[dict], json_mode: bool, max_tokens: int) -> str:
        from mlx_lm import generate

        try:
            prompt = self.tok.apply_chat_template(messages, add_generation_prompt=True, tokenize=False, enable_thinking=False)
        except TypeError:
            prompt = self.tok.apply_chat_template(messages, add_generation_prompt=True, tokenize=False)
        return generate(self.model, self.tok, prompt=prompt, max_tokens=max_tokens, sampler=self.sampler, verbose=False)


class OllamaExtractor(_LLMExtractor):
    """Qwen through an Ollama server, with JSON-schema constrained decoding."""

    def __init__(self, model: str, host: str = "http://127.0.0.1:11434") -> None:
        super().__init__()
        self.model = model
        self.http = httpx.Client(base_url=host, timeout=300)
        self.http.get("/api/tags").raise_for_status()  # fail fast if the server is not up
        self.name = f"ollama:{model}"

    def _chat(self, messages: list[dict], json_mode: bool, max_tokens: int) -> str:
        body = {"model": self.model, "messages": messages, "stream": False, "think": False,
                "options": {"temperature": 0.1, "num_predict": max_tokens}}
        if json_mode:
            body["format"] = JSON_SCHEMA
        r = self.http.post("/api/chat", json=body)
        r.raise_for_status()
        return r.json()["message"]["content"]
