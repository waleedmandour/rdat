"""Editable figures for RDAT's AraSeg results.
Usage: python3 make_figures.py /path/to/rdat/bench/araseg/results
Measured values are read from the result files; 'paper' values are AraSeg Table 4."""
import json, sys, csv
from pathlib import Path
import matplotlib; matplotlib.use("Agg")
import matplotlib.pyplot as plt

R = Path(sys.argv[1]); OUT = Path(__file__).resolve().parent / "out"; OUT.mkdir(exist_ok=True)
J = lambda p: json.load(open(R / p, encoding="utf-8"))
BLUE, ORANGE, GREY, LIGHT, INK = "#2a78d6", "#eb6834", "#8a8a86", "#d6d5d0", "#222222"
plt.rcParams.update({"svg.fonttype": "none", "pdf.fonttype": 42, "font.family": "sans-serif",
    "font.sans-serif": ["Arial", "Liberation Sans", "DejaVu Sans"], "font.size": 8, "axes.edgecolor": "#999999",
    "axes.linewidth": .6, "axes.spines.top": False, "axes.spines.right": False, "text.color": INK,
    "axes.labelcolor": INK, "xtick.color": INK, "ytick.color": INK})
MM = 1 / 25.4; W = 174 * MM
rows = []
def log(fig, series, cat, val, src): rows.append([fig, series, cat, val, src])
def save(f, n):
    for e in ("svg", "pdf", "png"): f.savefig(OUT / f"{n}.{e}", dpi=300, bbox_inches="tight")
    plt.close(f)
def grid(a, axis="x"): a.grid(axis=axis, color="#e6e6e2", lw=.6); a.set_axisbelow(True)

V = ["PA", "NP", "NoPnx-PA", "NoPnx-NP"]
cal = {v: J(f"calibration-20270101/calibration-{v}.json")["results"] for v in V}
before = {v: J(f"run-20270101-v043-preopt/seg_intrinsic-{v}.json") for v in V}
after = {v: J(f"run-20270101-v050-fix1-dev/seg_intrinsic-{v}.json") for v in V}
omg = J("omegat-baseline-20270101/calibration-omegat-PA.json")["official"]["corrected"]
paper = {"SaT": [66.9, 60.9, 64.9, 52.5], "Parser": [94.7, 91.0, 83.2, 75.4], "CAMeLBERT": [95.6, 93.4, 88.3, 84.8]}
llm = {"GPT-4.1": 76.0, "GPT-5.5": 76.2, "Gemini-3.1-Pro": 76.8}

# Fig 1: PA comparison
items = [("Paragraph breaks only", cal["PA"]["para"]["macro_f1"], "m"), ("PySBD", cal["PA"]["pysbd"]["macro_f1"], "m"),
    ("OmegaT 6.1.1 (default rules)", omg["macro_f1"], "o"), ("NLTK Punkt", cal["PA"]["punkt"]["macro_f1"], "m"),
    ("spaCy sentencizer", cal["PA"]["spacy"]["macro_f1"], "m"), ("RDAT v0.4.3", before["PA"]["macro"]["f1"]*100, "b"),
    ("RDAT v0.4.4-rc1", after["PA"]["macro"]["f1"]*100, "r"), ("SaT*", 66.9, "p")] + [(k+"*", v, "p") for k, v in llm.items()] + \
    [("Parser*", 94.7, "p"), ("CAMeLBERT*", 95.6, "p")]
items.sort(key=lambda t: t[1])
f, a = plt.subplots(figsize=(W, 92*MM))
for i, (n, v, k) in enumerate(items):
    a.barh(i, v, height=.7, color={"m": GREY, "o": ORANGE, "b": "#93bdec", "r": BLUE, "p": "white"}[k],
           edgecolor=GREY if k == "p" else "none", hatch="////" if k == "p" else None, lw=.6)
    end = v
    if k in "br":
        ci = (before if k == "b" else after)["PA"]["macro"]["f1_bootstrap95"]
        lo, hi = ci["lower"]*100, ci["upper"]*100
        a.errorbar(v, i, xerr=[[v-lo], [hi-v]], color=INK, lw=.8, capsize=2); end = hi
    a.text(end+.8, i, f"{v:.1f}", va="center", fontsize=7.5, fontweight="bold" if k == "r" else None)
    log("fig1", n, "PA", round(v, 2), "AraSeg paper" if k == "p" else "repository run")
a.set_yticks(range(len(items)), [t[0] for t in items]); a.set_xlim(0, 105)
a.set_xlabel("Macro boundary F1, PA dev (222 documents)"); grid(a); a.tick_params(axis="y", length=0)
save(f, "fig1_pa_comparison")

# Fig 2: four conditions
sysn = ["Paragraph only", "NLTK Punkt", "PySBD", "spaCy", "OmegaT", "RDAT v0.4.3", "RDAT v0.4.4-rc1", "SaT*", "CAMeLBERT*"]
def val(s, i):
    v = V[i]
    if s in sysn[:4]: return cal[v][["para", "punkt", "pysbd", "spacy"][sysn.index(s)]]["macro_f1"]
    if s == "OmegaT": return omg["macro_f1"] if v == "PA" else None
    if s.startswith("RDAT"): return (before if "4.3" in s else after)[v]["macro"]["f1"]*100
    return paper[s[:-1]][i]
titles = ["PA\npunctuation + paragraphs", "NP\npunctuation only", "NoPnx-PA\nparagraphs only", "NoPnx-NP\nneither"]
f, ax = plt.subplots(1, 4, figsize=(W, 72*MM), sharey=True)
for i, a in enumerate(ax):
    for y, s in enumerate(sysn):
        v = val(s, i)
        if v is None: a.text(3, y, "not run", fontsize=6.5, color="#666666", va="center"); continue
        col = BLUE if s == "RDAT v0.4.4-rc1" else "#6da7e8" if s == "RDAT v0.4.3" else ORANGE if s == "OmegaT" else GREY
        a.hlines(y, 0, v, color=LIGHT, lw=1)
        a.plot(v, y, marker="D" if s.endswith("*") else "o", ms=5, mfc="white" if s.endswith("*") else col, mec=col, ls="")
        a.text(v+5, y, f"{v:.1f}", va="center", fontsize=6.5); log("fig2", s, V[i], round(v, 2), "AraSeg paper" if s.endswith("*") else "repository run")
    a.set_title(titles[i], fontsize=7.5); a.set_xlim(0, 118); a.set_xticks([0, 50, 100]); a.tick_params(axis="y", length=0)
ax[0].set_yticks(range(len(sysn)), sysn); ax[0].invert_yaxis(); f.supxlabel("Macro boundary F1 (dev split)", fontsize=8, y=-0.04)
save(f, "fig2_four_conditions")

# Fig 3: precision-recall (PA)
pts = [(n, cal["PA"][k]["official"]["corrected"]) for n, k in (("Paragraph only", "para"), ("NLTK Punkt", "punkt"), ("PySBD", "pysbd"), ("spaCy", "spacy"))]
pts += [("OmegaT", omg)] + [(n, {"macro_precision": d["PA"]["macro"]["precision"]*100, "macro_recall": d["PA"]["macro"]["recall"]*100}) for n, d in (("RDAT v0.4.3", before), ("RDAT v0.4.4-rc1", after))]
off = {"Paragraph only": (96, 40), "NLTK Punkt": (79, 54), "PySBD": (75, 66), "spaCy": (80, 73), "OmegaT": (74, 59), "RDAT v0.4.3": (95, 55), "RDAT v0.4.4-rc1": (96, 76)}
f, a = plt.subplots(figsize=(120*MM, 88*MM))
for n, d in pts:
    x, y = d["macro_recall"], d["macro_precision"]  # x=recall, y=precision
    col = BLUE if n == "RDAT v0.4.4-rc1" else "#6da7e8" if "4.3" in n else ORANGE if n == "OmegaT" else GREY
    m = "s" if n == "OmegaT" else "o"
    a.plot(x, y, m, ms=7, color=col, mec="white", mew=.8)
    log("fig3", n, "recall", round(x, 2), "repository run"); log("fig3", n, "precision", round(y, 2), "repository run")
lab = {"Paragraph only": (38, 97), "PySBD": (45, 82), "NLTK Punkt": (45, 87), "OmegaT": (74, 82), "spaCy": (50, 93), "RDAT v0.4.3": (52, 98), "RDAT v0.4.4-rc1": (73, 96)}
for n, d in pts:
    a.annotate(n, (d["macro_recall"], d["macro_precision"]), xytext=lab[n], fontsize=7.5, ha="center", va="center",
               arrowprops=dict(arrowstyle="-", color="#aaaaaa", lw=.5, shrinkB=4))
a.set_xlim(30, 80); a.set_ylim(75, 103); a.set_xlabel("Macro recall (%)"); a.set_ylabel("Macro precision (%)"); grid(a, "both")
save(f, "fig3_precision_recall")

def dumbbell(name, cats, b, c, labels, xlabel, h):
    f, a = plt.subplots(figsize=(W, h*MM))
    for y, k in enumerate(cats):
        a.plot([b[y], c[y]], [y, y], color=LIGHT, lw=2.5, zorder=1)
        a.plot(b[y], y, "o", ms=8, mfc="white", mec=GREY, mew=1.3, zorder=2); a.plot(c[y], y, "o", ms=5, color=BLUE, zorder=3)
        same = abs(c[y]-b[y]) < 2
        txt = f"{b[y]:.1f} → {c[y]:.1f}"
        a.text(103, y, txt, va="center", fontsize=7, fontweight="bold" if not same else None)
        log(name, "v0.4.3", k, round(b[y], 2), "repository run"); log(name, "v0.4.4-rc1", k, round(c[y], 2), "repository run")
    a.set_yticks(range(len(cats)), labels); a.invert_yaxis(); a.set_xlim(-3, 118); a.set_xticks(range(0, 101, 20)); a.set_xlabel(xlabel); grid(a)
    a.plot([], [], "o", mfc="white", mec=GREY, ls="", label="v0.4.3"); a.plot([], [], "o", color=BLUE, ls="", label="v0.4.4-rc1")
    a.legend(loc="lower center", bbox_to_anchor=(.45, 1), ncol=2, frameon=False); a.tick_params(axis="y", length=0)
    save(f, name)

bc = ["terminal", "paragraph", "punctuation", "word"]; bb, ba = before["PA"]["boundaryClasses"], after["PA"]["boundaryClasses"]
names = ["Document end", "Paragraph end", "Punctuation", "No punctuation (word)"]
dumbbell("fig4_boundary_recall", bc, [bb[k]["recall"]*100 for k in bc], [ba[k]["recall"]*100 for k in bc],
         [f"{n}\nn = {ba[k]['gold']:,}" for n, k in zip(names, bc)], "Recall (%), PA dev", 62)
g0, g1 = before["PA"]["perGenre"], after["PA"]["perGenre"]; gs = sorted(g1, key=lambda k: -g1[k]["macroF1"])
dumbbell("fig5_genre", gs, [g0[k]["macroF1"]*100 for k in gs], [g1[k]["macroF1"]*100 for k in gs],
         [f"{k} (n = {g1[k]['docs']})" for k in gs], "Macro F1, PA dev", 80)

# Fig 6: downstream
c = {x["condition"]: x for x in J("downstream-20270101/seg_downstream-PA.json")["conditions"]}
mets = [("Exact TM hits (%)", "exactHitRate", 100), ("Mean top-1\nfuzzy score", "meanTop1", 1), ("Usable matches\n(τ = 0.8, %)", "usableRate", 100), ("Split/merge fixes\nper paragraph (lower is better)", "meanFriction", 1)]
f, ax = plt.subplots(1, 4, figsize=(W, 60*MM), gridspec_kw={"wspace": .55})
for a, (t, k, m) in zip(ax, mets):
    vs = [c["paragraph-only"][k]*m, c["rdat-v0.5.0"][k]*m]
    a.bar([0, 1], vs, color=[GREY, BLUE], width=.65)
    top = {"exactHitRate": 100, "meanTop1": 1, "usableRate": 100, "meanFriction": 3.5}[k]; a.set_ylim(0, top)
    for x, v in enumerate(vs):
        a.text(x, v+top*.015, f"{v:.1f}" if m == 100 else f"{v:.2f}", ha="center", fontsize=7.5); log("fig6", ["paragraph-only", "RDAT v0.4.4-rc1"][x], k, round(v, 3), "repository run")
    a.set_xticks([0, 1], ["Paragraph\nonly", "RDAT\nv0.4.4-rc1"], fontsize=7); a.set_title(t, fontsize=7.5); grid(a, "y")
save(f, "fig6_downstream_tm")
with open(OUT / "figure_data.csv", "w", newline="", encoding="utf-8") as fh:
    w = csv.writer(fh); w.writerow(["figure", "series", "category", "value", "source"]); w.writerows(rows)
