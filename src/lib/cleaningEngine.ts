import type {
  CellDiff,
  CleaningActionType,
  CleaningPreviewResult,
  DataRow,
  ScalingResult,
  StatisticalScalingMethod,
} from '../types/studio';
import { mean, quantile, stdDev } from './profilingEngine';

function cloneRow(row: DataRow): DataRow {
  return { ...row };
}

function normalizeDateString(raw: string): string | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) return trimmed;

  // DD/MM/YYYY
  const frMatch = trimmed.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  if (frMatch) {
    const [, d, m, y] = frMatch;
    const candidate = `${y}-${m}-${d}`;
    if (!Number.isNaN(Date.parse(candidate))) return candidate;
  }

  // YYYY/MM/DD
  const slashIso = trimmed.match(/^(\d{4})\/(\d{2})\/(\d{2})$/);
  if (slashIso) {
    const [, y, m, d] = slashIso;
    const candidate = `${y}-${m}-${d}`;
    if (!Number.isNaN(Date.parse(candidate))) return candidate;
  }

  const parsed = Date.parse(trimmed);
  if (!Number.isNaN(parsed)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return null;
}

function parseNum(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const c = val.trim().replace(/\s+/g, '').replace(',', '.');
    if (c === '') return null;
    const n = Number(c);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

export function previewCleaningAction(
  rows: DataRow[],
  action: CleaningActionType,
  column?: string,
  params: Record<string, string | number | boolean> = {},
): CleaningPreviewResult {
  const diffs: CellDiff[] = [];
  let affectedRows = 0;
  let removedRows = 0;

  if (action === 'deduplicate') {
    const cols = column ? [column] : rows.length > 0 ? Object.keys(rows[0]) : [];
    const seen = new Set<string>();
    const kept: DataRow[] = [];
    rows.forEach((row, idx) => {
      const key = JSON.stringify(cols.map((c) => row[c] ?? null));
      if (seen.has(key)) {
        removedRows += 1;
        diffs.push({
          rowIndex: idx,
          column: cols[0] ?? 'ligne',
          before: 'Doublon conservé',
          after: 'Ligne supprimée',
        });
      } else {
        seen.add(key);
        kept.push(cloneRow(row));
      }
    });
    return {
      rows: kept,
      diffs,
      affectedRows: removedRows,
      affectedCells: removedRows,
      removedRows,
    };
  }

  if (action === 'filter_rows' && column) {
    const operator = String(params.operator ?? 'not_null');
    const targetVal = String(params.value ?? '');
    const kept: DataRow[] = [];
    rows.forEach((row, idx) => {
      const val = row[column];
      const str = val === null || val === undefined ? '' : String(val);
      let keep = true;
      if (operator === 'not_null') keep = val !== null && val !== undefined && str.trim() !== '';
      else if (operator === 'equals') keep = str.toLowerCase() === targetVal.toLowerCase();
      else if (operator === 'contains') keep = str.toLowerCase().includes(targetVal.toLowerCase());
      else if (operator === 'gt') {
        const n = parseNum(val);
        keep = n !== null && n > Number(targetVal);
      } else if (operator === 'lt') {
        const n = parseNum(val);
        keep = n !== null && n < Number(targetVal);
      }
      if (keep) kept.push(cloneRow(row));
      else {
        removedRows += 1;
        diffs.push({ rowIndex: idx, column, before: val, after: 'Filtrée' });
      }
    });
    return { rows: kept, diffs, affectedRows: removedRows, affectedCells: removedRows, removedRows };
  }

  if (action === 'rename_column' && column) {
    const newName = String(params.newName ?? '').trim();
    if (!newName || newName === column) {
      return { rows: rows.map(cloneRow), diffs: [], affectedRows: 0, affectedCells: 0, removedRows: 0 };
    }
    const nextRows = rows.map((row) => {
      const out: DataRow = {};
      Object.entries(row).forEach(([k, v]) => {
        out[k === column ? newName : k] = v;
      });
      return out;
    });
    diffs.push({ rowIndex: 0, column: `${column} → ${newName}`, before: column, after: newName });
    return { rows: nextRows, diffs, affectedRows: nextRows.length, affectedCells: nextRows.length, removedRows: 0 };
  }

  if (action === 'merge_columns') {
    const colA = String(params.colA ?? column ?? '');
    const colB = String(params.colB ?? '');
    const sep = String(params.separator ?? ' ');
    const targetName = String(params.targetName ?? `${colA}_${colB}`);
    if (!colA || !colB) {
      return { rows: rows.map(cloneRow), diffs: [], affectedRows: 0, affectedCells: 0, removedRows: 0 };
    }
    const nextRows = rows.map((row, idx) => {
      const out = cloneRow(row);
      const merged = [row[colA], row[colB]].filter((v) => v !== null && v !== undefined && String(v).trim() !== '').join(sep);
      out[targetName] = merged;
      if (idx < 25) diffs.push({ rowIndex: idx, column: targetName, before: null, after: merged });
      return out;
    });
    return { rows: nextRows, diffs, affectedRows: nextRows.length, affectedCells: nextRows.length, removedRows: 0 };
  }

  if (action === 'split_column' && column) {
    const sep = String(params.separator ?? ' ');
    const partA = String(params.partA ?? `${column}_1`);
    const partB = String(params.partB ?? `${column}_2`);
    const nextRows = rows.map((row, idx) => {
      const out = cloneRow(row);
      const raw = row[column] === null || row[column] === undefined ? '' : String(row[column]);
      const pieces = raw.split(sep);
      out[partA] = (pieces[0] ?? '').trim();
      out[partB] = pieces.slice(1).join(sep).trim();
      if (idx < 25) diffs.push({ rowIndex: idx, column: `${partA} / ${partB}`, before: raw, after: `${out[partA]} | ${out[partB]}` });
      return out;
    });
    return { rows: nextRows, diffs, affectedRows: nextRows.length, affectedCells: nextRows.length * 2, removedRows: 0 };
  }

  // Precompute stats for statistical fill/clamping if needed
  let colMean = 0;
  let colMedian = 0;
  let lowerFence = -Infinity;
  let upperFence = Infinity;

  if ((action === 'fill_missing' || action === 'clamp_outliers') && column) {
    const nums = rows.map((r) => parseNum(r[column])).filter((n): n is number => n !== null).sort((a, b) => a - b);
    if (nums.length > 0) {
      colMean = Number(mean(nums).toFixed(2));
      colMedian = Number(quantile(nums, 0.5).toFixed(2));
      const q1 = quantile(nums, 0.25);
      const q3 = quantile(nums, 0.75);
      const iqr = q3 - q1;
      lowerFence = Number((q1 - 1.5 * iqr).toFixed(2));
      upperFence = Number((q3 + 1.5 * iqr).toFixed(2));
    }
  }

  const targetCols = column ? [column] : rows.length > 0 ? Object.keys(rows[0]) : [];
  const nextRows = rows.map((row, rowIndex) => {
    const out = cloneRow(row);
    let rowChanged = false;

    for (const col of targetCols) {
      const before = out[col];
      let after = before;

      switch (action) {
        case 'trim_whitespace':
          if (typeof before === 'string') {
            after = before.replace(/\s+/g, ' ').trim();
          }
          break;
        case 'normalize_case': {
          if (typeof before === 'string') {
            const mode = String(params.mode ?? 'lower');
            const trimmed = before.trim();
            if (mode === 'lower') after = trimmed.toLowerCase();
            else if (mode === 'upper') after = trimmed.toUpperCase();
            else {
              after = trimmed
                .toLowerCase()
                .replace(/(^|\s|-)(\p{L})/gu, (match) => match.toUpperCase());
            }
          }
          break;
        }
        case 'fill_missing': {
          const isEmpty = before === null || before === undefined || (typeof before === 'string' && before.trim() === '');
          if (isEmpty) {
            const strategy = String(params.strategy ?? 'custom');
            if (strategy === 'mean') after = colMean;
            else if (strategy === 'median') after = colMedian;
            else after = params.value ?? 'Inconnu';
          }
          break;
        }
        case 'standardize_dates':
          if (typeof before === 'string' && before.trim() !== '') {
            const normalized = normalizeDateString(before);
            if (normalized) after = normalized;
          }
          break;
        case 'remove_invalid_chars':
          if (typeof before === 'string') {
            after = before.replace(/[^\p{L}\p{N}\s@._\-/,:+()]/gu, '').trim();
          }
          break;
        case 'cast_type': {
          const targetType = String(params.targetType ?? 'number');
          if (targetType === 'number') {
            const num = parseNum(before);
            if (num !== null) after = num;
          } else if (targetType === 'boolean') {
            const s = String(before ?? '').trim().toLowerCase();
            if (['true', '1', 'oui', 'yes'].includes(s)) after = true;
            else if (['false', '0', 'non', 'no'].includes(s)) after = false;
          } else if (targetType === 'string' && before !== null && before !== undefined) {
            after = String(before);
          }
          break;
        }
        case 'clamp_outliers': {
          const num = parseNum(before);
          if (num !== null) {
            if (num < lowerFence) after = lowerFence;
            else if (num > upperFence) after = upperFence;
          }
          break;
        }
        case 'custom_replace': {
          const search = String(params.search ?? '');
          const replace = String(params.replace ?? '');
          if (search && typeof before === 'string') {
            after = before.split(search).join(replace);
          }
          break;
        }
      }

      if (after !== before) {
        out[col] = after;
        rowChanged = true;
        diffs.push({ rowIndex, column: col, before, after });
      }
    }

    if (rowChanged) affectedRows += 1;
    return out;
  });

  return {
    rows: nextRows,
    diffs,
    affectedRows,
    affectedCells: diffs.length,
    removedRows: 0,
  };
}

export function computeStatisticalScaling(
  rows: DataRow[],
  column: string,
  method: StatisticalScalingMethod,
): ScalingResult | null {
  const entries = rows
    .map((row, idx) => ({ rowIndex: idx, val: parseNum(row[column]) }))
    .filter((e): e is { rowIndex: number; val: number } => e.val !== null);

  if (entries.length === 0) return null;
  const vals = entries.map((e) => e.val);
  const sorted = [...vals].sort((a, b) => a - b);
  const min = sorted[0];
  const max = sorted[sorted.length - 1];
  const avg = mean(vals);
  const sd = stdDev(vals, avg);
  const q1 = quantile(sorted, 0.25);
  const med = quantile(sorted, 0.5);
  const q3 = quantile(sorted, 0.75);
  const iqr = q3 - q1;
  const l2Norm = Math.sqrt(vals.reduce((acc, v) => acc + v * v, 0));

  let formula = '';
  let parameters: Record<string, number> = {};
  let transform: (x: number) => number;

  if (method === 'minmax') {
    formula = "x' = (x - min) / (max - min)";
    parameters = { min: Number(min.toFixed(4)), max: Number(max.toFixed(4)) };
    const range = max - min;
    transform = (x) => (range === 0 ? 0 : (x - min) / range);
  } else if (method === 'zscore') {
    formula = "z = (x - μ) / σ";
    parameters = { mu: Number(avg.toFixed(4)), sigma: Number(sd.toFixed(4)) };
    transform = (x) => (sd === 0 ? 0 : (x - avg) / sd);
  } else if (method === 'robust') {
    formula = "x' = (x - médiane) / IQR";
    parameters = {
      mediane: Number(med.toFixed(4)),
      q1: Number(q1.toFixed(4)),
      q3: Number(q3.toFixed(4)),
      iqr: Number(iqr.toFixed(4)),
    };
    transform = (x) => (iqr === 0 ? 0 : (x - med) / iqr);
  } else {
    formula = "x' = x / ||X||₂";
    parameters = { l2_norm: Number(l2Norm.toFixed(4)) };
    transform = (x) => (l2Norm === 0 ? 0 : x / l2Norm);
  }

  const samples = entries.map((e) => ({
    rowIndex: e.rowIndex,
    original: Number(e.val.toFixed(3)),
    normalized: Number(transform(e.val).toFixed(4)),
  }));
  const normVals = samples.map((s) => s.normalized);

  return {
    column,
    method,
    formula,
    parameters,
    samples,
    summary: {
      beforeMin: Number(min.toFixed(3)),
      beforeMax: Number(max.toFixed(3)),
      beforeMean: Number(avg.toFixed(3)),
      afterMin: Number(Math.min(...normVals).toFixed(4)),
      afterMax: Number(Math.max(...normVals).toFixed(4)),
      afterMean: Number(mean(normVals).toFixed(4)),
    },
  };
}
