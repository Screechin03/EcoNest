"""
Listing claims: a closed vocabulary of promises a listing can make.

A closed set (rather than free text) keeps claim ids stable across reviews, so
"guest 7 confirmed fast_wifi" and "guest 12 contradicted fast_wifi" add up to
evidence about the same promise. Extraction from the listing is lexical and
auditable; verification against guest text is the LLM's job.
"""
from __future__ import annotations

import re

# claim id -> (aspect, label shown to guests, listing phrases, review phrases)
CLAIMS: dict[str, tuple[str, str, list[str], list[str]]] = {
    "fast_wifi": ("utilities", "Reliable wifi", ["wifi", "wi-fi", "internet", "broadband", "fibre", "fiber", "work from home", "wfh", "workspace"], ["wifi", "wi-fi", "internet", "network", "signal", "connection", "zoom", "calls"]),
    "power_backup": ("utilities", "Power backup", ["power backup", "inverter", "generator", "24/7 power", "24x7 power", "uninterrupted power"], ["power", "electricity", "power cut", "outage", "inverter", "generator"]),
    "hot_water": ("utilities", "Hot water", ["hot water", "geyser", "water heater"], ["hot water", "geyser", "shower", "water pressure"]),
    "air_conditioning": ("utilities", "Air conditioning", ["ac", "a/c", "air conditioning", "air-conditioned", "air conditioned", "aircon"], ["ac", "a/c", "air conditioning", "aircon", "cooling"]),
    "kitchen": ("utilities", "Equipped kitchen", ["kitchen", "kitchenette", "cook"], ["kitchen", "cook", "cooking", "utensils", "stove"]),
    "parking": ("utilities", "Parking", ["parking", "car park", "garage"], ["parking", "park the car", "garage"]),
    "washer": ("utilities", "Washing machine", ["washing machine", "washer", "laundry"], ["washing machine", "washer", "laundry"]),
    "pool": ("utilities", "Pool", ["pool", "swimming"], ["pool", "swim"]),
    "quiet": ("location", "Quiet area", ["quiet", "peaceful", "serene", "tranquil", "calm"], ["quiet", "peaceful", "noise", "noisy", "loud", "traffic", "honking", "serene", "calm"]),
    "central": ("location", "Central location", ["central", "heart of", "walking distance", "walkable", "steps from", "minutes from", "min from", "close to"], ["central", "walking distance", "walkable", "close to", "far from", "location", "everything nearby", "remote"]),
    "transit": ("location", "Near transit", ["metro", "railway station", "train station", "bus stop", "airport"], ["metro", "station", "airport", "bus", "commute", "cab", "auto"]),
    "views": ("location", "Views", ["view", "views", "sea-facing", "sea facing", "beachfront", "lake view", "mountain view", "hill view"], ["view", "views", "sunset", "sunrise", "balcony", "sea"]),
    "nightlife": ("location", "Near nightlife", ["nightlife", "pubs", "pub district", "bars", "cafes"], ["pub", "pubs", "bars", "nightlife", "cafes", "restaurants"]),
    "beach": ("location", "Near the beach", ["beach"], ["beach", "sea", "shore"]),
    "clean": ("cleanliness", "Spotless", ["spotless", "clean", "sanitized", "sanitised", "hygienic"], ["clean", "dirty", "dust", "dusty", "stains", "spotless", "hygiene", "smell"]),
    "spacious": ("comfort", "Spacious", ["spacious", "large", "roomy", "huge"], ["spacious", "cramped", "small", "tiny", "space", "roomy"]),
    "outdoor_space": ("comfort", "Outdoor space", ["balcony", "balconies", "terrace", "rooftop", "roof terrace", "garden", "patio", "verandah", "veranda", "courtyard", "sit-out", "sit out", "lawn"], ["balcony", "terrace", "rooftop", "garden", "patio", "verandah", "veranda", "courtyard", "sit-out", "lawn", "outdoor", "outside"]),
    "comfy_beds": ("comfort", "Comfortable beds", ["comfortable bed", "king bed", "queen bed", "memory foam", "plush"], ["bed", "beds", "mattress", "pillow", "slept"]),
    "family": ("comfort", "Family friendly", ["family", "kids", "children", "family-friendly"], ["family", "kids", "children", "toddler"]),
    "responsive_host": ("host", "Responsive host", ["responsive", "24/7 support", "self check-in", "self check in", "caretaker", "always available"], ["host", "responded", "responsive", "replied", "check-in", "check in", "caretaker", "helpful"]),
}

_cache: dict[str, re.Pattern] = {}


def _pattern(phrases: list[str]) -> re.Pattern:
    key = "|".join(phrases)
    if key not in _cache:
        _cache[key] = re.compile(r"(?<![a-z])(" + "|".join(re.escape(x) for x in sorted(phrases, key=len, reverse=True)) + r")(?![a-z])", re.I)
    return _cache[key]


def listing_claims(listing: dict) -> dict[str, str]:
    """claim id -> aspect, for the promises this listing's title, tags and description make."""
    text = " ".join([listing.get("title") or "", " ".join(listing.get("tags") or []), listing.get("description") or ""])
    return {cid: aspect for cid, (aspect, _label, phrases, _r) in CLAIMS.items() if _pattern(phrases).search(text)}


def review_mentions(claim_id: str, text: str) -> list[str]:
    """Sentences of `text` that talk about this claim."""
    pat = _pattern(CLAIMS[claim_id][3])
    return [s for s in re.split(r"(?<=[.!?])\s+|\n+", text) if pat.search(s)]


def label(claim_id: str) -> str:
    return CLAIMS[claim_id][1]


def to_js() -> str:
    """The listing side of the vocabulary as an ES module, for the host form's live preview."""
    import json
    data = {cid: {"aspect": a, "label": lab, "phrases": sorted(p, key=len, reverse=True)} for cid, (a, lab, p, _r) in CLAIMS.items()}
    return (
        "// Generated from scorer/boulevard_scorer/claims.py; do not edit.\n"
        "// Regenerate: cd scorer && .venv/bin/python -m boulevard_scorer claims-js > ../frontend/src/utils/claims.js\n"
        f"export const CLAIMS = {json.dumps(data, indent=2, ensure_ascii=False)};\n\n"
        "const esc = (s) => s.replace(/[.*+?^${}()|[\\]\\\\/]/g, '\\\\$&');\n"
        "const patterns = Object.fromEntries(Object.entries(CLAIMS).map(([id, c]) => [id, new RegExp(`(?<![a-z])(${c.phrases.map(esc).join('|')})(?![a-z])`, 'i')]));\n\n"
        "/** Claim ids this listing text makes, matched exactly as the scorer matches them. */\n"
        "export const listingClaims = ({ title = '', tags = [], description = '' }) => {\n"
        "    const text = [title, tags.join(' '), description].join(' ');\n"
        "    return Object.keys(CLAIMS).filter((id) => patterns[id].test(text));\n"
        "};\n"
    )
