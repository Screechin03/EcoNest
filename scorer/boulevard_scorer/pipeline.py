"""
Batch pipeline: Mongo -> review understanding -> LAED -> Mongo.

    reviews, feedback ──extract (cached per text+model+prompt)──▶ reviewsignals
    listings, bookings, reviewsignals ──LAED──▶ propertyscores ◀── API reads

Idempotent and incremental: a text is sent to the model only when it is new,
edited, its listing's claims changed, or the stored signal came from a weaker
extractor. A rule-based run (CI, Render) never overwrites a Qwen signal.
"""
from __future__ import annotations

import hashlib
import logging
import os
import time
from collections import Counter, defaultdict
from datetime import datetime, timedelta, timezone

from bson import ObjectId
from pymongo import MongoClient, UpdateOne
from pymongo.database import Database

from . import laed
from .claims import label as claim_label, listing_claims
from .extract import PROMPT_VERSION, Extractor
from .extract.base import SUMMARY_VERSION
from .extract.heuristic import HeuristicExtractor

log = logging.getLogger("scorer.pipeline")

FEEDBACK_ASPECT_MAP = {"cleanliness": "cleanliness", "checkIn": "host", "communication": "host", "location": "location", "utilities": "utilities", "value": "value"}
PILLAR_LABELS = {"stay": "The home", "utilities": "Amenities", "location": "Location", "value": "Value", "reliability": "Reliability"}
ISSUE_LABELS = {"noise": "noise", "cleanliness": "cleanliness", "wifi": "wifi", "water": "water supply", "power": "power cuts", "ac": "air conditioning",
                "safety": "safety", "access": "getting in", "pests": "pests", "not_as_described": "not as described", "host": "the host", "other": "other problems"}


def connect(uri: str) -> Database:
    """The database named in the URI; without one, Mongoose's default ("test"), so the scorer reads what the API wrote."""
    client = MongoClient(uri, tz_aware=True, serverSelectionTimeoutMS=10_000)
    return client.get_default_database(default=os.environ.get("MONGODB_DB") or "test")


def ensure_indexes(db: Database) -> None:
    db.reviewsignals.create_index([("listing", 1)])
    db.propertyscores.create_index([("listing", 1)], unique=True)
    db.propertyscores.create_index([("city", 1), ("rankKey", -1)])
    db.propertyscores.create_index([("rankKey", -1)])


def _hash(*parts) -> str:
    return hashlib.sha1("\x1f".join(str(p) for p in parts).encode()).hexdigest()[:16]


def _utc(d: datetime | None) -> datetime:
    if d is None:
        return datetime.now(timezone.utc)
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


# --- 1. extraction ---------------------------------------------------------------------

def extract_pending(db: Database, extractor: Extractor, limit: int = 200) -> dict:
    claims_by_listing = {str(l["_id"]): sorted(listing_claims(l)) for l in db.listings.find({}, {"title": 1, "tags": 1, "description": 1})}
    existing = {s["_id"]: s for s in db.reviewsignals.find({}, {"hash": 1, "quality": 1})}

    jobs = []
    for r in db.reviews.find({}, {"listingId": 1, "comment": 1, "rating": 1, "createdAt": 1}).sort("createdAt", 1):
        lid = str(r["listingId"])
        jobs.append(("review", r["_id"], lid, r.get("comment") or "", r.get("rating"), r.get("createdAt")))
    for f in db.feedbacks.find({"note": {"$nin": [None, ""]}}, {"listing": 1, "note": 1, "createdAt": 1}).sort("createdAt", 1):
        jobs.append(("feedback", f["_id"], str(f["listing"]), f["note"], None, f.get("createdAt")))

    fallback = HeuristicExtractor()
    done = failed = skipped = 0
    ops = []
    for source, sid, lid, text, stars, at in jobs:
        if done >= limit:
            break
        claim_ids = claims_by_listing.get(lid, [])
        h = _hash(text, stars, ",".join(claim_ids), PROMPT_VERSION)
        key = f"{source}:{sid}"
        prev = existing.get(key)
        if prev and prev["hash"] == h and prev.get("quality", 0) >= extractor.quality:
            skipped += 1
            continue
        try:
            sig, used = extractor.extract(text, stars, claim_ids), extractor
        except Exception as e:  # noqa: BLE001
            log.warning("extract %s failed on %s, using rules: %s", key, extractor.name, e)
            sig, used = fallback.extract(text, stars, claim_ids), fallback
            failed += 1
            if prev and prev["hash"] == h:
                continue  # keep whatever we had
        ops.append(UpdateOne({"_id": key}, {"$set": {
            "source": source, "sourceId": sid, "listing": ObjectId(lid), "at": _utc(at),
            "hash": h, "extractor": used.name, "quality": used.quality, "promptVersion": PROMPT_VERSION,
            "public": source == "review", "signal": sig.model_dump(), "processedAt": datetime.now(timezone.utc),
        }}, upsert=True))
        done += 1
        if len(ops) >= 25:
            db.reviewsignals.bulk_write(ops)
            ops = []
    if ops:
        db.reviewsignals.bulk_write(ops)
    return {"extracted": done, "fallbacks": failed, "cached": skipped, "pending": max(0, len(jobs) - done - skipped)}


# --- 2. evidence assembly ---------------------------------------------------------------

def _percentiles(listings: list[dict]) -> dict[str, float]:
    """Price-per-bedroom percentile within the city (global when the city is too small)."""
    def ppb(l):
        return (l.get("price") or 0) / max(1, l.get("beds") or 1)

    by_city = defaultdict(list)
    for l in listings:
        by_city[(l.get("city") or "").strip().lower()].append(l)
    out = {}
    for city, group in by_city.items():
        pool = group if len(group) >= 3 else listings
        vals = sorted(ppb(x) for x in pool)
        for l in group:
            v = ppb(l)
            below = sum(1 for x in vals if x < v)
            equal = sum(1 for x in vals if x == v)
            out[str(l["_id"])] = (below + 0.5 * equal) / len(vals) if vals else 0.5
    return out


def build_inputs(db: Database, now: datetime):
    listings = list(db.listings.find({}, {"title": 1, "tags": 1, "description": 1, "price": 1, "beds": 1, "city": 1}))
    reviews = list(db.reviews.find({}, {"listingId": 1, "userId": 1, "bookingId": 1, "rating": 1, "createdAt": 1}))
    feedback = list(db.feedbacks.find({}))
    signals = {s["_id"]: s for s in db.reviewsignals.find({})}
    bookings = list(db.bookings.find(
        {"$or": [{"status": "confirmed"}, {"cancelledBy": "host", "hostCancelledAfterConfirm": True}]},
        {"listing": 1, "user": 1, "status": 1, "endDate": 1, "cancelledBy": 1},
    ))

    pct = _percentiles(listings)
    leniency = laed.reviewer_leniency((str(r["userId"]), str(r["listingId"]), r["rating"]) for r in reviews if r.get("rating"))

    facts: dict[str, laed.ListingFacts] = {}
    for l in listings:
        lid = str(l["_id"])
        facts[lid] = laed.ListingFacts(lid, (l.get("city") or "").strip().lower(), pct.get(lid, 0.5), listing_claims(l))

    reviewed = {str(r.get("bookingId")) for r in reviews} | {str(f.get("booking")) for f in feedback}
    stays_by_user = defaultdict(Counter)
    evidence: dict[str, list[laed.Evidence]] = defaultdict(list)
    for b in bookings:
        lid = str(b["listing"])
        if lid not in facts:
            continue
        if b.get("cancelledBy") == "host":
            facts[lid].host_cancellations += 1
            continue
        if _utc(b["endDate"]) > now:
            continue
        facts[lid].completed_stays += 1
        stays_by_user[lid][str(b["user"])] += 1
        if str(b["_id"]) not in reviewed:
            evidence[lid].append(laed.Evidence("silent", _utc(b["endDate"])))
    for lid, users in stays_by_user.items():
        facts[lid].repeat_guests = sum(n - 1 for n in users.values() if n > 1)

    for r in reviews:
        lid = str(r["listingId"])
        sig = (signals.get(f"review:{r['_id']}") or {}).get("signal") or {}
        evidence[lid].append(laed.Evidence(
            "review", _utc(r.get("createdAt")), aspects=sig.get("aspects", {}), overall=sig.get("overall"),
            stars=r.get("rating"), leniency=leniency.get(str(r["userId"]), 0.0), claims=sig.get("claims", {}), issues=sig.get("issues", []), user=str(r["userId"]),
        ))

    for f in feedback:
        lid = str(f["listing"])
        sig = (signals.get(f"feedback:{f['_id']}") or {}).get("signal") or {}
        ratings = {k: v for k, v in (f.get("ratings") or {}).items() if v}
        aspects = dict(sig.get("aspects", {}))
        grouped = defaultdict(list)
        for k, v in ratings.items():
            if k in FEEDBACK_ASPECT_MAP:
                grouped[FEEDBACK_ASPECT_MAP[k]].append((v - 3) / 2)
        aspects.update({a: sum(v) / len(v) for a, v in grouped.items()})   # structured answers beat free text
        issues = list(f.get("issues") or []) + list(sig.get("issues", []))
        if ratings.get("accuracy") and ratings["accuracy"] <= 2:
            issues.append("not_as_described")
        if ratings.get("overall"):   # the guest's own overall rating beats one read from their note
            overall = (ratings["overall"] - 3) / 2
        else:
            overall = sig.get("overall")
            if overall is None and ratings:
                overall = sum((v - 3) / 2 for v in ratings.values()) / len(ratings)
        evidence[lid].append(laed.Evidence(
            "feedback", _utc(f.get("updatedAt") or f.get("createdAt")), aspects=aspects, overall=overall,
            claims=sig.get("claims", {}), issues=list(dict.fromkeys(issues)), would_return=f.get("wouldReturn"),
        ))

    return listings, facts, evidence, signals


# --- 3. scoring ------------------------------------------------------------------------------

def _trend(evs: list[laed.Evidence], now: datetime) -> str | None:
    cut = now - timedelta(days=120)
    recent = [g for e in evs if e.source != "silent" and e.at >= cut and (g := laed.general_signal(e)) is not None]
    older = [g for e in evs if e.source != "silent" and e.at < cut and (g := laed.general_signal(e)) is not None]
    if len(recent) < 2 or len(older) < 2:
        return None
    d = sum(recent) / len(recent) - sum(older) / len(older)
    return "rising" if d > 0.15 else "slipping" if d < -0.15 else "steady"


def score_all(db: Database, extractor: Extractor, now: datetime | None = None) -> dict:
    now = now or datetime.now(timezone.utc)
    listings, facts, evidence, signals = build_inputs(db, now)
    priors = laed.city_priors(evidence, facts)
    previous = {str(p["listing"]): p for p in db.propertyscores.find({}, {"listing": 1, "evidenceHash": 1, "blurb": 1, "blurbQuality": 1})}

    public_by_listing = defaultdict(list)
    for s in signals.values():
        if s.get("public"):
            public_by_listing[str(s["listing"])].append(s)

    docs = []
    for l in listings:
        lid = str(l["_id"])
        f, evs = facts[lid], evidence.get(lid, [])
        sc = laed.score_listing(f, evs, priors, now)

        pubs = sorted(public_by_listing.get(lid, []), key=lambda s: s["at"], reverse=True)
        highlights = [{"text": h, "reviewId": str(s["sourceId"])} for s in pubs if (s["signal"].get("overall") or 0) > 0.25 for h in s["signal"].get("highlights", [])][:4]
        low_notes = [{"text": h, "reviewId": str(s["sourceId"])} for s in pubs if (s["signal"].get("overall") or 0) < -0.1 for h in s["signal"].get("highlights", [])][:2]
        recurring = [ISSUE_LABELS.get(k, k) for k, v in sc.diagnostics["issues"].items() if v["reports"] >= 2]  # two separate guests, not one

        claims = [{"id": cid, "label": claim_label(cid), **c} for cid, c in sc.claims.items()]
        claims.sort(key=lambda c: (-(c["confirmed"] + c["contradicted"]), c["id"]))
        levers = [f"Guests contradicted “{c['label']}” {round(c['contradicted'])} time{'s' if round(c['contradicted']) != 1 else ''}" for c in sorted(claims, key=lambda c: c["kept"]) if c["contradicted"] >= 0.5][:2]
        weakest = min(sc.pillars.items(), key=lambda kv: kv[1]["score"])
        levers.append(f"Weakest area: {PILLAR_LABELS[weakest[0]].lower()} ({round(weakest[1]['score'])})")
        if recurring:
            levers.append(f"Most reported problem: {recurring[0]}")

        ev_hash = _hash(sorted((s["_id"], s["hash"]) for s in public_by_listing.get(lid, [])), round(sc.score), SUMMARY_VERSION)
        prev = previous.get(lid, {})
        blurb_q = extractor.quality
        if prev.get("evidenceHash") == ev_hash and prev.get("blurb") and prev.get("blurbQuality", 0) >= extractor.quality:
            blurb, blurb_q = prev["blurb"], prev.get("blurbQuality", 0)
        elif sc.diagnostics["counts"].get("review", 0) + sc.diagnostics["counts"].get("feedback", 0) >= 2:
            blurb = extractor.summarize(l.get("title", ""), [h["text"] for h in highlights + low_notes], recurring, sc.pillars)
        else:
            blurb = None

        docs.append({
            "listing": l["_id"], "city": f.city, "score": round(sc.score), "lower": sc.lower, "upper": sc.upper,
            "rankKey": sc.rank_key, "confidence": sc.confidence,
            "pillars": {k: {**v, "label": PILLAR_LABELS[k]} for k, v in sc.pillars.items()},
            "claims": claims, "highlights": highlights, "concerns": recurring, "levers": levers, "blurb": blurb,
            "trend": _trend(evs, now),
            "evidence": {**sc.diagnostics["counts"], "completedStays": f.completed_stays, "repeatGuests": f.repeat_guests,
                         "hostCancellations": f.host_cancellations, "politeFiveStars": sc.diagnostics["politeFiveStars"]},
            "expectation": {"pricePercentile": sc.diagnostics["pricePercentile"], "tau": sc.diagnostics["expectation"]},
            "evidenceHash": ev_hash, "blurbQuality": blurb_q,
            "model": {"method": laed.METHOD, "version": laed.VERSION, "extractor": extractor.name, "promptVersion": PROMPT_VERSION},
            "computedAt": now,
        })

    docs.sort(key=lambda d: -d["rankKey"])
    city_pos = Counter()
    for i, d in enumerate(docs, 1):
        city_pos[d["city"]] += 1
        d["rank"], d["cityRank"] = i, city_pos[d["city"]]
    for d in docs:
        d["cityCount"] = city_pos[d["city"]]

    if docs:
        db.propertyscores.bulk_write([UpdateOne({"listing": d["listing"]}, {"$set": d}, upsert=True) for d in docs])
    live = [l["_id"] for l in listings]
    db.propertyscores.delete_many({"listing": {"$nin": live}})
    return {"scored": len(docs)}


def run_once(db: Database, extractor: Extractor, batch: int = 200) -> dict:
    t0 = time.perf_counter()
    started = datetime.now(timezone.utc)
    ensure_indexes(db)
    ext = extract_pending(db, extractor, batch)
    sc = score_all(db, extractor)
    llm = getattr(extractor, "stats", None)
    run = {"startedAt": started, "seconds": round(time.perf_counter() - t0, 2), "extractor": extractor.name,
           "method": f"{laed.METHOD} {laed.VERSION}", **ext, **sc, "llm": llm}
    db.scorerruns.insert_one(dict(run))
    log.info("run: %s", run)
    return run
