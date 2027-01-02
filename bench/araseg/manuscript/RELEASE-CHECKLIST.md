# Release & submission checklist (v0.4.4-rc1 / SoftwareX)

## 1. Merge and tag
- [ ] Review + merge PR #9 (`bench/araseg-full` → `main`) — CI must be green
- [ ] Tag `v0.4.4-rc1` on main after merge (release.yml builds installers automatically)
- [ ] Verify release artifacts (exe/dmg/deb/rpm/AppImage/PWA zip)

## 2. Zenodo archival — DONE 2027-01-02
- [x] Zenodo record minted: **DOI [10.5281/zenodo.21256765](https://doi.org/10.5281/zenodo.21256765)** (resolves via doi.org)
- [x] Recorded in the repo README (badge + Citation section) and in `bench/araseg/README.md`
- [ ] Confirm the Zenodo record's metadata lists version v0.4.4-rc1, license MIT, and includes `bench/araseg/README.md` + frozen results in the deposit
- [ ] Record the DOI in the manuscript metadata block (draft maintained outside the repo)

## 3. Organizer bug report (eval.py)
- [ ] Verify the upstream scorer is unchanged at the pin commit (8f832c29); if fixed upstream, update `python/pin.json` + rerun the gate
- [ ] Submit `bench/araseg/python/ORGANIZER-BUG-REPORT.md` as a GitHub issue on `mbzuai-nlp/araseg-shared-task-2026` (or email araseg26.organizers@aramlab.ai)
- [ ] Optionally request gated **test-split** access for one final comparable run

## 4. Manuscript
- [ ] Fill author placeholders in `SOFTWAREX-DRAFT.md` (names, ORCID, contact, RDAT expansion)
- [ ] Count + trim to ≤3,000 words; convert to the Elsevier LaTeX/Word template
- [ ] Re-verify the current SoftwareX author guide (word limit, metadata fields) — the guide is behind bot-walls; verify manually in a browser
- [ ] Graphical abstract: `manuscript/figures/fig-variants-before-after.png` (or a composed variant)
- [ ] Final read of Tables 1–6 against the frozen runs (numbers must match `manifest.json`-hashed artifacts)
- [ ] Decide venue: SoftwareX (tool-centric) vs LRE/NLE (benchmark-heavy) — decision point per plan §6

## 5. Reproducibility statement (for the paper's evaluation paragraph)
- Official scorer pinned: commit 8f832c29, sha256 in `bench/araseg/python/pin.json`
- Data: fetched at run time, SHA-256-pinned in `bench/araseg/data/SHA256SUMS.txt`; never redistributed
- Frozen runs: `bench/araseg/results/` with `manifest.json` (sha256 of every artifact) + `meta.json` (git SHA, rule-file hashes)
- Gate: calibration reproduction within 0.5 macro F1 of the published baselines

## 6. Environment notes (one-time setup, already validated)
```bash
npm ci
npx tsx bench/araseg/test-harness.ts          # offline harness tests
npx tsx bench/araseg/fetch-araseg.ts          # pin data (dev × 4 variants)
npx tsx bench/araseg/benchmark-araseg.ts --all --split dev --run-id <id>
python3 -m venv bench/araseg/.cache/venv
bench/araseg/.cache/venv/bin/pip install -r bench/araseg/python/requirements.txt
bench/araseg/.cache/venv/bin/python bench/araseg/python/run_official_eval.py --run <id> --split dev
```
