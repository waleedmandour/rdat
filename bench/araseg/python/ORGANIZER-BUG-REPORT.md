# Bug report draft — AraSeg shared task `scripts/eval.py`

**Status:** drafted, not yet sent. Confirm against the live upstream file before
sending (upstream may have fixed it since pin `8f832c2947d09301d842f85255cf8844f3f28b07`).
Suggested destination: a GitHub issue on `mbzuai-nlp/araseg-shared-task-2026`
or email to araseg26.organizers@aramlab.ai.

---

## Summary

`scripts/eval.py` prints the macro-averaged precision and recall under
swapped labels: the line labelled `Precision` prints `macro_recall`, and the
line labelled `Recall` prints `macro_precision`. The `F1` value is unaffected
(precision and recall are computed and macro-averaged correctly; only the
printed labels are crossed).

## Evidence (commit 8f832c2947d09301d842f85255cf8844f3f28b07)

`scripts/eval.py`, lines 86–93:

```python
metrics = {
    "macro_precision": metrics["macro_precision"].item(),
    "macro_recall": metrics["macro_recall"].item(),
    "macro_f1": metrics["macro_f1"].item()
}
print(f'Precision: {metrics["macro_recall"]*100:.4}')
print(f'Recall:    {metrics["macro_precision"]*100:.4}')
print(f'F1:        {metrics["macro_f1"]*100:.4}')
```

Lines 91–92 index `macro_recall` under the `Precision:` label and
`macro_precision` under the `Recall:` label.

## Impact

- `F1` (the headline shared-task metric) is unaffected.
- Any participant reading precision/recall separately from the printed
  output reads them swapped. This matters for error analysis: the two
  failure modes (over- vs under-segmentation) are only distinguishable
  when P and R are read correctly.

## Suggested fix

```python
print(f'Precision: {metrics["macro_precision"]*100:.4}')
print(f'Recall:    {metrics["macro_recall"]*100:.4}')
```

## Secondary issue: `load_predictions` needs `dtype=str` (crashes / corrupts under pandas ≥ 3)

`load_predictions` reads the prediction CSV without an explicit dtype:

```python
df = pd.read_csv(prediction_file_path, header=0)
```

Under pandas 3.x, a `Prediction` column of all-numeric strings is inferred
as `int64`. Two consequences:

1. If every prediction string fits in an int64 (< 19 digits), values parse
   fine but leading zeros are dropped — a prediction string of all zeros
   becomes the integer `0` and `int(char)` then raises
   `TypeError: 'int' object is not iterable` (scorer crash).
2. If some strings are longer than 19 digits, the C parser overflow-wraps
   them into int64 (observed with pandas 3.1.2: an 18,606-digit binary
   string silently became a wrapped int64), silently corrupting the
   metric — no error is raised.

Observed on the NoPnx-NP task, where most documents receive few predicted
boundaries. Workaround we use (official script unmodified): pin
`pandas<3` in the evaluation environment. Robust fix upstream:

```python
df = pd.read_csv(prediction_file_path, header=0, dtype={"Prediction": str})
```

## Empirical demonstration

With all-ones predictions over the dev split (every token boundary
predicted): true recall = 1.0 and true precision = mean(gold length /
document length) — small. The scorer prints the ≈100 value under
`Precision:`, confirming the swap.
