from datetime import datetime, timedelta, timezone

import mongomock
import pytest
from bson import ObjectId

from boulevard_scorer.extract.base import Signal
from boulevard_scorer.extract.heuristic import HeuristicExtractor
from boulevard_scorer.pipeline import extract_pending, run_once

NOW = datetime.now(timezone.utc)


def _bulk_write(self, ops, **_kw):
    """mongomock lags pymongo's bulk API; every op the pipeline sends is an UpdateOne upsert."""
    for op in ops:
        self.update_one(op._filter, op._doc, upsert=op._upsert)


mongomock.Collection.bulk_write = _bulk_write


@pytest.fixture
def db():
    d = mongomock.MongoClient(tz_aware=True).econest
    good, bad, new = ObjectId(), ObjectId(), ObjectId()
    d.listings.insert_many([
        {"_id": good, "title": "Quiet flat near metro", "description": "Fast wifi, spotless.", "tags": ["wifi"], "price": 3000, "beds": 1, "city": "Pune"},
        {"_id": bad, "title": "Quiet villa with fast wifi", "description": "Spotless and central.", "tags": [], "price": 9000, "beds": 1, "city": "Pune"},
        {"_id": new, "title": "New studio", "description": "", "tags": [], "price": 4000, "beds": 1, "city": "Pune"},
    ])
    users = [ObjectId() for _ in range(8)]
    reviews, bookings = [], []
    for i, u in enumerate(users[:4]):
        b = ObjectId(); bookings.append({"_id": b, "listing": good, "user": u, "status": "confirmed", "endDate": NOW - timedelta(days=30 + i)})
        reviews.append({"_id": ObjectId(), "listingId": good, "userId": u, "bookingId": b, "rating": 5, "createdAt": NOW - timedelta(days=20 + i),
                        "comment": "Really quiet street and the wifi was fast. Spotless and comfortable. Host was helpful."})
    for i, u in enumerate(users[4:]):
        b = ObjectId(); bookings.append({"_id": b, "listing": bad, "user": u, "status": "confirmed", "endDate": NOW - timedelta(days=30 + i)})
        reviews.append({"_id": ObjectId(), "listingId": bad, "userId": u, "bookingId": b, "rating": 5, "createdAt": NOW - timedelta(days=20 + i),
                        "comment": "Very noisy at night and the wifi was not working. Dusty bathroom. Overpriced."})
    d.reviews.insert_many(reviews)
    d.bookings.insert_many(bookings)
    d.feedbacks.insert_one({"_id": ObjectId(), "booking": bookings[-1]["_id"], "listing": bad, "user": users[-1],
                            "ratings": {"cleanliness": 1, "accuracy": 2}, "wouldReturn": False, "issues": ["noise"], "note": "",
                            "createdAt": NOW - timedelta(days=10)})
    d._ids = {"good": good, "bad": bad, "new": new}
    return d


def test_end_to_end_ranks_kept_promises_above_inflated_stars(db):
    run_once(db, HeuristicExtractor())
    s = {str(x["listing"]): x for x in db.propertyscores.find()}
    good, bad, new = (s[str(db._ids[k])] for k in ("good", "bad", "new"))
    # identical 5-star ratings, opposite text: LAED separates them
    assert good["score"] > new["score"] > bad["score"]
    assert good["rank"] == 1
    assert good["evidence"]["review"] == 4
    assert bad["evidence"]["politeFiveStars"] >= 3
    kept = {c["id"]: c for c in bad["claims"]}
    assert kept["fast_wifi"]["contradicted"] > 0
    assert any("wifi" in l.lower() for l in bad["levers"])
    assert all(h["text"] for h in good["highlights"])


def test_extraction_is_cached_and_never_downgraded(db):
    first = extract_pending(db, HeuristicExtractor())
    again = extract_pending(db, HeuristicExtractor())
    assert first["extracted"] == 8 and again["extracted"] == 0

    class FakeLLM:
        name, quality = "fake:qwen", 10

        def extract(self, text, stars, claims):
            return Signal(overall=0.9, aspects={"comfort": 0.9})

        def summarize(self, *a):
            return "Guests like it."

    assert extract_pending(db, FakeLLM())["extracted"] == 8
    assert extract_pending(db, HeuristicExtractor())["extracted"] == 0   # rules never overwrite the model
    assert db.reviewsignals.count_documents({"extractor": "fake:qwen"}) == 8


def test_private_feedback_notes_are_never_quoted(db):
    db.feedbacks.update_one({}, {"$set": {"note": "SECRET NOTE the host was rude and unsafe"}})
    run_once(db, HeuristicExtractor())
    for s in db.propertyscores.find():
        assert "SECRET" not in str(s.get("highlights")) and "SECRET" not in str(s.get("blurb"))


def test_connect_uses_the_uri_database_or_mongoose_default(monkeypatch):
    from boulevard_scorer.pipeline import connect
    monkeypatch.delenv("MONGODB_DB", raising=False)
    assert connect("mongodb://127.0.0.1:1/econest").name == "econest"
    assert connect("mongodb://127.0.0.1:1/?retryWrites=true").name == "test"
    monkeypatch.setenv("MONGODB_DB", "boulevard")
    assert connect("mongodb://127.0.0.1:1/").name == "boulevard"


def test_private_overall_rating_is_the_feedback_overall(db):
    from boulevard_scorer.pipeline import build_inputs
    db.feedbacks.update_one({}, {"$set": {"ratings": {"overall": 1, "cleanliness": 4, "location": 5}}})
    _, _, evidence, _ = build_inputs(db, NOW)
    fb = [e for e in evidence[str(db._ids["bad"])] if e.source == "feedback"][0]
    assert fb.overall == -1.0
    assert "overall" not in fb.aspects
