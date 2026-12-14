"""
python -m boulevard_scorer run        extract new reviews/feedback, then score every home
python -m boulevard_scorer score      re-score only (no model calls)
python -m boulevard_scorer simulate   synthetic validation against star averages, with ablations
python -m boulevard_scorer eval       temporal holdout on real data: does the score predict later guests?
python -m boulevard_scorer serve      keep running: poll for new evidence, accept /nudge calls (local use)
"""
from __future__ import annotations

import argparse
import json
import logging
import statistics
from datetime import datetime, timedelta, timezone

from .config import settings


def _extractor(kind: str | None):
    from .extract import get_extractor
    return get_extractor(kind or settings.extractor, settings.mlx_model, settings.ollama_model, settings.ollama_host)


def cmd_run(a):
    from .pipeline import connect, run_once
    print(json.dumps(run_once(connect(a.mongo), _extractor(a.extractor), a.batch), default=str, indent=2))


def cmd_score(a):
    from .extract.heuristic import HeuristicExtractor
    from .pipeline import connect, ensure_indexes, score_all
    db = connect(a.mongo)
    ensure_indexes(db)
    print(score_all(db, HeuristicExtractor()))


def cmd_simulate(a):
    from . import simulate
    print(simulate.report(simulate.run(seeds=a.seeds, homes=a.homes)))


def cmd_eval(a):
    """Score each home on evidence before a cutoff; compare with what guests said after it."""
    from . import laed
    from .pipeline import build_inputs, connect
    from .simulate import spearman

    db = connect(a.mongo)
    now = datetime.now(timezone.utc)
    cut = now - timedelta(days=a.holdout_days)
    _l, facts, evidence, _s = build_inputs(db, now)
    before = {k: [e for e in v if e.at < cut] for k, v in evidence.items()}
    after = {k: [g for e in v if e.at >= cut and e.source != "silent" and (g := laed.general_signal(e)) is not None] for k, v in evidence.items()}
    ids = [k for k in facts if len(after.get(k, [])) >= a.min_after and before.get(k)]
    if len(ids) < 5:
        print(f"Not enough data for a holdout yet: {len(ids)} homes have evidence both before and after {cut.date()} "
              f"(need 5+ with {a.min_after}+ later reviews). Use `simulate` meanwhile.")
        return
    priors = laed.city_priors({k: before[k] for k in ids}, facts)
    target = {k: statistics.mean(after[k]) for k in ids}
    laed_s = {k: laed.score_listing(facts[k], before[k], priors, cut).rank_key for k in ids}
    stars = {k: statistics.mean([e.stars for e in before[k] if e.stars] or [3]) for k in ids}
    print(f"homes={len(ids)}  cutoff={cut.date()}")
    print(f"Spearman with later guests  LAED={spearman(laed_s, target):.3f}  mean stars={spearman(stars, target):.3f}")


def cmd_serve(a):
    from .service import serve
    serve(a.mongo, _extractor(a.extractor), settings.port, settings.poll_seconds, a.batch)


def main():
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    ap = argparse.ArgumentParser(prog="boulevard_scorer", description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--mongo", default=settings.mongodb_uri)
    sub = ap.add_subparsers(dest="cmd", required=True)
    r = sub.add_parser("run"); r.add_argument("--extractor"); r.add_argument("--batch", type=int, default=settings.batch); r.set_defaults(fn=cmd_run)
    sub.add_parser("score").set_defaults(fn=cmd_score)
    sub.add_parser("claims-js").set_defaults(fn=lambda _a: print(__import__("boulevard_scorer.claims", fromlist=["to_js"]).to_js(), end=""))
    s = sub.add_parser("simulate"); s.add_argument("--seeds", type=int, default=8); s.add_argument("--homes", type=int, default=240); s.set_defaults(fn=cmd_simulate)
    e = sub.add_parser("eval"); e.add_argument("--holdout-days", type=int, default=90); e.add_argument("--min-after", type=int, default=2); e.set_defaults(fn=cmd_eval)
    v = sub.add_parser("serve"); v.add_argument("--extractor"); v.add_argument("--batch", type=int, default=settings.batch); v.set_defaults(fn=cmd_serve)
    a = ap.parse_args()
    a.fn(a)


if __name__ == "__main__":
    main()
