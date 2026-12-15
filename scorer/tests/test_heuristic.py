from boulevard_scorer.claims import listing_claims
from boulevard_scorer.extract.heuristic import HeuristicExtractor, sentence_sentiment


def test_negation_flips_sentiment():
    assert sentence_sentiment("The bed was comfortable") > 0
    assert sentence_sentiment("The bed was not comfortable") < 0


def test_claims_are_extracted_from_listing_text():
    c = listing_claims({"title": "Quiet loft near the metro", "tags": ["wifi"], "description": "Spotless rooms with AC."})
    assert {"quiet", "transit", "fast_wifi", "clean", "air_conditioning"} <= set(c)
    assert "pool" not in c


def test_outdoor_space_is_a_promise_guests_can_check():
    assert "outdoor_space" in listing_claims({"title": "Flat", "tags": ["Balcony"], "description": ""})
    assert "outdoor_space" in listing_claims({"title": "Rooftop terrace studio", "tags": [], "description": ""})
    assert "outdoor_space" not in listing_claims({"title": "Bright studio", "tags": ["WiFi"], "description": "Bright flat"})
    sig = HeuristicExtractor().extract("The balcony was tiny and dirty, unusable.", 2, ["outdoor_space"])
    assert sig.claims == {"outdoor_space": "contradicted"}


def test_review_confirms_and_contradicts_claims():
    sig = HeuristicExtractor().extract(
        "Loved the location, walking distance to everything. But the wifi kept dropping and was really slow. Host was very helpful.",
        4, ["fast_wifi", "central"])
    assert sig.claims == {"fast_wifi": "contradicted", "central": "confirmed"}
    assert sig.aspects["utilities"] < 0 < sig.aspects["host"]
    assert "wifi" in sig.issues


def test_model_claims_without_a_real_quote_are_dropped():
    from boulevard_scorer.extract.base import ground
    text = "Loved the garden. Parking was easy and the host was kind."
    sig, dropped = ground({
        "overall": 0.8, "aspects": {}, "issues": [],
        "claims": {"parking": {"verdict": "confirmed", "quote": "Parking was easy"},
                   "views": {"verdict": "confirmed", "quote": "stunning views"},        # not in the text
                   "pool": "confirmed",                                                   # no quote at all
                   "kitchen": {"verdict": "confirmed", "quote": "the host was kind"}},    # real, but not about the kitchen
        "highlights": ["Loved the garden", "best stay of my life"],
    }, text, ["parking", "views", "pool", "kitchen"])
    assert sig.claims == {"parking": "confirmed"}
    assert sig.highlights == ["Loved the garden"]
    assert dropped == {"claims": 3, "highlights": 1}
