export const MAX_CSV_BYTES = 10 * 1024 * 1024; // 10 MiB
export const MAX_CSV_CHANNELS = 8;

export type CsvImportResult =
  | {
      ok: true;
      channelNames: string[];
      timestamps: number[];
      channelBuffers: number[][];
      skippedRows: number;
    }
  | {
      ok: false;
      error: string;
    };

export function validateCsvFileSize(bytes: number, maxBytes = MAX_CSV_BYTES): { ok: true } | { ok: false; error: string } {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return { ok: false, error: "CSV file is empty." };
  }
  if (bytes > maxBytes) {
    const mb = (bytes / (1024 * 1024)).toFixed(1);
    const limitMb = (maxBytes / (1024 * 1024)).toFixed(0);
    return { ok: false, error: `CSV file is too large (${mb} MB). Maximum supported size is ${limitMb} MB.` };
  }
  return { ok: true };
}

/** Splits a single CSV row honoring RFC-4180 double-quoted fields and escaped quotes. */
export function splitCsvRow(line: string): string[] {
  const cols: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cols.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  cols.push(cur);
  return cols;
}

/**
 * Parses a telemetry CSV file (`timestamp_us,ch1,ch2,...`), rejecting empty files,
 * missing/incomplete columns, and non-finite (NaN / Infinity) values.
 */
export function parseTelemetryCsv(rawText: string): CsvImportResult {
  const trimmed = rawText.replace(/^\uFEFF/, "").trim();
  if (!trimmed) {
    return { ok: false, error: "CSV file is empty." };
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  if (lines.length < 2) {
    return { ok: false, error: "CSV must contain a header row and at least one data row." };
  }

  const headers = splitCsvRow(lines[0]).map((h) => h.trim());
  if (headers.length < 2 || headers.slice(0, 2).some((h) => h.length === 0)) {
    return { ok: false, error: "CSV header must include a timestamp column and at least one channel column." };
  }

  const chCount = Math.min(MAX_CSV_CHANNELS, headers.length - 1);
  const channelNames = headers.slice(1, 1 + chCount).map((h, i) => h || `CH${i + 1}`);
  const timestamps: number[] = [];
  const channelBuffers: number[][] = Array.from({ length: chCount }, () => []);
  let skippedRows = 0;

  for (let i = 1; i < lines.length; i++) {
    const cols = splitCsvRow(lines[i]);
    if (cols.length < 1 + chCount) {
      skippedRows++;
      continue;
    }

    const tsRaw = cols[0].trim();
    const ts = tsRaw === "" ? Number.NaN : Number(tsRaw);
    if (!Number.isFinite(ts)) {
      skippedRows++;
      continue;
    }

    const vals: number[] = new Array(chCount);
    let rowValid = true;
    for (let c = 0; c < chCount; c++) {
      const cell = cols[c + 1].trim();
      const v = cell === "" ? Number.NaN : Number(cell);
      if (!Number.isFinite(v)) {
        rowValid = false;
        break;
      }
      vals[c] = v;
    }

    if (!rowValid) {
      skippedRows++;
      continue;
    }

    timestamps.push(ts);
    for (let c = 0; c < chCount; c++) {
      channelBuffers[c].push(vals[c]);
    }
  }

  if (timestamps.length === 0) {
    return {
      ok: false,
      error: "No valid numeric rows found in CSV (check for incomplete columns or NaN values).",
    };
  }

  return { ok: true, channelNames, timestamps, channelBuffers, skippedRows };
}
