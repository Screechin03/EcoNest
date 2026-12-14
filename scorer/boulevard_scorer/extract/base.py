"""Shared contract for review-understanding backends (LLM or rule-based)."""
from __future__ import annotations

import json
import re
from typing import Literal, Optional, Protocol

from pydantic import BaseModel, Field, field_validator

from ..claims import CLAIMS, label, review_mentions
from ..laed import ASPECTS

PROMPT_VERSION = "4"
SUMMARY_VERSION = "2"
ISSUES = ["noise", "cleanliness", "wifi", "water", "power", "ac", "safety", "access", "pests", "not_as_described", "host", "other"]


class Signal(BaseModel):
    """What one guest text says, in a form the scoring model can use."""
    overall: float = Field(ge=-1, le=1)
    aspects: dict[str, float] = Field(default_factory=dict)          # only aspects the guest actually talks about
    claims: dict[str, Literal["confirmed", "contradicted"]] = Field(default_factory=dict)
    issues: list[str] = Field(default_factory=list)
    highlights: list[str] = Field(default_factory=list)              # short verbatim fragments

    @field_validator("aspects")
    @classmethod
    def _aspects(cls, v: dict) -> dict:
        return {k: max(-1.0, min(1.0, float(x))) for k, x in v.items() if k in ASPECTS and x is not None}

    @field_validator("issues")
    @classmethod
    def _issues(cls, v: list) -> list:
        return [i for i in dict.fromkeys(v) if i in ISSUES]

    @field_validator("highlights")
    @classmethod
    def _highlights(cls, v: list) -> list:
        return [h.strip().strip('"“”')[:90] for h in v if isinstance(h, str) and h.strip()][:2]


class Extractor(Protocol):
    name: str          # stable id stored with every signal, e.g. "mlx:mlx-community/Qwen3-8B-4bit"
    quality: int       # higher wins: an LLM signal is never overwritten by a rule-based one

    def extract(self, text: str, stars: Optional[float], claim_ids: list[str]) -> Signal: ...

    def summarize(self, title: str, highlights: list[str], concerns: list[str], pillars: dict) -> Optional[str]: ...


SYSTEM = """You read guest reviews of homes for a booking site and turn each one into structured data.
Be literal. Only report what the guest actually says; never infer from the star rating.
Return JSON only, no prose."""


def user_prompt(text: str, stars: Optional[float], claim_ids: list[str]) -> str:
    claims = "\n".join(f'- "{c}": {label(c)}' for c in claim_ids) or "(none)"
    return f"""Review{f' ({stars:g} of 5 stars)' if stars else ''}:
<<<
{text.strip()[:1500]}
>>>

The listing promises:
{claims}

Return a JSON object with:
- "overall": the guest's overall feeling from the TEXT, from -1 (very negative) to 1 (very positive).
- "aspects": only for aspects the guest mentions, a score from -1 to 1. Allowed keys:
  utilities (wifi, power, water, AC, appliances), location (area, noise outside, access to places),
  cleanliness, comfort (beds, space, noise inside), host (communication, check-in), value (worth the price).
- "claims": only for listing promises the guest explicitly talks about: {{"verdict": "confirmed" or "contradicted", "quote": the exact words from the review}}. If the review does not mention a promise, leave it out. Do not infer one promise from praise of something else.
- "issues": any of {ISSUES} the guest reports as a problem.
- "highlights": up to 2 short fragments copied word for word from the review that best capture it (under 12 words each).

Example: {{"overall": 0.6, "aspects": {{"location": 0.9, "utilities": -0.5}}, "claims": {{"fast_wifi": {{"verdict": "contradicted", "quote": "wifi kept dropping"}}}}, "issues": ["wifi"], "highlights": ["walk to everything", "wifi kept dropping"]}}"""


SUMMARY_SYSTEM = "You write one-sentence, plain, specific summaries of what guests say about a home. No hype, no marketing words, no emoji."


def summary_prompt(title: str, highlights: list[str], concerns: list[str], pillars: dict) -> str:
    problems = (f"Problems reported by two or more guests: {', '.join(concerns)}. Mention the main one briefly."
                if concerns else "No problem was reported by more than one guest. Do not mention any weakness or downside.")
    return f"""Home: {title}
What guests wrote (verbatim fragments): {' | '.join(highlights[:6]) or 'nothing quotable'}
{problems}

Write one sentence (max 22 words) on what staying here is like, using only the fragments above. Do not name the home and do not start with "Staying at". Do not add anything they do not say."""


def parse_json(raw: str) -> dict:
    raw = re.sub(r"<think>.*?</think>", "", raw, flags=re.S).strip()
    m = re.search(r"\{.*\}", raw, re.S)
    if not m:
        raise ValueError("no JSON object in model output")
    return json.loads(m.group(0))


def _norm(t: str) -> str:
    return re.sub(r"[^a-z0-9]+", " ", t.lower()).strip()


def grounded(quote: str, text: str) -> bool:
    """True when the quote really appears in the text (punctuation and case ignored)."""
    q = _norm(quote or "")
    return len(q) >= 3 and q in _norm(text)


def clean_claims(sig: Signal, claim_ids: list[str]) -> Signal:
    sig.claims = {k: v for k, v in sig.claims.items() if k in claim_ids and k in CLAIMS}
    return sig


def ground(raw: dict, text: str, claim_ids: list[str]) -> tuple[Signal, dict]:
    """
    Turn model output into a Signal, keeping only what the review text backs up:
    a claim verdict needs a verbatim quote, and highlights must be verbatim.
    Returns the signal and a count of what was dropped (for monitoring).
    """
    dropped = {"claims": 0, "highlights": 0}
    claims = {}
    for cid, v in (raw.get("claims") or {}).items():
        verdict, quote = (v.get("verdict"), v.get("quote")) if isinstance(v, dict) else (v, None)
        if (cid in claim_ids and cid in CLAIMS and verdict in ("confirmed", "contradicted") and quote
                and grounded(quote, text) and review_mentions(cid, quote)):  # real words, and about this claim
            claims[cid] = verdict
        else:
            dropped["claims"] += 1
    highlights = [h for h in (raw.get("highlights") or []) if isinstance(h, str) and grounded(h, text)]
    dropped["highlights"] = len(raw.get("highlights") or []) - len(highlights)
    sig = Signal.model_validate({**raw, "claims": claims, "highlights": highlights})
    return sig, dropped


JSON_SCHEMA = {
    "type": "object",
    "properties": {
        "overall": {"type": "number", "minimum": -1, "maximum": 1},
        "aspects": {"type": "object", "properties": {a: {"type": "number", "minimum": -1, "maximum": 1} for a in ASPECTS}},
        "claims": {"type": "object", "additionalProperties": {"type": "object", "properties": {"verdict": {"type": "string", "enum": ["confirmed", "contradicted"]}, "quote": {"type": "string"}}, "required": ["verdict", "quote"]}},
        "issues": {"type": "array", "items": {"type": "string", "enum": ISSUES}},
        "highlights": {"type": "array", "items": {"type": "string"}, "maxItems": 2},
    },
    "required": ["overall", "aspects", "claims", "issues", "highlights"],
}
