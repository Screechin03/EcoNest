"""
Synthetic validation of LAED against standard rating aggregates, with ablations.

Ground truth per home: the share of future guests whose experience meets or
beats what they expected (P[satisfied]), estimated by Monte Carlo with no
reporting bias. That target is model-agnostic: it is what a booking platform
actually wants to rank by.

What the estimators see is the biased record a real platform collects:
  - reciprocity inflation: public stars run high and pile up at 5
  - reviewer leniency: some guests rate everything higher
  - selection: happier guests are more likely to write a review
  - overclaiming hosts: some listings promise things that are often not true
  - inconsistency: some homes are great on some stays and poor on others
  - private feedback: a minority of guests answer a private survey, unbiased by reciprocity
  - extraction noise: the text model gets 10% of claim verdicts wrong

The question is not "does LAED win" (it was designed for this world) but by
how much, and which component carries the gain. Real-data validation is the
temporal holdout in `cli.py eval`.
"""
from __future__ import annotations

import math
import random
import statistics
from dataclasses import replace
from datetime import datetime, timedelta, timezone

from . import laed
from .claims import CLAIMS

CLAIM_IDS = list(CLAIMS)
NOW = datetime(2026, 12, 1, tzinfo=timezone.utc)


def clip(x, lo=-1.0, hi=1.0):
    return max(lo, min(hi, x))


def make_world(seed: int, n_homes: int = 240, n_users: int = 900):
    rng = random.Random(seed)
    cities = ["goa", "bangalore", "mumbai", "jaipur"]
    users = [{"lenient": rng.gauss(0.25, 0.3)} for _ in range(n_users)]
    homes = []
    for i in range(n_homes):
        base = clip(rng.gauss(0.35, 0.3))
        q = {a: clip(base + rng.gauss(0, 0.25)) for a in laed.ASPECTS}
        pct = min(0.99, max(0.01, 0.5 + 0.45 * math.tanh(1.2 * base + rng.gauss(0, 0.6))))
        overclaims = rng.random() < 0.3
        claims = {}
        for cid in rng.sample(CLAIM_IDS, rng.randint(2, 6)):
            aspect = CLAIMS[cid][0]
            p_true = 0.4 if overclaims else 0.92
            claims[cid] = (aspect, rng.random() < p_true)
        homes.append({
            "id": f"h{i}", "city": rng.choice(cities), "q": q, "pct": pct, "claims": claims,
            "spread": rng.uniform(0.1, 0.55),             # stay-to-stay inconsistency
            "stays": max(2, int(rng.paretovariate(1.3) * 4)) if rng.random() < 0.9 else rng.randint(40, 90),
            "overclaims": overclaims,
        })
    return rng, users, homes


def experience(rng, h):
    """One guest's stay: per-aspect experience, the claims they noticed, and the overall gap vs expectation."""
    shift = rng.gauss(0, h["spread"])
    exp = {a: clip(v + shift + rng.gauss(0, 0.2)) for a, v in h["q"].items()}
    noticed = {}
    penalty = 0.0
    for cid, (aspect, true) in h["claims"].items():
        if rng.random() < 0.6:
            noticed[cid] = true
            if not true:
                exp[aspect] = clip(exp[aspect] - 0.6)
                penalty += 0.25
    expected = 0.25 + 0.5 * (h["pct"] - 0.5)
    overall = sum(exp.values()) / len(exp) - penalty - expected
    return exp, noticed, overall


def truth(seed: int, homes) -> dict[str, float]:
    rng = random.Random(seed * 7919)
    out = {}
    for h in homes:
        n = 1500
        out[h["id"]] = sum(experience(rng, h)[2] >= 0 for _ in range(n)) / n
    return out


def observe(rng, users, homes):
    """The biased record: public reviews, private feedback and silent stays."""
    reviews, evidence = [], {h["id"]: [] for h in homes}
    for h in homes:
        for s in range(h["stays"]):
            uid = rng.randrange(len(users))
            at = NOW - timedelta(days=rng.uniform(5, 700))
            exp, noticed, overall = experience(rng, h)
            p_review = 0.75 / (1 + math.exp(-2.5 * (overall + 0.1)))
            wrote = rng.random() < p_review
            private = rng.random() < 0.25
            if wrote:
                star_z = overall + users[uid]["lenient"] + 0.35 + rng.gauss(0, 0.25)
                stars = max(1, min(5, round(3 + 2 * star_z + 0.6)))
                text_overall = clip(overall + 0.25 + rng.gauss(0, 0.2))
                aspects = {a: clip(v - 0.1 + rng.gauss(0, 0.15)) for a, v in exp.items() if rng.random() < 0.4}
                verdicts = {}
                for cid, true in noticed.items():
                    if rng.random() < 0.55:
                        ok = true if rng.random() > 0.10 else not true
                        verdicts[cid] = "confirmed" if ok else "contradicted"
                reviews.append((f"u{uid}", h["id"], stars))
                evidence[h["id"]].append(laed.Evidence("review", at, aspects=aspects, overall=text_overall, stars=stars,
                                                       claims=verdicts, user=f"u{uid}"))
            if private:
                aspects = {a: clip(round(2 * (v + rng.gauss(0, 0.15))) / 2) for a, v in exp.items() if rng.random() < 0.7}
                evidence[h["id"]].append(laed.Evidence("feedback", at, aspects=aspects, overall=clip(overall + rng.gauss(0, 0.15)),
                                                       would_return=overall + rng.gauss(0, 0.2) > 0))
            if not wrote and not private:
                evidence[h["id"]].append(laed.Evidence("silent", at))
    return reviews, evidence


# --- estimators ---------------------------------------------------------------------------

def mean_stars(reviews, homes):
    by = {}
    for _, hid, s in reviews:
        by.setdefault(hid, []).append(s)
    return {h["id"]: statistics.mean(by[h["id"]]) if h["id"] in by else 3.0 for h in homes}


def bayes_avg(reviews, homes, C=5):
    allm = statistics.mean(s for *_, s in reviews)
    by = {}
    for _, hid, s in reviews:
        by.setdefault(hid, []).append(s)
    return {h["id"]: (C * allm + sum(by.get(h["id"], []))) / (C + len(by.get(h["id"], []))) for h in homes}


def wilson(reviews, homes, z=1.2816):
    by = {}
    for _, hid, s in reviews:
        by.setdefault(hid, []).append(s >= 4)
    out = {}
    for h in homes:
        xs = by.get(h["id"], [])
        n = len(xs)
        if not n:
            out[h["id"]] = 0.0
            continue
        p = sum(xs) / n
        out[h["id"]] = (p + z * z / (2 * n) - z * math.sqrt(p * (1 - p) / n + z * z / (4 * n * n))) / (1 + z * z / n)
    return out


def laed_scores(reviews, homes, evidence, p=laed.DEFAULT, use_claims=True, use_leniency=True, use_silent=True, use_feedback=True, key="rank"):
    len_by_user = laed.reviewer_leniency(reviews) if use_leniency else {}
    facts, evs = {}, {}
    for h in homes:
        claims = {cid: a for cid, (a, _t) in h["claims"].items()} if use_claims else {}
        facts[h["id"]] = laed.ListingFacts(h["id"], h["city"], h["pct"], claims, completed_stays=h["stays"])
        items = []
        for e in evidence[h["id"]]:
            if e.source == "silent" and not use_silent:
                continue
            if e.source == "feedback" and not use_feedback:
                continue
            e2 = replace(e, leniency=len_by_user.get(e.user or "", 0.0), claims=e.claims if use_claims else {})
            items.append(e2)
        evs[h["id"]] = items
    priors = laed.city_priors(evs, facts, p)
    out = {}
    for h in homes:
        s = laed.score_listing(facts[h["id"]], evs[h["id"]], priors, NOW, p)
        out[h["id"]] = s.rank_key if key == "rank" else s.score
    return out


# --- metrics ---------------------------------------------------------------------------------

def spearman(x: dict, y: dict) -> float:
    ids = list(x)

    def ranks(d):
        order = sorted(ids, key=lambda i: d[i])
        r = {}
        i = 0
        while i < len(order):
            j = i
            while j + 1 < len(order) and d[order[j + 1]] == d[order[i]]:
                j += 1
            for k in range(i, j + 1):
                r[order[k]] = (i + j) / 2
            i = j + 1
        return r

    rx, ry = ranks(x), ranks(y)
    mx, my = statistics.mean(rx.values()), statistics.mean(ry.values())
    num = sum((rx[i] - mx) * (ry[i] - my) for i in ids)
    den = math.sqrt(sum((rx[i] - mx) ** 2 for i in ids) * sum((ry[i] - my) ** 2 for i in ids))
    return num / den if den else 0.0


def top_k(est: dict, k: int):
    return sorted(est, key=lambda i: -est[i])[:k]


def run(seeds: int = 8, homes: int = 240) -> dict:
    variants = {
        "Mean stars": lambda r, h, e: mean_stars(r, h),
        "Bayesian average (C=5)": lambda r, h, e: bayes_avg(r, h),
        "Wilson lower bound (4-5★)": lambda r, h, e: wilson(r, h),
        "LAED (full)": lambda r, h, e: laed_scores(r, h, e),
        "  without loss aversion (λ=1)": lambda r, h, e: laed_scores(r, h, e, replace(laed.DEFAULT, loss_aversion=1.0)),
        "  without claim checks": lambda r, h, e: laed_scores(r, h, e, use_claims=False),
        "  without leniency correction": lambda r, h, e: laed_scores(r, h, e, use_leniency=False),
        "  without silent stays": lambda r, h, e: laed_scores(r, h, e, use_silent=False),
        "  without private feedback": lambda r, h, e: laed_scores(r, h, e, use_feedback=False),
        "  stars only (text weight 0)": lambda r, h, e: laed_scores(r, h, e, replace(laed.DEFAULT, star_weight=1.0)),
        "  posterior mean (no lower bound)": lambda r, h, e: laed_scores(r, h, e, key="mean"),
    }
    results = {name: {"spearman": [], "top20_true": [], "top20_overclaim": []} for name in variants}
    oracle = []
    for seed in range(seeds):
        rng, users, hs = make_world(seed, homes)
        t = truth(seed, hs)
        reviews, ev = observe(rng, users, hs)
        oracle.append(statistics.mean(sorted(t.values(), reverse=True)[:20]))
        over = {h["id"] for h in hs if h["overclaims"]}
        for name, fn in variants.items():
            est = fn(reviews, hs, ev)
            top = top_k(est, 20)
            results[name]["spearman"].append(spearman(est, t))
            results[name]["top20_true"].append(statistics.mean(t[i] for i in top))
            results[name]["top20_overclaim"].append(sum(i in over for i in top))
    summary = {
        name: {k: (statistics.mean(v), statistics.stdev(v) if len(v) > 1 else 0.0) for k, v in m.items()}
        for name, m in results.items()
    }
    return {"seeds": seeds, "homes": homes, "oracle_top20": statistics.mean(oracle), "results": summary}


def report(res: dict) -> str:
    lines = [
        f"Synthetic validation: {res['homes']} homes x {res['seeds']} seeds. Truth = P(guest satisfied), unbiased Monte Carlo.",
        f"Best possible mean P(satisfied) in the top 20: {res['oracle_top20']:.3f}",
        "",
        f"{'Estimator':36} {'Spearman ρ':>14} {'Top-20 P(sat)':>15} {'Overclaimers in top 20':>24}",
    ]
    for name, m in res["results"].items():
        s, t, o = m["spearman"], m["top20_true"], m["top20_overclaim"]
        lines.append(f"{name:36} {s[0]:>7.3f} ± {s[1]:.3f} {t[0]:>8.3f} ± {t[1]:.3f} {o[0]:>15.1f} ± {o[1]:.1f}")
    return "\n".join(lines)
