"""The host form previews claims with a generated copy of the vocabulary; it must not drift."""
from pathlib import Path

from boulevard_scorer.claims import to_js

GENERATED = Path(__file__).resolve().parents[2] / "frontend" / "src" / "utils" / "claims.js"


def test_frontend_claims_in_sync():
    assert GENERATED.exists(), "run: python -m boulevard_scorer claims-js > ../frontend/src/utils/claims.js"
    assert GENERATED.read_text() == to_js(), "frontend/src/utils/claims.js is stale; regenerate it"
