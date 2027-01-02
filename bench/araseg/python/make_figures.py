#!/usr/bin/env python3
"""
Generate manuscript figures from the frozen run JSONs.

Outputs (bench/araseg/manuscript/figures/):
  fig-variants-before-after.png  — macro F1 by variant, v0.4.3 vs v0.5.0
  fig-boundary-classes.png       — PA boundary-class recall, before/after
  fig-genre-heatmap.png          — per-genre macro F1 (v0.5.0, all variants)
  fig-downstream.png             — downstream TM retrieval by condition

All figures use English labels (no Arabic font dependency). Regenerate
with the venv: venv/bin/python bench/araseg/python/make_figures.py
"""

import json
import os
from pathlib import Path

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402

BENCH = Path(__file__).resolve().parent.parent
RESULTS = BENCH / "results"
OUT = BENCH / "manuscript" / "figures"
OUT.mkdir(parents=True, exist_ok=True)

VARIANTS = ["PA", "NP", "NoPnx-PA", "NoPnx-NP"]
BEFORE_RUN = RESULTS / "run-20270101-v043-preopt"
AFTER_RUN = RESULTS / "run-20270101-v050-fix1-dev"


def intrinsic(run: Path, variant: str) -> dict:
    return json.loads((run / f"seg_intrinsic-{variant}.json").read_text())


# ── Fig 1: variant bars, before/after ──────────────────────────────
before = [intrinsic(BEFORE_RUN, v)["macro"]["f1"] * 100 for v in VARIANTS]
after = [intrinsic(AFTER_RUN, v)["macro"]["f1"] * 100 for v in VARIANTS]

fig, ax = plt.subplots(figsize=(7, 4.2))
x = range(len(VARIANTS))
w = 0.38
ax.bar([i - w / 2 for i in x], before, w, label="v0.4.3 (pre-optimization)", color="#9db4c0")
ax.bar([i + w / 2 for i in x], after, w, label="v0.5.0 (error-budget fixes)", color="#2b6777")
for i, (b, a) in enumerate(zip(before, after)):
    ax.text(i - w / 2, b + 1, f"{b:.1f}", ha="center", fontsize=9)
    ax.text(i + w / 2, a + 1, f"{a:.1f}", ha="center", fontsize=9, fontweight="bold")
ax.set_xticks(list(x))
ax.set_xticklabels(VARIANTS)
ax.set_ylabel("Macro F1 (dev, official scorer) [%]")
ax.set_title("RDAT Arabic sentence segmentation on AraSeg (dev)")
ax.set_ylim(0, 88)
ax.legend()
fig.tight_layout()
fig.savefig(OUT / "fig-variants-before-after.png", dpi=200)
plt.close(fig)

# ── Fig 2: boundary-class recall (PA), before/after ────────────────
classes = ["terminal", "paragraph", "punctuation", "word"]
cb = {k: v["recall"] * 100 for k, v in intrinsic(BEFORE_RUN, "PA")["boundaryClasses"].items()}
ca = {k: v["recall"] * 100 for k, v in intrinsic(AFTER_RUN, "PA")["boundaryClasses"].items()}
fig, ax = plt.subplots(figsize=(7, 4.2))
x = range(len(classes))
ax.bar([i - w / 2 for i in x], [cb[c] for c in classes], w, label="v0.4.3", color="#9db4c0")
ax.bar([i + w / 2 for i in x], [ca[c] for c in classes], w, label="v0.5.0", color="#2b6777")
for i, c in enumerate(classes):
    ax.text(i - w / 2, cb[c] + 1.5, f"{cb[c]:.1f}", ha="center", fontsize=9)
    ax.text(i + w / 2, ca[c] + 1.5, f"{ca[c]:.1f}", ha="center", fontsize=9, fontweight="bold")
ax.set_xticks(list(x))
ax.set_xticklabels(classes)
ax.set_ylabel("Boundary recall (PA dev) [%]")
ax.set_title("Recall by gold-boundary class — the word-based class is the remaining gap")
ax.set_ylim(0, 112)
ax.legend()
fig.tight_layout()
fig.savefig(OUT / "fig-boundary-classes.png", dpi=200)
plt.close(fig)

# ── Fig 3: genre heatmap (v0.5.0) ──────────────────────────────────
genres = sorted(intrinsic(AFTER_RUN, "PA")["perGenre"].keys())
matrix = [[intrinsic(AFTER_RUN, v)["perGenre"].get(g, {}).get("macroF1", 0) * 100 for v in VARIANTS] for g in genres]
fig, ax = plt.subplots(figsize=(7.2, 4.6))
im = ax.imshow(matrix, cmap="YlGnBu", aspect="auto", vmin=0, vmax=100)
ax.set_xticks(range(len(VARIANTS)))
ax.set_xticklabels(VARIANTS)
ax.set_yticks(range(len(genres)))
ax.set_yticklabels(genres)
for i in range(len(genres)):
    for j in range(len(VARIANTS)):
        val = matrix[i][j]
        ax.text(j, i, f"{val:.0f}", ha="center", va="center",
                color="white" if val > 55 else "#333", fontsize=9)
ax.set_title("Per-genre macro F1 (v0.5.0, dev)")
fig.colorbar(im, ax=ax, label="Macro F1 [%]")
fig.tight_layout()
fig.savefig(OUT / "fig-genre-heatmap.png", dpi=200)
plt.close(fig)

# ── Fig 4: downstream TM retrieval ────────────────────────────────
ds = json.loads((RESULTS / "downstream-20270101" / "seg_downstream-PA.json").read_text())
conds = ds["conditions"]
names = [c["condition"] for c in conds]
exact = [c["exactHitRate"] * 100 for c in conds]
usable = [c["usableRate"] * 100 for c in conds]
top1 = [c["meanTop1"] * 100 for c in conds]
fig, ax = plt.subplots(figsize=(7.2, 4.2))
x = range(len(names))
w2 = 0.26
ax.bar([i - w2 for i in x], exact, w2, label="Exact TM hits [%]", color="#2b6777")
ax.bar(list(x), usable, w2, label="Usable suggestions (τ=0.8) [%]", color="#52ab98")
ax.bar([i + w2 for i in x], top1, w2, label="Mean top-1 fuzzy score [%]", color="#c8d8e4")
for i in range(len(names)):
    ax.text(i - w2, exact[i] + 1.5, f"{exact[i]:.0f}", ha="center", fontsize=8)
    ax.text(i, usable[i] + 1.5, f"{usable[i]:.0f}", ha="center", fontsize=8)
    ax.text(i + w2, top1[i] + 1.5, f"{top1[i]:.0f}", ha="center", fontsize=8)
ax.set_xticks(list(x))
ax.set_xticklabels(names)
ax.set_ylabel("TM retrieval quality [%]")
ax.set_title("Downstream effect: TM retrieval vs segmentation condition (300 paragraphs)")
ax.set_ylim(0, 112)
ax.legend(fontsize=8)
fig.tight_layout()
fig.savefig(OUT / "fig-downstream.png", dpi=200)
plt.close(fig)

print("figures written to", OUT)
for f in sorted(os.listdir(OUT)):
    print("  ", f)
