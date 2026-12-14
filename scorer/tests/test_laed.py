from datetime import datetime, timedelta, timezone

from boulevard_scorer import laed
from boulevard_scorer.laed import Evidence, ListingFacts

NOW = datetime(2026, 12, 1, tzinfo=timezone.utc)
PRIORS = {"*": {**{a: 0.6 for a in laed.ASPECTS}, "reliability": 0.8}}


def facts(pct=0.5, claims=None, **kw):
    return ListingFacts("l1", "goa", pct, claims or {}, **kw)


def review(overall, aspects=None, stars=4, days=10, **kw):
    return Evidence("review", NOW - timedelta(days=days), aspects=aspects or {}, overall=overall, stars=stars, **kw)


def test_loss_aversion_is_asymmetric():
    tau = 0.25
    up = laed.disconfirmation_success(tau + 0.3, tau) - 0.5
    down = 0.5 - laed.disconfirmation_success(tau - 0.3, tau)
    assert down > up > 0


def test_price_raises_the_bar():
    same = [review(0.5, {"comfort": 0.5}) for _ in range(6)]
    cheap = laed.score_listing(facts(0.1), same, PRIORS, NOW).score
    pricey = laed.score_listing(facts(0.9), same, PRIORS, NOW).score
    assert cheap > pricey


def test_contradicted_claim_costs_more_than_confirmed_claim_earns():
    f = facts(claims={"fast_wifi": "utilities"})
    base = laed.score_listing(f, [review(0.5)] * 4, PRIORS, NOW).pillars["utilities"]["score"]
    up = laed.score_listing(f, [review(0.5)] * 4 + [review(0.5, claims={"fast_wifi": "confirmed"})], PRIORS, NOW).pillars["utilities"]["score"]
    down = laed.score_listing(f, [review(0.5)] * 4 + [review(0.5, claims={"fast_wifi": "contradicted"})], PRIORS, NOW).pillars["utilities"]["score"]
    assert base - down > up - base > 0


def test_text_outweighs_inflated_stars():
    polite = laed.general_signal(review(-0.2, stars=5))
    assert polite < 0.2
    assert laed.is_polite_five(review(-0.2, stars=5))


def test_more_evidence_narrows_the_interval_and_raises_confidence():
    few = laed.score_listing(facts(), [review(0.8, {"comfort": 0.8})] * 2, PRIORS, NOW)
    many = laed.score_listing(facts(), [review(0.8, {"comfort": 0.8})] * 30, PRIORS, NOW)
    assert (many.upper - many.lower) < (few.upper - few.lower)
    assert many.confidence > few.confidence
    assert many.rank_key > few.rank_key


def test_private_feedback_weighs_more_than_a_public_review():
    bad_pub = laed.score_listing(facts(), [Evidence("review", NOW, aspects={"cleanliness": -0.8}, overall=-0.5)], PRIORS, NOW)
    bad_priv = laed.score_listing(facts(), [Evidence("feedback", NOW, aspects={"cleanliness": -0.8}, overall=-0.5)], PRIORS, NOW)
    assert bad_priv.pillars["stay"]["score"] < bad_pub.pillars["stay"]["score"]


def test_silent_stays_pull_slightly_below_norm():
    none = laed.score_listing(facts(), [], PRIORS, NOW).score
    silent = laed.score_listing(facts(), [Evidence("silent", NOW)] * 10, PRIORS, NOW).score
    assert silent < none


def test_old_evidence_fades():
    fresh = laed.score_listing(facts(), [review(-0.9, {"host": -0.9}, days=5)] * 3, PRIORS, NOW).score
    stale = laed.score_listing(facts(), [review(-0.9, {"host": -0.9}, days=900)] * 3, PRIORS, NOW).score
    assert stale > fresh


def test_host_cancellations_hurt_reliability():
    ok = laed.score_listing(facts(completed_stays=10), [], PRIORS, NOW).pillars["reliability"]["score"]
    bad = laed.score_listing(facts(completed_stays=10, host_cancellations=2), [], PRIORS, NOW).pillars["reliability"]["score"]
    assert bad < ok


def test_reviewer_leniency_is_relative_and_shrunk():
    rows = [("generous", "a", 5), ("generous", "b", 5), ("strict", "a", 3), ("strict", "b", 3), ("x", "a", 4), ("x", "b", 4)]
    len_ = laed.reviewer_leniency(rows)
    assert len_["generous"] > 0 > len_["strict"]
    assert abs(len_["generous"]) < 0.5
