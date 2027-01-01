# Results index — for reviewers

Every number in the manuscript is traceable to a frozen artifact below. Each
run directory contains `manifest.json` (SHA-256 of every artifact in the run)
and `meta.json` (git SHA, rule-file hashes, command, timestamp). Verify any
file: `sha256sum <file>` and compare against `manifest.json`.

| Directory / file | What it is | Key contents |
|---|---|---|
| `run-20270101-v043-preopt/` | "Before" freeze — rules v0.4.3 as-is, dev × 4 variants | `seg_intrinsic-*.json` (macro+micro+CI, per-genre, boundary classes, per-doc F1), `predictions-*.csv`, `official-*.json` (scorer output, printed + corrected labels), `official-labelcheck-PA.json` (P/R-swap probe), `manifest.json`, `meta.json` |
| `run-20270101-v050-fix1-dev/` | "After" freeze — rules v0.5.0, dev × 4 variants | same structure as above |
| `run-20270101-v043-train-pa/` | Train split (1,703 docs), before rules | intrinsics + manifest/meta (predictions + error dumps stay local — corpus text) |
| `run-20270101-v050-fix1-train-pa/` | Train split, after rules | same |
| `calibration-20270101/` | Phase-2 calibration gate — punkt/pysbd/spaCy/paragraph-only on **all four variants**, scored via the official scorer | `calibration-<tool>-<variant>.csv` (predictions), `calibration-<variant>.json` (report incl. deltas vs paper Table 4) |
| `omegat-baseline-20270101/` | OmegaT 6.1.1 default Arabic segmentation, PA dev | `calibration-omegat-PA.csv`, `calibration-omegat-PA.json` |
| `downstream-20270101/` | Phase-5 TM-retrieval evaluation (300 paragraphs, OPUS-100 ar-en) | `seg_downstream-PA.json` (protocol + 3 conditions + per-paragraph scores), `meta.json` |
| `stats-paired-PA.json` | Paired statistics v0.4.3 → v0.5.0 (PA dev) | Δ macro F1 +7.61, 95% CI [+4.37, +11.05], Wilcoxon p = 3.4e-4, per-doc outcome counts |
| `repro-20270101/` | Clean-room reproduction on released v0.4.4-rc1 | `predictions-*.csv` (fresh run), `official-*.json` (scorer confirms identical macro F1), `manifest.json`, `meta.json` |

## Reproduce anything

```bash
npm ci
npx tsx bench/araseg/test-harness.ts            # offline harness tests (33)
npx tsx scripts/test-segmentation.ts            # segmentation suite (95)
npx tsx bench/araseg/fetch-araseg.ts            # fetch + SHA-256-pin data (local only)
npx tsx bench/araseg/benchmark-araseg.ts --all --split dev --run-id <id>
python3 -m venv bench/araseg/.cache/venv
bench/araseg/.cache/venv/bin/pip install -r bench/araseg/python/requirements.txt
bench/araseg/.cache/venv/bin/python bench/araseg/python/run_official_eval.py --run <id> --split dev
```

Notes: the official scorer is pinned (commit `8f832c29`, SHA-256 in
`python/pin.json`) and runs unmodified behind a two-line environment shim
(`python/sitecustomize.py`) that forces `dtype={"Prediction": str}` — see
`python/ORGANIZER-BUG-REPORT.md`. Dataset files are fetched at run time and
checksum-pinned; they are **never committed** (CC-BY-SA-4.0, BAREC-derived
portions). Error dumps quote corpus context and stay local for the same
reason.
