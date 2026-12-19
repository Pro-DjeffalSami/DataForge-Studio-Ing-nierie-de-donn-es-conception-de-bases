import type {
  CategoryFrequency,
  ColumnProfile,
  CorrelationPair,
  DataRow,
  DatasetProfile,
  DetectedColumnKind,
  HistogramBin,
} from '../types/studio';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const DATE_RE = /^(\d{4}-\d{2}-\d{2}|\d{2}\/\d{2}\/\d{4}|\d{4}\/\d{2}\/\d{2})/;
const URL_RE = /^https?:\/\/[^\s/$.?#].[^\s]*$/i;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

function isNullish(val: unknown): boolean {
  return val === null || val === undefined;
}

function isEmptyString(val: unknown): boolean {
  return typeof val === 'string' && val.trim() === '';
}

function parseNumeric(val: unknown): number | null {
  if (typeof val === 'number' && Number.isFinite(val)) return val;
  if (typeof val === 'string') {
    const cleaned = val.trim().replace(/\s+/g, '').replace(',', '.');
    if (cleaned === '') return null;
    const num = Number(cleaned);
    if (Number.isFinite(num)) return num;
  }
  return null;
}

export function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return 0;
  const pos = (sorted.length - 1) * q;
  const base = Math.floor(pos);
  const rest = pos - base;
  if (sorted[base + 1] !== undefined) {
    return sorted[base] + rest * (sorted[base + 1] - sorted[base]);
  }
  return sorted[base];
}

export function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((acc, v) => acc + v, 0) / values.length;
}

export function stdDev(values: number[], avg?: number): number {
  if (values.length <= 1) return 0;
  const m = avg ?? mean(values);
  const variance = values.reduce((acc, v) => acc + (v - m) ** 2, 0) / (values.length - 1);
  return Math.sqrt(variance);
}

export function pearsonCorrelation(xs: number[], ys: number[]): number | null {
  if (xs.length !== ys.length || xs.length < 3) return null;
  const mx = mean(xs);
  const my = mean(ys);
  let num = 0;
  let dx = 0;
  let dy = 0;
  for (let i = 0; i < xs.length; i++) {
    const a = xs[i] - mx;
    const b = ys[i] - my;
    num += a * b;
    dx += a * a;
    dy += b * b;
  }
  const denom = Math.sqrt(dx * dy);
  if (denom === 0) return null;
  return Number((num / denom).toFixed(3));
}

function buildHistogram(values: number[], binsCount = 8): HistogramBin[] {
  if (values.length === 0) return [];
  const min = Math.min(...values);
  const max = Math.max(...values);
  if (min === max) {
    return [{ label: `${min.toFixed(1)}`, count: values.length, start: min, end: max }];
  }
  const width = (max - min) / binsCount;
  const bins: HistogramBin[] = Array.from({ length: binsCount }, (_, idx) => {
    const start = min + idx * width;
    const end = idx === binsCount - 1 ? max : start + width;
    return {
      label: `${start.toFixed(0)}–${end.toFixed(0)}`,
      count: 0,
      start,
      end,
    };
  });
  for (const v of values) {
    const rawIdx = Math.floor((v - min) / width);
    const idx = Math.min(Math.max(rawIdx, 0), binsCount - 1);
    bins[idx].count += 1;
  }
  return bins;
}

function detectColumnKind(colName: string, nonEmptyValues: unknown[]): DetectedColumnKind {
  if (nonEmptyValues.length === 0) return 'text';
  if (/email|mail/i.test(colName)) return 'email';
  if (/url|website|link/i.test(colName)) return 'url';
  if (/uuid|guid/i.test(colName)) return 'uuid';

  const sample = nonEmptyValues.slice(0, 80);
  const numCount = sample.filter((v) => parseNumeric(v) !== null).length;
  const boolCount = sample.filter(
    (v) => typeof v === 'boolean' || ['true', 'false', 'oui', 'non', '0', '1'].includes(String(v).trim().toLowerCase()),
  ).length;
  const emailCount = sample.filter((v) => EMAIL_RE.test(String(v).trim())).length;
  const dateCount = sample.filter((v) => DATE_RE.test(String(v).trim())).length;
  const urlCount = sample.filter((v) => URL_RE.test(String(v).trim())).length;
  const uuidCount = sample.filter((v) => UUID_RE.test(String(v).trim())).length;

  const threshold = sample.length * 0.65;
  if (emailCount >= threshold) return 'email';
  if (uuidCount >= threshold) return 'uuid';
  if (urlCount >= threshold) return 'url';
  if (dateCount >= threshold || (/date|_at$|created|updated/i.test(colName) && dateCount >= sample.length * 0.4)) {
    return 'date';
  }
  if (boolCount >= sample.length * 0.9 && numCount < sample.length * 0.9) return 'boolean';
  if (numCount >= threshold) return 'numeric';

  const uniqueRatio = new Set(nonEmptyValues.map((v) => String(v).trim().toLowerCase())).size / nonEmptyValues.length;
  return uniqueRatio <= 0.5 ? 'categorical' : 'text';
}

export function profileDataset(datasetId: string, datasetName: string, rows: DataRow[]): DatasetProfile {
  const rowCount = rows.length;
  const columnNames = Array.from(
    rows.reduce((set, row) => {
      Object.keys(row).forEach((k) => set.add(k));
      return set;
    }, new Set<string>()),
  );

  // Detect exact duplicate rows (excluding internal row index)
  const seenRows = new Set<string>();
  const duplicateRowIndices: number[] = [];
  rows.forEach((row, idx) => {
    const fingerprint = JSON.stringify(columnNames.map((c) => (row[c] ?? null)));
    if (seenRows.has(fingerprint)) {
      duplicateRowIndices.push(idx);
    } else {
      seenRows.add(fingerprint);
    }
  });

  const columns: ColumnProfile[] = columnNames.map((colName) => {
    let nullCount = 0;
    let emptyCount = 0;
    let leadingTrailingSpaceCount = 0;
    const nonEmpty: unknown[] = [];
    const frequency = new Map<string, number>();
    const caseVariants = new Map<string, Set<string>>();

    for (const row of rows) {
      const val = row[colName];
      if (isNullish(val)) {
        nullCount += 1;
        continue;
      }
      if (isEmptyString(val)) {
        emptyCount += 1;
        continue;
      }
      if (typeof val === 'string' && val !== val.trim()) {
        leadingTrailingSpaceCount += 1;
      }
      nonEmpty.push(val);
      const key = String(val).trim();
      frequency.set(key, (frequency.get(key) ?? 0) + 1);
      const lower = key.toLowerCase();
      if (!caseVariants.has(lower)) caseVariants.set(lower, new Set());
      caseVariants.get(lower)!.add(key);
    }

    const detectedKind = detectColumnKind(colName, nonEmpty);
    const invalidExamples: string[] = [];
    let invalidCount = 0;
    const numericValues: number[] = [];

    for (const val of nonEmpty) {
      const str = String(val).trim();
      let isValid = true;
      if (detectedKind === 'email') isValid = EMAIL_RE.test(str);
      else if (detectedKind === 'url') isValid = URL_RE.test(str);
      else if (detectedKind === 'uuid') isValid = UUID_RE.test(str);
      else if (detectedKind === 'date') isValid = /^\d{4}-\d{2}-\d{2}/.test(str) && !Number.isNaN(Date.parse(str));
      else if (detectedKind === 'numeric') {
        const parsed = parseNumeric(val);
        if (parsed === null) isValid = false;
        else numericValues.push(parsed);
      }

      if (!isValid) {
        invalidCount += 1;
        if (invalidExamples.length < 4 && !invalidExamples.includes(str)) {
          invalidExamples.push(str);
        }
      }
    }

    const validCount = nonEmpty.length - invalidCount;
    const uniqueCount = frequency.size;
    const cardinalityRatio = nonEmpty.length > 0 ? Number((uniqueCount / nonEmpty.length).toFixed(3)) : 0;
    const completenessPercent = rowCount > 0 ? Number((((rowCount - nullCount - emptyCount) / rowCount) * 100).toFixed(1)) : 100;
    const validityPercent = nonEmpty.length > 0 ? Number(((validCount / nonEmpty.length) * 100).toFixed(1)) : 100;

    let inconsistentCaseCount = 0;
    caseVariants.forEach((variants) => {
      if (variants.size > 1) inconsistentCaseCount += variants.size - 1;
    });

    let stats: ColumnProfile['stats'];
    let histogram: HistogramBin[] | undefined;
    let outlierCount = 0;
    let outlierValues: number[] = [];

    if (detectedKind === 'numeric' && numericValues.length > 0) {
      const sorted = [...numericValues].sort((a, b) => a - b);
      const q1 = quantile(sorted, 0.25);
      const median = quantile(sorted, 0.5);
      const q3 = quantile(sorted, 0.75);
      const iqr = q3 - q1;
      const lowerFence = q1 - 1.5 * iqr;
      const upperFence = q3 + 1.5 * iqr;
      const avg = mean(numericValues);
      const sd = stdDev(numericValues, avg);

      outlierValues = sorted.filter((v) => v < lowerFence || v > upperFence);
      outlierCount = outlierValues.length;
      stats = {
        min: Number(sorted[0].toFixed(2)),
        max: Number(sorted[sorted.length - 1].toFixed(2)),
        mean: Number(avg.toFixed(2)),
        median: Number(median.toFixed(2)),
        stdDev: Number(sd.toFixed(2)),
        q1: Number(q1.toFixed(2)),
        q3: Number(q3.toFixed(2)),
        iqr: Number(iqr.toFixed(2)),
      };
      histogram = buildHistogram(numericValues, 8);
    }

    const topCategories: CategoryFrequency[] = Array.from(frequency.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([value, count]) => ({
        value,
        count,
        percent: nonEmpty.length > 0 ? Number(((count / nonEmpty.length) * 100).toFixed(1)) : 0,
      }));

    return {
      name: colName,
      detectedKind,
      totalCount: rowCount,
      nullCount,
      emptyCount,
      validCount,
      uniqueCount,
      cardinalityRatio,
      completenessPercent,
      validityPercent,
      invalidExamples,
      outlierCount,
      outlierValues: outlierValues.slice(0, 6),
      inconsistentCaseCount,
      leadingTrailingSpaceCount,
      stats,
      histogram,
      topCategories,
    };
  });

  // Pairwise Pearson correlations between numeric columns
  const numericCols = columns.filter((c) => c.detectedKind === 'numeric').map((c) => c.name);
  const correlations: CorrelationPair[] = [];
  for (let i = 0; i < numericCols.length; i++) {
    for (let j = i + 1; j < numericCols.length; j++) {
      const xs: number[] = [];
      const ys: number[] = [];
      for (const row of rows) {
        const x = parseNumeric(row[numericCols[i]]);
        const y = parseNumeric(row[numericCols[j]]);
        if (x !== null && y !== null) {
          xs.push(x);
          ys.push(y);
        }
      }
      const r = pearsonCorrelation(xs, ys);
      if (r !== null) {
        correlations.push({ x: numericCols[i], y: numericCols[j], r });
      }
    }
  }

  // Quality scores with explicit formulas
  const totalCells = rowCount * Math.max(columnNames.length, 1);
  const missingCells = columns.reduce((acc, c) => acc + c.nullCount + c.emptyCount, 0);
  const completeness = totalCells > 0 ? Number((((totalCells - missingCells) / totalCells) * 100).toFixed(1)) : 100;
  const uniqueness = rowCount > 0 ? Number((((rowCount - duplicateRowIndices.length) / rowCount) * 100).toFixed(1)) : 100;
  const validity =
    columns.length > 0
      ? Number((columns.reduce((acc, c) => acc + c.validityPercent, 0) / columns.length).toFixed(1))
      : 100;

  const formattingIssues = columns.reduce(
    (acc, c) => acc + c.inconsistentCaseCount + c.leadingTrailingSpaceCount,
    0,
  );
  const consistency =
    totalCells > 0
      ? Number(Math.max(0, 100 - (formattingIssues / Math.max(rowCount, 1)) * 18).toFixed(1))
      : 100;

  const overall = Number(
    (completeness * 0.3 + uniqueness * 0.25 + validity * 0.3 + consistency * 0.15).toFixed(1),
  );

  return {
    datasetId,
    datasetName,
    rowCount,
    columnCount: columnNames.length,
    duplicateRowCount: duplicateRowIndices.length,
    duplicateRowIndices,
    columns,
    correlations,
    quality: {
      overall,
      completeness,
      uniqueness,
      validity,
      consistency,
      accuracyNote:
        "L'exactitude métier externe (vérité terrain) ne peut pas être mesurée automatiquement sans référentiel tiers vérifié.",
    },
    generatedAt: new Date().toISOString(),
  };
}
