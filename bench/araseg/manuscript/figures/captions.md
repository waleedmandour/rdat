# Figure captions

**Fig. 1** Sentence-boundary macro F1 on the AraSeg PA development split (222 documents). Whiskers show 95% bootstrap confidence intervals, available here for RDAT only; no significance test against other systems is claimed. Hatched bars (* ) are values reported in the AraSeg paper, not re-run in this study. RDAT v0.4.3 = rules before the error-budget fixes; RDAT v0.4.4-rc1 = the fixed rule set shipped in the v0.4.4-rc1 pre-release (internally codenamed v050-fix1 during development).

**Fig. 2** Macro F1 under the four AraSeg conditions. OmegaT was evaluated on PA only, with its default Arabic segmentation and no custom SRX rules; no significance test against RDAT is claimed. Hatched bars (* ) are values reported in the AraSeg paper.

**Fig. 3** Macro precision and recall on PA dev for the systems run in this study. Both axes are truncated. Because macro P, R, and F1 are each averaged per document, the plotted P/R pairs do not reconcile with the F1 values through the pooled harmonic-mean formula.

**Fig. 4** Recall by boundary type on PA dev, before (v0.4.3) and after (v0.4.4-rc1) the rule changes. The word-based class (no punctuation) is unchanged at 0% — the known ceiling of deterministic rules.

**Fig. 5** Macro F1 by genre on PA dev. n is the number of documents; Poetry (n = 3) and Politics (n = 1) are too small to support conclusions.

**Fig. 6** Translation-memory retrieval on 300 synthetic four-sentence paragraphs built from OPUS-100 Arabic-English pairs. Gold segmentation, by construction, gives 100% exact and usable matches and no fixes. Read the exact-hit and fuzzy-score panels as the substantive effect; the split/merge-fix panel barely moves (3.00 → 2.93) and should not be read as an editing-effort reduction.
