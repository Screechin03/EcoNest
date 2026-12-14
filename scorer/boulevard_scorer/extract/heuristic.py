"""
Rule-based review understanding: a sentiment lexicon with negation handling,
keyword aspect routing and claim checks. It is the fallback when no local model
is available (CI, Render), and the baseline the LLM is measured against.
"""
from __future__ import annotations

import re
from typing import Optional

from ..claims import review_mentions
from .base import Signal

POS = {
    "amazing": 1.0, "awesome": 1.0, "excellent": 1.0, "fantastic": 1.0, "perfect": 1.0, "loved": 0.9, "love": 0.8,
    "wonderful": 0.9, "beautiful": 0.8, "great": 0.8, "spotless": 0.9, "superb": 0.9, "outstanding": 1.0,
    "good": 0.5, "nice": 0.5, "clean": 0.6, "comfortable": 0.6, "comfy": 0.6, "cozy": 0.6, "cosy": 0.6, "spacious": 0.6,
    "quiet": 0.6, "peaceful": 0.7, "helpful": 0.6, "responsive": 0.6, "friendly": 0.6, "fast": 0.5, "reliable": 0.6,
    "convenient": 0.6, "recommend": 0.7, "recommended": 0.7, "worth": 0.6, "stunning": 0.9, "relaxing": 0.6,
    "smooth": 0.5, "easy": 0.4, "well": 0.3, "enjoyed": 0.7, "safe": 0.5, "value": 0.4, "affordable": 0.5,
}
NEG = {
    "dirty": -0.9, "filthy": -1.0, "dusty": -0.7, "dust": -0.5, "smelly": -0.8, "smell": -0.5, "stains": -0.7, "stained": -0.7,
    "noisy": -0.7, "loud": -0.6, "noise": -0.4, "honking": -0.5, "broken": -0.7, "slow": -0.5, "dropping": -0.6,
    "unreliable": -0.7, "cramped": -0.6, "tiny": -0.4, "uncomfortable": -0.7, "rude": -0.9, "unresponsive": -0.8,
    "late": -0.4, "overpriced": -0.8, "expensive": -0.4, "disappointing": -0.8, "disappointed": -0.8, "terrible": -1.0,
    "awful": -1.0, "horrible": -1.0, "bad": -0.6, "poor": -0.6, "worst": -1.0, "cockroach": -0.9, "cockroaches": -0.9,
    "bugs": -0.8, "mosquitoes": -0.6, "unsafe": -0.9, "leaking": -0.7, "leak": -0.6, "outage": -0.6, "cut": -0.3,
    "misleading": -0.9, "mismatch": -0.6, "far": -0.3, "hard": -0.3, "issue": -0.4, "issues": -0.4, "problem": -0.5,
    "problems": -0.5, "lacking": -0.5, "missing": -0.5, "cold": -0.3, "no": -0.2,
}
NEGATORS = {"not", "no", "never", "wasn't", "isn't", "didn't", "don't", "hardly", "barely", "without", "n't", "nothing"}
INTENSIFIERS = {"very": 1.3, "really": 1.25, "super": 1.3, "extremely": 1.4, "so": 1.2, "quite": 1.1, "bit": 0.6, "slightly": 0.6}

ASPECT_WORDS = {
    "utilities": ["wifi", "wi-fi", "internet", "power", "electricity", "inverter", "geyser", "hot water", "water", "ac", "aircon", "air conditioning", "appliances", "fridge", "kitchen", "washing machine", "tv"],
    "location": ["location", "area", "neighbourhood", "neighborhood", "metro", "station", "beach", "market", "walk", "walking", "nearby", "central", "view", "traffic", "street", "pubs", "cafes", "restaurants"],
    "cleanliness": ["clean", "dirty", "dust", "dusty", "spotless", "hygiene", "hygienic", "stains", "smell", "smelly", "bathroom", "sheets", "towels", "cockroach", "bugs"],
    "comfort": ["bed", "beds", "mattress", "pillow", "comfortable", "comfy", "spacious", "cramped", "space", "cozy", "cosy", "sleep", "slept", "furniture", "sofa"],
    "host": ["host", "owner", "caretaker", "check-in", "check in", "checkin", "responded", "responsive", "communication", "replied", "welcome", "helpful", "staff"],
    "value": ["value", "price", "worth", "money", "overpriced", "expensive", "affordable", "cheap", "deal"],
}
ISSUE_WORDS = {
    "noise": ["noise", "noisy", "loud", "honking", "traffic"], "cleanliness": ["dirty", "dust", "dusty", "stains", "smell", "filthy"],
    "wifi": ["wifi", "wi-fi", "internet"], "water": ["water", "leak", "leaking", "geyser"], "power": ["power", "electricity", "outage"],
    "ac": ["ac", "aircon", "air conditioning"], "safety": ["unsafe", "safety", "lock", "theft"], "access": ["locked out", "couldn't get in", "key", "check-in", "check in"],
    "pests": ["cockroach", "cockroaches", "bugs", "mosquitoes", "rats", "pests"], "not_as_described": ["misleading", "not as described", "different from the photos", "mismatch"],
    "host": ["rude", "unresponsive", "host"],
}

_word = re.compile(r"[a-z]+(?:'[a-z]+)?|n't")


def _has(phrases: list[str], text: str) -> bool:
    return any(re.search(r"(?<![a-z])" + re.escape(p) + r"(?![a-z])", text) for p in phrases)


def sentence_sentiment(sentence: str) -> float:
    toks = _word.findall(sentence.lower())
    total, hits = 0.0, 0
    for i, t in enumerate(toks):
        v = POS.get(t, NEG.get(t))
        if v is None:
            continue
        window = toks[max(0, i - 3):i]
        if any(w in NEGATORS or w.endswith("n't") for w in window):
            v = -0.7 * v
        for w in window:
            v *= INTENSIFIERS.get(w, 1.0)
        total += v
        hits += 1
    if not hits:
        return 0.0
    return max(-1.0, min(1.0, total / max(1.0, hits ** 0.7)))


def split_sentences(text: str) -> list[str]:
    parts = re.split(r"(?<=[.!?])\s+|\n+|\s+but\s+|;\s*", text.strip())
    return [p.strip() for p in parts if p and p.strip()]


class HeuristicExtractor:
    name = "heuristic:lexicon-v1"
    quality = 1

    def extract(self, text: str, stars: Optional[float], claim_ids: list[str]) -> Signal:
        sents = split_sentences(text)
        scored = [(s, sentence_sentiment(s)) for s in sents]
        overall = sum(v for _, v in scored) / len(scored) if scored else 0.0

        aspects: dict[str, list[float]] = {}
        issues: list[str] = []
        for s, v in scored:
            low = s.lower()
            for a, words in ASPECT_WORDS.items():
                if _has(words, low):
                    aspects.setdefault(a, []).append(v)
            if v < -0.15:
                issues += [i for i, words in ISSUE_WORDS.items() if _has(words, low)]

        claims = {}
        for cid in claim_ids:
            mentions = review_mentions(cid, text)
            if mentions:
                v = sum(sentence_sentiment(m) for m in mentions) / len(mentions)
                if v >= 0.2:
                    claims[cid] = "confirmed"
                elif v <= -0.2:
                    claims[cid] = "contradicted"

        polar = sorted((x for x in scored if abs(x[1]) >= 0.4 and 3 <= len(x[0].split()) <= 14), key=lambda x: -abs(x[1]))
        return Signal(
            overall=round(max(-1.0, min(1.0, overall)), 3),
            aspects={a: round(sum(v) / len(v), 3) for a, v in aspects.items() if any(abs(x) > 0.05 for x in v)},
            claims=claims,
            issues=issues,
            highlights=[s.rstrip(".!") for s, _ in polar[:2]],
        )

    def summarize(self, title: str, highlights: list[str], concerns: list[str], pillars: dict) -> Optional[str]:
        names = {"stay": "the home itself", "utilities": "the amenities", "location": "the location", "value": "value for money", "reliability": "reliability"}
        ranked = sorted(pillars.items(), key=lambda kv: -kv[1]["score"])
        good = [names[k] for k, v in ranked[:2] if v["score"] >= 60]
        if not good:
            return None
        s = f"Guests rate {' and '.join(good)} highest"
        if concerns:
            s += f"; {concerns[0].replace('_', ' ')} comes up more than once"
        return s + "."
