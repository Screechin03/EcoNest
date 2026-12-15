# Fidelity scorer

The Fidelity score answers one question about a home: **how reliably does it deliver what its listing and its price led guests to expect?** It is computed here, in Python, and written to MongoDB (`propertyscores`). The Express API only reads it, which keeps the 512 MB Render instance free of model code.

The model is **LAED, Loss-Averse Expectation Disconfirmation**. It is deterministic and has no I/O ([`laed.py`](boulevard_scorer/laed.py)). A local language model (Qwen3 through MLX or Ollama) reads guest text into structured signals first ([`extract/`](boulevard_scorer/extract)). No guest text leaves the machine that runs the scorer.

## The model

For each home and each aspect *a* (cleanliness, comfort, host, amenities, location, value):

1. **Expectation.** τₐ = τ₀ + β·(p − ½) + γ·[listing claims *a*], where *p* is the home's price percentile in its city. A pricier home, or one that promises "fast wifi", is held to a higher bar. Value is already relative to price, so it skips the β term. *(Oliver, 1980: satisfaction is delivery against expectation.)*
2. **Loss-averse disconfirmation.** For a guest's sentiment *s* ∈ [−1, 1] about *a*, d = s − τₐ, v = d if d ≥ 0 else λ·d with λ = 2.25, and the success probability is σ(κ·v). A shortfall weighs 2.25 times a pleasant surprise of the same size. *(Tversky and Kahneman, 1992.)*
3. **Claim checks.** Listing promises are mapped to a closed vocabulary ([`claims.py`](boulevard_scorer/claims.py)). The model marks each one *confirmed* or *contradicted* from what guests wrote. A contradiction counts as λ failures on that aspect.
4. **De-inflating reviews.**
   - Stars are fused with the text, and their weight shrinks as they diverge from what the guest wrote (the "polite five").
   - Each reviewer's habitual generosity is subtracted. *(After Dawid and Skene, 1979.)*
   - Private post-stay feedback, which hosts never see, weighs 1.5 times a public review.
5. **Silent stays.** Completed stays with no review count as weak evidence slightly below the city norm, because guests who don't review are less satisfied on average.

Each aspect is a Beta posterior. Its prior is the city's empirical mean with 3 pseudo-observations (empirical Bayes), and evidence decays with a 270-day half-life. The five pillars combine with these weights: the home 0.30, amenities 0.20, location 0.20, reliability 0.15, value 0.15. Reliability covers completed stays, repeat guests, host cancellations and serious issues. Pages show the posterior mean with an 80% interval, and ranking uses mean − 0.5 sd. Two glowing reviews therefore don't outrank forty very good ones.

## Does it work? (synthetic validation)

`python -m boulevard_scorer simulate`, 240 homes × 8 seeds. The ground truth is each home's real chance of satisfying a future guest, estimated without reporting bias. Every estimator sees the same biased record: inflated stars, lenient reviewers, happier guests reviewing more often, hosts who overclaim, and 10% extraction noise.

| Estimator | Spearman ρ with truth | Top-20 P(satisfied) | Overclaimers in top 20 |
|---|---|---|---|
| Mean stars | 0.545 ± 0.039 | 0.530 | 3.2 |
| Bayesian average (C = 5) | 0.556 ± 0.034 | 0.750 | 1.2 |
| Wilson lower bound (4–5★) | 0.541 ± 0.023 | 0.628 | 2.0 |
| **LAED** | **0.738 ± 0.030** | **0.785** | **0.6** |
| without private feedback | 0.604 ± 0.088 | 0.739 | 0.8 |
| without claim checks | 0.697 ± 0.024 | 0.795 | 1.0 |
| without silent stays | 0.729 ± 0.029 | 0.781 | 0.8 |
| without loss aversion (λ = 1) | 0.742 ± 0.026 | 0.780 | 0.6 |
| without leniency correction | 0.738 ± 0.030 | 0.785 | 0.6 |

The best possible top-20 score is 0.921.

**What the ablations say, plainly:**
- **Most of the gain comes from private feedback, then claim checks.** Claim checks are also what keep overclaiming homes out of the top 20.
- **Loss aversion and the leniency correction add nothing measurable in this simulation.** λ = 1 scores the same, within noise. We keep λ = 2.25 because it encodes a product choice (a broken promise should cost more than an extra delights) and it changes which homes look risky, but the numbers here don't prove it. A real-data holdout should decide.
- **The simulation was written by the same people as the model,** so it shows the size of the effect under stated assumptions, not that LAED is right. The honest test is `python -m boulevard_scorer eval`: score each home on evidence before a cutoff, then check whether that predicts what later guests said. It needs about five homes with two or more later reviews, so it reports "not enough data" until real traffic builds up.

## Running it

```bash
cd scorer
uv sync --group dev
uv run pytest -q                                   # includes the check that the frontend's promise list matches
uv run python -m boulevard_scorer run              # read new reviews with the local model, then score
uv run python -m boulevard_scorer score            # re-score only, no model calls
uv run python -m boulevard_scorer serve            # keep running; the API nudges it on new feedback
uv run python -m boulevard_scorer claims-js > ../frontend/src/utils/claims.js   # after editing claims.py
```

| Variable | Default | |
|---|---|---|
| `MONGODB_URI` | `mongodb://127.0.0.1:27017/econest` | same database as the API |
| `MONGODB_DB` | the database in the URI, else `test` | only if the URI names no database and the API uses something other than Mongoose's default |
| `SCORER_EXTRACTOR` | `auto` | `mlx` (Apple silicon), `ollama`, `heuristic` (rules, no model), or `auto` to try them in that order |
| `SCORER_MLX_MODEL` | `mlx-community/Qwen3-8B-4bit` | install with `uv sync --extra mlx` |
| `SCORER_OLLAMA_MODEL` | `qwen3:4b` | `ollama pull qwen3:4b` |
| `SCORER_BATCH` | `200` | texts read per run |

Each review is read once and stored with a content hash, so a run only pays for new text. Blurbs are regenerated only when a home's evidence changes.

## Where it runs in production

- **Nightly in GitHub Actions** ([`.github/workflows/scorer.yml`](../.github/workflows/scorer.yml)). Ollama and Qwen3 4B run on the free runner at 03:00 IST. Set the `MONGODB_URI` repository secret. This is the default, because Render's free plan can't host a model.
- **Or on any machine you control** with `serve`. Set `SCORER_URL` on the API so new feedback is re-scored within a minute instead of overnight.

Without either, the site still works. Homes show a provisional score from their star rating, labelled "New", until the scorer has run.

## References

- Oliver, R. L. (1980). A cognitive model of the antecedents and consequences of satisfaction decisions. *Journal of Marketing Research*, 17(4), 460–469.
- Tversky, A., and Kahneman, D. (1992). Advances in prospect theory: cumulative representation of uncertainty. *Journal of Risk and Uncertainty*, 5, 297–323.
- Dawid, A. P., and Skene, A. M. (1979). Maximum likelihood estimation of observer error-rates using the EM algorithm. *Applied Statistics*, 28(1), 20–28.
- Hu, N., Pavlou, P. A., and Zhang, J. (2009). Overcoming the J-shaped distribution of product reviews. *Communications of the ACM*, 52(10), 144–147.
- Zervas, G., Proserpio, D., and Byers, J. W. (2021). A first look at online reputation on Airbnb, where every stay is above average. *Marketing Letters*, 32, 1–16.
