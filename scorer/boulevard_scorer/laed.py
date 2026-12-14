"""
LAED: Loss-Averse Expectation Disconfirmation scoring.

Star averages answer "did guests click 5?". LAED answers a different question:
"how reliably does this home deliver what its listing and its price led guests
to expect?" It combines five ideas, each tied to a known bias in how online
ratings are usually aggregated:

1. Expectation-disconfirmation (Oliver, 1980). Satisfaction is the gap between
   what was delivered and what was expected. The expectation tau for an aspect
   rises with the home's price percentile in its city, and rises again when
   the listing makes an explicit claim about that aspect ("fast wifi").

2. Loss aversion (Tversky and Kahneman, 1992). A shortfall against
   expectation weighs lambda = 2.25 times a pleasant surprise of the same size,
   and a contradicted listing claim counts as lambda failures. Broken promises
   hurt more than unadvertised extras help.

3. Claim verification. Listing claims are extracted into a closed vocabulary
   and checked against guest text by a local LLM; each verdict is direct
   evidence about that claim and its aspect.

4. Reciprocity and inflation correction. Public reviews skew high (every stay
   is "above average"). LAED (a) lets review text outweigh stars, shrinking the
   star weight further when stars and text disagree, (b) subtracts a
   per-reviewer leniency estimate in the spirit of Dawid and Skene (1979), and
   (c) weights private feedback, which hosts never see, above public reviews.

5. Silent-stay evidence. Guests who stay but never review are less satisfied
   on average than those who do (the J-shaped review distribution). Completed
   stays with no review or feedback enter as weak evidence slightly below the
   city norm, instead of being ignored.

Each aspect gets a Beta posterior whose prior is the city's empirical mean
(empirical Bayes). The final score is a weighted sum of pillar posteriors, and
ranking uses its lower credible bound so a home with two glowing reviews does
not outrank one with forty very good ones.

Everything here is pure and deterministic: no I/O, no model calls.
"""
from __future__ import annotations

import math
from dataclasses import dataclass, field
from datetime import datetime, timezone
from typing import Iterable

METHOD = "LAED"
VERSION = "1.0"

ASPECTS = ("utilities", "location", "cleanliness", "comfort", "host", "value")
PILLARS = {
    "stay": ("cleanliness", "comfort", "host"),
    "utilities": ("utilities",),
    "location": ("location",),
    "value": ("value",),
    "reliability": ("reliability",),
}
PILLAR_WEIGHTS = {"stay": 0.30, "utilities": 0.20, "location": 0.20, "reliability": 0.15, "value": 0.15}
SERIOUS_ISSUES = {"safety", "access", "pests", "not_as_described"}


@dataclass(frozen=True)
class Params:
    loss_aversion: float = 2.25       # lambda, Tversky and Kahneman (1992)
    kappa: float = 2.0                # steepness of disconfirmation -> success probability
    tau0: float = 0.25                # baseline expectation on the [-1, 1] sentiment scale
    price_beta: float = 0.5           # expectation rise from cheapest to priciest in city
    claim_gamma: float = 0.10         # extra expectation when the listing claims the aspect
    prior_strength: float = 3.0       # pseudo-observations behind the city prior
    star_weight: float = 0.35         # stars vs text in the general signal, before divergence
    halo_weight: float = 0.25         # general signal spread to aspects a guest did not mention
    w_review: float = 1.0
    w_feedback: float = 1.5           # private, reciprocity-free
    w_silent: float = 0.30
    silent_offset: float = 0.10       # silent stays sit this far below the city norm
    w_completed: float = 0.20         # each completed stay, as weak reliability evidence
    w_repeat: float = 1.0             # a guest coming back is strong revealed preference
    half_life_days: float = 270.0
    leniency_k: float = 2.0           # shrinkage for reviewer leniency
    z_lower: float = 1.2816           # displayed 80% interval -> 10th percentile
    rank_z: float = 0.5               # ranking key = mean - 0.5 sd (~31st percentile); chosen by the sweep in simulate.py


DEFAULT = Params()


# --- evidence -----------------------------------------------------------------

@dataclass
class Evidence:
    """One guest voice about one home: a public review, private feedback, or a silent stay."""
    source: str                                   # review | feedback | silent
    at: datetime
    aspects: dict[str, float] = field(default_factory=dict)   # aspect -> sentiment in [-1, 1]
    overall: float | None = None                  # text sentiment in [-1, 1]
    stars: float | None = None                    # 1..5, public reviews only
    leniency: float = 0.0                         # reviewer's habitual generosity on the z scale
    claims: dict[str, str] = field(default_factory=dict)      # claim id -> confirmed | contradicted
    issues: list[str] = field(default_factory=list)
    would_return: bool | None = None
    user: str | None = None


@dataclass
class ListingFacts:
    listing_id: str
    city: str
    price_percentile: float                       # 0 cheapest .. 1 priciest within city
    claims: dict[str, str]                        # claim id -> aspect
    completed_stays: int = 0
    repeat_guests: int = 0
    host_cancellations: int = 0


@dataclass
class BetaPost:
    a: float
    b: float

    @property
    def mean(self) -> float:
        return self.a / (self.a + self.b)

    @property
    def var(self) -> float:
        n = self.a + self.b
        return self.a * self.b / (n * n * (n + 1))

    def add(self, y: float, w: float) -> None:
        self.a += w * y
        self.b += w * (1.0 - y)


# --- primitives -----------------------------------------------------------------

def sigmoid(x: float) -> float:
    return 1.0 / (1.0 + math.exp(-x))


def expectation(aspect: str, facts: ListingFacts, p: Params = DEFAULT) -> float:
    """tau: the sentiment level a guest expects for this aspect of this home."""
    tau = p.tau0
    if aspect != "value":  # value is already price-relative
        tau += p.price_beta * (facts.price_percentile - 0.5)
    if aspect in facts.claims.values():
        tau += p.claim_gamma
    return max(-0.9, min(0.9, tau))


def disconfirmation_success(sentiment: float, tau: float, p: Params = DEFAULT) -> float:
    """Loss-averse value of (delivered - expected), mapped to a success probability."""
    d = sentiment - tau
    v = d if d >= 0 else p.loss_aversion * d
    return sigmoid(p.kappa * v)


def recency_weight(at: datetime, now: datetime, p: Params = DEFAULT) -> float:
    age_days = max(0.0, (now - at).total_seconds() / 86400.0)
    return 0.5 ** (age_days / p.half_life_days)


def general_signal(e: Evidence, p: Params = DEFAULT) -> float | None:
    """Stars fused with text. Stars lose weight as they diverge from what the guest wrote."""
    z = None if e.stars is None else (e.stars - 3.0) / 2.0 - e.leniency
    if z is None and e.overall is None:
        return None
    if z is None:
        return e.overall
    if e.overall is None:
        return max(-1.0, min(1.0, z))
    w = p.star_weight * math.exp(-abs(z - e.overall))
    return max(-1.0, min(1.0, w * z + (1 - w) * e.overall))


def is_polite_five(e: Evidence) -> bool:
    """Five stars over text that is lukewarm or worse: the reciprocity signature."""
    return e.stars is not None and e.stars >= 5 and e.overall is not None and e.overall <= 0.0


# --- reviewer leniency (Dawid-Skene style, one parameter per reviewer) -----------

def reviewer_leniency(rows: Iterable[tuple[str, str, float]], k: float = DEFAULT.leniency_k) -> dict[str, float]:
    """
    rows: (user_id, listing_id, stars). A reviewer's leniency is how far their
    stars sit above other guests' stars for the same homes, shrunk toward 0.
    """
    rows = list(rows)
    by_listing: dict[str, list[tuple[str, float]]] = {}
    for u, l, s in rows:
        by_listing.setdefault(l, []).append((u, (s - 3.0) / 2.0))
    global_mean = sum(z for v in by_listing.values() for _, z in v) / max(1, sum(len(v) for v in by_listing.values()))
    resid: dict[str, list[float]] = {}
    for l, items in by_listing.items():
        total = sum(z for _, z in items)
        for u, z in items:
            others = len(items) - 1
            ref = (total - z) / others if others else global_mean
            resid.setdefault(u, []).append(z - ref)
    return {u: sum(r) / (len(r) + k) for u, r in resid.items()}


# --- empirical-Bayes city priors ---------------------------------------------------

def city_priors(evidence_by_listing: dict[str, list[Evidence]], facts: dict[str, ListingFacts], p: Params = DEFAULT) -> dict[str, dict[str, float]]:
    """Mean success probability per (city, aspect), with a global fallback."""
    sums: dict[tuple[str, str], list[float]] = {}
    for lid, evs in evidence_by_listing.items():
        f = facts.get(lid)
        if not f:
            continue
        for e in evs:
            for a, s in e.aspects.items():
                y = disconfirmation_success(s, expectation(a, f, p), p)
                sums.setdefault((f.city, a), []).append(y)
                sums.setdefault(("*", a), []).append(y)
    out: dict[str, dict[str, float]] = {}
    for (city, a), ys in sums.items():
        out.setdefault(city, {})[a] = sum(ys) / len(ys)
    out.setdefault("*", {})
    for a in ASPECTS:
        out["*"].setdefault(a, 0.6)
    out["*"].setdefault("reliability", 0.8)
    return out


# --- the score ------------------------------------------------------------------------

@dataclass
class ClaimTally:
    aspect: str
    confirmed: float = 0.0
    contradicted: float = 0.0

    def kept(self, lam: float) -> float:
        return (1.0 + self.confirmed) / (2.0 + self.confirmed + lam * self.contradicted)


@dataclass
class Score:
    score: float
    lower: float
    upper: float
    confidence: float
    rank_key: float
    pillars: dict[str, dict]
    claims: dict[str, dict]
    diagnostics: dict


def score_listing(facts: ListingFacts, evidence: list[Evidence], priors: dict[str, dict[str, float]], now: datetime | None = None, p: Params = DEFAULT) -> Score:
    now = now or datetime.now(timezone.utc)
    city_prior = {**priors.get("*", {}), **priors.get(facts.city, {})}

    def prior(a: str) -> BetaPost:
        m = city_prior.get(a, 0.6)
        return BetaPost(p.prior_strength * m, p.prior_strength * (1 - m))

    posts = {a: prior(a) for a in (*ASPECTS, "reliability")}
    priors_only = {a: prior(a) for a in posts}
    claims = {cid: ClaimTally(aspect) for cid, aspect in facts.claims.items()}
    polite = 0
    counts = {"review": 0, "feedback": 0, "silent": 0}
    issue_counts: dict[str, float] = {}
    issue_reports: dict[str, int] = {}

    for e in evidence:
        counts[e.source] = counts.get(e.source, 0) + 1
        base = {"review": p.w_review, "feedback": p.w_feedback, "silent": p.w_silent}.get(e.source, 1.0)
        w = base * recency_weight(e.at, now, p)

        if e.source == "silent":
            for a in ASPECTS:
                posts[a].add(max(0.01, city_prior.get(a, 0.6) - p.silent_offset), w)
            continue

        polite += is_polite_five(e)
        g = general_signal(e, p)
        for a in ASPECTS:
            tau = expectation(a, facts, p)
            if a in e.aspects:
                posts[a].add(disconfirmation_success(e.aspects[a], tau, p), w)
            elif g is not None:
                posts[a].add(disconfirmation_success(g, tau, p), w * p.halo_weight)

        for cid, verdict in e.claims.items():
            t = claims.get(cid)
            if not t:
                continue
            if verdict == "confirmed":
                t.confirmed += w
                posts[t.aspect].add(1.0, w)
            elif verdict == "contradicted":
                t.contradicted += w
                posts[t.aspect].add(0.0, w * p.loss_aversion)

        for i in e.issues:
            issue_counts[i] = issue_counts.get(i, 0) + w
            issue_reports[i] = issue_reports.get(i, 0) + 1
            if i in SERIOUS_ISSUES:
                posts["reliability"].add(0.0, w * p.loss_aversion * 0.5)
        if e.would_return is not None:
            posts["reliability"].add(1.0 if e.would_return else 0.0, w)

    posts["reliability"].add(1.0, p.w_completed * facts.completed_stays)
    posts["reliability"].add(1.0, p.w_repeat * facts.repeat_guests)
    posts["reliability"].add(0.0, p.loss_aversion * facts.host_cancellations)

    pillars: dict[str, dict] = {}
    mean = var = prior_var = 0.0
    for name, aspects in PILLARS.items():
        k = len(aspects)
        m = sum(posts[a].mean for a in aspects) / k
        v = sum(posts[a].var for a in aspects) / (k * k)
        pv = sum(priors_only[a].var for a in aspects) / (k * k)
        n = sum(posts[a].a + posts[a].b - p.prior_strength for a in aspects)
        sd = math.sqrt(v)
        pillars[name] = {
            "score": round(100 * m, 1),
            "lower": round(100 * max(0.0, m - p.z_lower * sd), 1),
            "upper": round(100 * min(1.0, m + p.z_lower * sd), 1),
            "evidence": round(n, 2),
        }
        wgt = PILLAR_WEIGHTS[name]
        mean += wgt * m
        var += wgt * wgt * v
        prior_var += wgt * wgt * pv

    sd = math.sqrt(var)
    confidence = max(0.0, min(1.0, 1.0 - sd / math.sqrt(prior_var))) if prior_var else 0.0
    return Score(
        score=round(100 * mean, 1),
        lower=round(100 * max(0.0, mean - p.z_lower * sd), 1),
        upper=round(100 * min(1.0, mean + p.z_lower * sd), 1),
        confidence=round(confidence, 3),
        rank_key=round(100 * (mean - p.rank_z * sd), 2),
        pillars=pillars,
        claims={
            cid: {"aspect": t.aspect, "kept": round(t.kept(p.loss_aversion), 3), "confirmed": round(t.confirmed, 2), "contradicted": round(t.contradicted, 2)}
            for cid, t in claims.items()
        },
        diagnostics={
            "counts": counts,
            "politeFiveStars": polite,
            "issues": {k: {"weight": round(v, 2), "reports": issue_reports[k]} for k, v in sorted(issue_counts.items(), key=lambda kv: -kv[1])},
            "expectation": {a: round(expectation(a, facts, p), 3) for a in ASPECTS},
            "pricePercentile": round(facts.price_percentile, 3),
        },
    )


def params_dict(p: Params = DEFAULT) -> dict:
    return {k: getattr(p, k) for k in p.__dataclass_fields__}
