import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';
import type { DataRow } from '../types/studio';

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export function formatNumber(value: number, decimals = 0): string {
  return new Intl.NumberFormat('fr-FR', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  }).format(value);
}

export function formatPercent(value: number, decimals = 1): string {
  return `${formatNumber(value, decimals)} %`;
}

export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r;]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function rowsToCsv(rows: DataRow[], columns?: string[]): string {
  if (rows.length === 0) return '';
  const cols = columns ?? Object.keys(rows[0]);
  const header = cols.map(escapeCsvCell).join(',');
  const lines = rows.map((row) => cols.map((col) => escapeCsvCell(row[col])).join(','));
  return [header, ...lines].join('\n');
}

export function rowsToSqlInserts(tableName: string, rows: DataRow[]): string {
  if (rows.length === 0) return `-- Aucune ligne à exporter pour ${tableName}\n`;
  const safeTable = tableName.replace(/[^a-zA-Z0-9_]/g, '_');
  const cols = Object.keys(rows[0]);
  const colList = cols.map((c) => `"${c.replace(/"/g, '""')}"`).join(', ');
  const statements = rows.map((row) => {
    const vals = cols.map((c) => {
      const v = row[c];
      if (v === null || v === undefined || v === '') return 'NULL';
      if (typeof v === 'number' && Number.isFinite(v)) return String(v);
      if (typeof v === 'boolean') return v ? 'TRUE' : 'FALSE';
      return `'${String(v).replace(/'/g, "''")}'`;
    });
    return `INSERT INTO "${safeTable}" (${colList}) VALUES (${vals.join(', ')});`;
  });
  return statements.join('\n');
}

export function triggerFileDownload(content: string, filename: string, mimeType = 'text/plain;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}

export function toPascalCase(name: string): string {
  const cleaned = name
    .replace(/[^a-zA-Z0-9_ ]+/g, ' ')
    .split(/[_\s]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1).toLowerCase())
    .join('');
  return cleaned || 'Model';
}

export function toCamelCase(name: string): string {
  const pascal = toPascalCase(name);
  return pascal.charAt(0).toLowerCase() + pascal.slice(1);
}

export function toSnakeCase(name: string): string {
  return name
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase() || 'field';
}

export function safeId(prefix: string): string {
  return `${prefix}_${Math.random().toString(36).slice(2, 9)}`;
}
