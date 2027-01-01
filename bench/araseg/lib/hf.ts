/**
 * AraSeg benchmark — HuggingFace datasets-server paging fetch.
 *
 * Data discipline (ported from CorpusMind):
 *   - Data is FETCHED at benchmark time and written to bench/araseg/data/
 *     as JSONL with SHA-256 checksums; it is NEVER committed to this
 *     repository (CC-BY-SA-4.0 with BAREC-derived portions — see
 *     bench/araseg/README.md for the license notes).
 *   - The `--local` mode reads only the pinned JSONL snapshots, so CI
 *     never touches the network.
 */

import { HF_ROWS_ENDPOINT } from "./types";
import type { AraSegRow } from "./types";

interface RowsResponse {
  rows?: Array<{ row: AraSegRow & Record<string, unknown> }>;
  num_rows_total?: number;
}

/** Fetch one dataset/config/split through the datasets-server /rows API. */
export async function fetchSplit(
  dataset: string,
  config: string,
  split: string
): Promise<AraSegRow[]> {
  const all: AraSegRow[] = [];
  const pageSize = 100;
  let offset = 0;
  for (;;) {
    const url = `${HF_ROWS_ENDPOINT}?dataset=${encodeURIComponent(dataset)}&config=${encodeURIComponent(config)}&split=${encodeURIComponent(split)}&offset=${offset}&length=${pageSize}`;
    const resp = await fetch(url);
    if (!resp.ok) {
      throw new Error(`HTTP ${resp.status} fetching ${dataset}/${config}/${split} at offset ${offset}`);
    }
    const data = (await resp.json()) as RowsResponse;
    const rows = data.rows ?? [];
    for (const r of rows) {
      all.push({
        doc_id: String(r.row.doc_id),
        tokens: r.row.tokens as string[],
        labels: r.row.labels as number[],
        text: String(r.row.text),
        label_str: String(r.row.label_str ?? ""),
      });
    }
    if (rows.length < pageSize) break;
    offset += pageSize;
  }
  return all;
}
