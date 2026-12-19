import type {
  ColumnDataType,
  SchemaColumn,
  SchemaIndex,
  SchemaRelation,
  SchemaTable,
} from '../types/studio';
import { computeSmartErdLayout, toSnakeCase } from './schemaToolkit';
import { safeId } from './utils';

export interface ParsedSchemaResult {
  ok: boolean;
  tables: SchemaTable[];
  relations: SchemaRelation[];
  warnings: string[];
  error?: string;
}

function stripSqlComments(sql: string): string {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ');
}

function stripPrismaComments(code: string): string {
  return code
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/\/\/[^\n]*/g, ' ');
}

function cleanIdent(raw: string): string {
  const parts = raw.trim().split('.');
  const last = parts[parts.length - 1] ?? raw;
  return last.replace(/^[`"[]+|[`"\]]+$/g, '').trim();
}

function splitTopLevelCommas(input: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let inSingle = false;
  let inDouble = false;
  let start = 0;
  for (let i = 0; i < input.length; i++) {
    const ch = input[i];
    if (ch === "'" && !inDouble) inSingle = !inSingle;
    else if (ch === '"' && !inSingle) inDouble = !inDouble;
    else if (!inSingle && !inDouble) {
      if (ch === '(') depth++;
      else if (ch === ')' && depth > 0) depth--;
      else if (ch === ',' && depth === 0) {
        out.push(input.slice(start, i).trim());
        start = i + 1;
      }
    }
  }
  const tail = input.slice(start).trim();
  if (tail) out.push(tail);
  return out;
}

function normalizeOnDelete(raw?: string): 'CASCADE' | 'SET NULL' | 'RESTRICT' {
  const norm = (raw ?? '').toLowerCase().replace(/\s+/g, '');
  if (norm === 'cascade') return 'CASCADE';
  if (norm === 'setnull') return 'SET NULL';
  return 'RESTRICT';
}

function mapPrismaType(prismaType: string): ColumnDataType | null {
  switch (prismaType.trim()) {
    case 'Int':
      return 'int';
    case 'BigInt':
      return 'bigint';
    case 'Decimal':
      return 'decimal';
    case 'Float':
      return 'float';
    case 'String':
      return 'string';
    case 'Boolean':
      return 'boolean';
    case 'DateTime':
      return 'datetime';
    case 'Json':
      return 'json';
    case 'Bytes':
      return 'text';
    default:
      return null;
  }
}

function mapSqlType(rawType: string): { type: ColumnDataType; isAutoIncrement: boolean } {
  const upper = rawType.trim().toUpperCase();
  const base = upper.split('(')[0].trim();
  if (base === 'BIGSERIAL') return { type: 'bigint', isAutoIncrement: true };
  if (base === 'SERIAL' || base === 'SMALLSERIAL') return { type: 'int', isAutoIncrement: true };
  if (base === 'BIGINT' || base === 'INT8') return { type: 'bigint', isAutoIncrement: false };
  if (base === 'INT' || base === 'INTEGER' || base === 'SMALLINT' || base === 'TINYINT' || base === 'INT4' || base === 'INT2') {
    return { type: 'int', isAutoIncrement: false };
  }
  if (base === 'DECIMAL' || base === 'NUMERIC' || base === 'MONEY') return { type: 'decimal', isAutoIncrement: false };
  if (base === 'FLOAT' || base === 'DOUBLE' || base === 'REAL' || base === 'FLOAT4' || base === 'FLOAT8') {
    return { type: 'float', isAutoIncrement: false };
  }
  if (base === 'BOOLEAN' || base === 'BOOL' || base === 'BIT') return { type: 'boolean', isAutoIncrement: false };
  if (base === 'DATE') return { type: 'date', isAutoIncrement: false };
  if (base === 'DATETIME' || base === 'DATETIME2' || base === 'TIMESTAMP' || base === 'TIMESTAMPTZ') {
    return { type: 'datetime', isAutoIncrement: false };
  }
  if (base === 'UUID' || base === 'UNIQUEIDENTIFIER') return { type: 'uuid', isAutoIncrement: false };
  if (base === 'JSON' || base === 'JSONB') return { type: 'json', isAutoIncrement: false };
  if (base === 'TEXT' || base === 'LONGTEXT' || base === 'MEDIUMTEXT') return { type: 'text', isAutoIncrement: false };
  return { type: 'string', isAutoIncrement: false };
}

function reuseTableMeta(
  tableName: string,
  existingTables: SchemaTable[],
  fallbackIdx: number,
): { id: string; position: { x: number; y: number }; description?: string; estimatedRows?: number; hadExisting: boolean } {
  const existing = existingTables.find((t) => t.name.toLowerCase() === tableName.toLowerCase());
  if (existing) {
    return {
      id: existing.id,
      position: { ...existing.position },
      description: existing.description,
      estimatedRows: existing.estimatedRows,
      hadExisting: true,
    };
  }
  return {
    id: safeId('tbl'),
    position: {
      x: 60 + (fallbackIdx % 3) * 320,
      y: 60 + Math.floor(fallbackIdx / 3) * 290,
    },
    hadExisting: false,
  };
}

/**
 * Parses a Prisma schema into DataForge ERD tables and relations while
 * preserving coordinates of existing tables for smooth live editing.
 */
export function parsePrismaToSchema(
  code: string,
  existingTables: SchemaTable[] = [],
): ParsedSchemaResult {
  const cleaned = stripPrismaComments(code);
  const warnings: string[] = [];

  const modelBlocks: Array<{ modelName: string; body: string }> = [];
  const modelRe = /\bmodel\s+([A-Za-z_][A-Za-z0-9_]*)\s*\{/g;
  let match: RegExpExecArray | null;
  while ((match = modelRe.exec(cleaned)) !== null) {
    const modelName = match[1];
    let depth = 1;
    let idx = modelRe.lastIndex;
    while (idx < cleaned.length && depth > 0) {
      if (cleaned[idx] === '{') depth++;
      else if (cleaned[idx] === '}') depth--;
      idx++;
    }
    if (depth !== 0) {
      return {
        ok: false,
        tables: existingTables,
        relations: [],
        warnings,
        error: `Accolade non fermée dans le modèle Prisma « ${modelName} ».`,
      };
    }
    const body = cleaned.slice(modelRe.lastIndex, idx - 1);
    modelBlocks.push({ modelName, body });
    modelRe.lastIndex = idx;
  }

  if (modelBlocks.length === 0) {
    return {
      ok: false,
      tables: existingTables,
      relations: [],
      warnings,
      error: 'Aucun bloc `model Nom { ... }` valide détecté dans le code Prisma.',
    };
  }

  interface PendingRel {
    sourceTableName: string;
    sourceFieldPrisma: string;
    targetModelName: string;
    targetFieldPrisma: string;
    onDelete: 'CASCADE' | 'SET NULL' | 'RESTRICT';
    relName?: string;
  }

  const modelToTableName = new Map<string, string>();
  const modelFieldToCol = new Map<string, Map<string, string>>();
  const tables: SchemaTable[] = [];
  const pendingRelations: PendingRel[] = [];
  let hasBrandNewTable = false;

  modelBlocks.forEach(({ modelName, body }, blockIdx) => {
    const lines = body
      .split('\n')
      .map((l) => l.trim())
      .filter(Boolean);

    let tableName = toSnakeCase(modelName);
    const mapMatch = body.match(/@@map\(\s*"([^"]+)"\s*\)/);
    if (mapMatch) {
      tableName = mapMatch[1];
    } else {
      const existingPlural = existingTables.find(
        (t) =>
          t.name.toLowerCase() === `${tableName}s` ||
          t.name.toLowerCase() === tableName,
      );
      if (existingPlural) tableName = existingPlural.name;
    }
    modelToTableName.set(modelName, tableName);

    const meta = reuseTableMeta(tableName, existingTables, blockIdx);
    if (!meta.hadExisting) hasBrandNewTable = true;
    const existingTbl = existingTables.find((t) => t.id === meta.id);

    const fieldMap = new Map<string, string>();
    const columns: SchemaColumn[] = [];
    const indexes: SchemaIndex[] = [];
    const compositePk: string[] = [];

    for (const line of lines) {
      // Model-level attributes
      if (line.startsWith('@@id(')) {
        const m = line.match(/@@id\(\s*\[([^\]]+)\]/);
        if (m) {
          m[1].split(',').forEach((s) => compositePk.push(s.trim()));
        }
        continue;
      }
      if (line.startsWith('@@unique(')) {
        const m = line.match(/@@unique\(\s*\[([^\]]+)\]/);
        if (m) {
          const cols = m[1].split(',').map((s) => s.trim()).filter(Boolean);
          indexes.push({
            id: safeId('idx'),
            name: `uq_${tableName}_${cols.join('_')}`,
            columns: cols,
            isUnique: true,
            method: 'btree',
          });
        }
        continue;
      }
      if (line.startsWith('@@index(')) {
        const m = line.match(/@@index\(\s*\[([^\]]+)\](?:\s*,\s*map:\s*"([^"]+)")?/);
        if (m) {
          const cols = m[1].split(',').map((s) => s.trim()).filter(Boolean);
          indexes.push({
            id: safeId('idx'),
            name: m[2] || `idx_${tableName}_${cols.join('_')}`,
            columns: cols,
            isUnique: false,
            method: 'btree',
          });
        }
        continue;
      }
      if (line.startsWith('@@')) continue;

      // Field line: fieldName Type[?|[]] [@attrs...]
      const fm = line.match(/^([A-Za-z_][A-Za-z0-9_]*)\s+([A-Za-z_][A-Za-z0-9_]*)(\[\]|\?)?(.*)$/);
      if (!fm) continue;
      const [, fieldName, rawType, modifier, attrs] = fm;
      const isList = modifier === '[]';
      const isOptional = modifier === '?';

      // Relation field line
      if (attrs.includes('@relation(')) {
        const rm = attrs.match(/@relation\(([^)]*)\)/);
        if (rm) {
          const rBody = rm[1];
          const fieldsMatch = rBody.match(/fields:\s*\[([^\]]+)\]/);
          const refsMatch = rBody.match(/references:\s*\[([^\]]+)\]/);
          const delMatch = rBody.match(/onDelete:\s*([A-Za-z]+)/);
          const nameMatch = rBody.match(/^\s*"([^"]+)"/);
          if (fieldsMatch && refsMatch) {
            const srcField = fieldsMatch[1].split(',')[0].trim();
            const tgtField = refsMatch[1].split(',')[0].trim();
            pendingRelations.push({
              sourceTableName: tableName,
              sourceFieldPrisma: srcField,
              targetModelName: rawType,
              targetFieldPrisma: tgtField,
              onDelete: normalizeOnDelete(delMatch?.[1]),
              relName: nameMatch?.[1],
            });
          }
        }
        continue;
      }

      if (isList) continue;

      const mappedType = mapPrismaType(rawType);
      if (!mappedType) {
        // Likely a virtual opposite relation field (e.g., `orders Order[]` or `profile Profile?`)
        continue;
      }

      const colMapMatch = attrs.match(/@map\(\s*"([^"]+)"\s*\)/);
      const colName = colMapMatch ? colMapMatch[1] : toSnakeCase(fieldName);
      fieldMap.set(fieldName, colName);

      const isPrimaryKey = /@id\b/.test(attrs);
      const isUnique = /@unique\b/.test(attrs) || isPrimaryKey;
      const isAutoIncrement = /@default\(\s*autoincrement\(\s*\)\s*\)/.test(attrs);
      const defaultMatch = attrs.match(/@default\(([^)]+)\)/);
      let defaultValue: string | undefined;
      if (defaultMatch && !isAutoIncrement) {
        const rawDef = defaultMatch[1].trim().replace(/^"|"$/g, '');
        defaultValue = rawDef === 'now()' ? 'NOW()' : rawDef;
      }

      const prevCol = existingTbl?.columns.find((c) => c.name === colName);
      const isUuidHint = mappedType === 'string' && /@default\(\s*uuid\(\s*\)\s*\)/.test(attrs);

      columns.push({
        id: prevCol?.id ?? safeId('col'),
        name: colName,
        type: isUuidHint ? 'uuid' : mappedType,
        isPrimaryKey,
        isNullable: isPrimaryKey ? false : isOptional,
        isUnique,
        isAutoIncrement: isAutoIncrement || undefined,
        defaultValue,
        description: prevCol?.description,
      });
    }

    // Apply composite PKs & index column @map translations
    if (compositePk.length > 0) {
      const resolvedPkCols = new Set(compositePk.map((f) => fieldMap.get(f) ?? toSnakeCase(f)));
      for (const c of columns) {
        if (resolvedPkCols.has(c.name)) {
          c.isPrimaryKey = true;
          c.isNullable = false;
        }
      }
    }

    const translatedIndexes = indexes.map((idx) => ({
      ...idx,
      columns: idx.columns.map((f) => fieldMap.get(f) ?? toSnakeCase(f)),
    }));

    modelFieldToCol.set(modelName, fieldMap);
    tables.push({
      id: meta.id,
      name: tableName,
      description: meta.description,
      estimatedRows: meta.estimatedRows,
      position: meta.position,
      columns,
      indexes: translatedIndexes,
    });
  });

  // Resolve relations across all parsed models
  const relations: SchemaRelation[] = [];
  for (const pr of pendingRelations) {
    const targetTableName = modelToTableName.get(pr.targetModelName);
    const srcTbl = tables.find((t) => t.name === pr.sourceTableName);
    const tgtTbl = targetTableName ? tables.find((t) => t.name === targetTableName) : undefined;
    if (!srcTbl || !tgtTbl) {
      warnings.push(`Relation ignorée : modèle cible « ${pr.targetModelName} » introuvable.`);
      continue;
    }

    // Find source column name using source model field map
    let srcColName = toSnakeCase(pr.sourceFieldPrisma);
    for (const [mName, tblName] of modelToTableName.entries()) {
      if (tblName === srcTbl.name) {
        srcColName = modelFieldToCol.get(mName)?.get(pr.sourceFieldPrisma) ?? srcColName;
        break;
      }
    }
    const tgtColName = modelFieldToCol.get(pr.targetModelName)?.get(pr.targetFieldPrisma) ?? toSnakeCase(pr.targetFieldPrisma);
    const srcCol = srcTbl.columns.find((c) => c.name === srcColName);
    if (srcCol) {
      srcCol.isForeignKey = true;
      srcCol.referencesTable = tgtTbl.name;
      srcCol.referencesColumn = tgtColName;
    }

    const cardinality = srcCol?.isUnique && !srcCol?.isPrimaryKey ? '1:1' : '1:N';
    relations.push({
      id: safeId('rel'),
      name: pr.relName || `fk_${srcTbl.name}_${srcColName}`,
      sourceTableId: srcTbl.id,
      sourceColumn: srcColName,
      targetTableId: tgtTbl.id,
      targetColumn: tgtColName,
      cardinality,
      onDelete: pr.onDelete,
    });
  }

  const finalTables = hasBrandNewTable ? computeSmartErdLayout(tables, relations) : tables;
  return { ok: true, tables: finalTables, relations, warnings };
}

/**
 * Parses SQL DDL (CREATE TABLE, ALTER TABLE FOREIGN KEY, CREATE INDEX)
 * into DataForge ERD tables and relations while preserving positions.
 */
export function parseSqlDdlToSchema(
  code: string,
  existingTables: SchemaTable[] = [],
): ParsedSchemaResult {
  const cleaned = stripSqlComments(code);
  const warnings: string[] = [];
  const tables: SchemaTable[] = [];
  const pendingFks: Array<{
    sourceTable: string;
    sourceColumn: string;
    targetTable: string;
    targetColumn: string;
    name?: string;
    onDelete: 'CASCADE' | 'SET NULL' | 'RESTRICT';
  }> = [];
  const pendingIndexes: Array<{
    name: string;
    tableName: string;
    columns: string[];
    isUnique: boolean;
    method: 'btree' | 'hash' | 'gin';
  }> = [];

  let hasBrandNewTable = false;

  // 1. Parse CREATE TABLE blocks
  const createRe = /CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"[A-Za-z0-9_.\]`"]+)\s*\(/gi;
  let match: RegExpExecArray | null;
  while ((match = createRe.exec(cleaned)) !== null) {
    const rawTableName = match[1];
    const tableName = cleanIdent(rawTableName);
    let depth = 1;
    let idx = createRe.lastIndex;
    while (idx < cleaned.length && depth > 0) {
      if (cleaned[idx] === '(') depth++;
      else if (cleaned[idx] === ')') depth--;
      idx++;
    }
    if (depth !== 0) {
      return {
        ok: false,
        tables: existingTables,
        relations: [],
        warnings,
        error: `Parenthèse non fermée dans CREATE TABLE « ${tableName} ».`,
      };
    }

    const body = cleaned.slice(createRe.lastIndex, idx - 1);
    createRe.lastIndex = idx;

    const meta = reuseTableMeta(tableName, existingTables, tables.length);
    if (!meta.hadExisting) hasBrandNewTable = true;
    const existingTbl = existingTables.find((t) => t.id === meta.id);

    const columns: SchemaColumn[] = [];
    const compositePkCols: string[] = [];
    const tableIndexes: SchemaIndex[] = [];

    for (const part of splitTopLevelCommas(body)) {
      if (!part) continue;
      const upperPart = part.toUpperCase();

      // Table-level PRIMARY KEY (...)
      if (/^(?:CONSTRAINT\s+\S+\s+)?PRIMARY\s+KEY\s*\(/i.test(part)) {
        const m = part.match(/PRIMARY\s+KEY\s*\(([^)]+)\)/i);
        if (m) m[1].split(',').forEach((c) => compositePkCols.push(cleanIdent(c)));
        continue;
      }

      // Table-level UNIQUE (...)
      if (/^(?:CONSTRAINT\s+\S+\s+)?UNIQUE\s*(?:KEY|INDEX)?\s*\(/i.test(part)) {
        const m = part.match(/UNIQUE\s*(?:KEY|INDEX)?\s*\(([^)]+)\)/i);
        if (m) {
          const cols = m[1].split(',').map(cleanIdent).filter(Boolean);
          tableIndexes.push({
            id: safeId('idx'),
            name: `uq_${tableName}_${cols.join('_')}`,
            columns: cols,
            isUnique: true,
            method: 'btree',
          });
        }
        continue;
      }

      // Table-level FOREIGN KEY (...) REFERENCES ...
      if (/^(?:CONSTRAINT\s+(\S+)\s+)?FOREIGN\s+KEY\s*\(/i.test(part)) {
        const fm = part.match(/(?:CONSTRAINT\s+([`"[A-Za-z0-9_\]`"]+)\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s*REFERENCES\s+([`"[A-Za-z0-9_.\]`"]+)\s*\(([^)]+)\)(?:\s+ON\s+DELETE\s+(CASCADE|SET\s+NULL|RESTRICT|NO\s+ACTION))?/i);
        if (fm) {
          pendingFks.push({
            name: fm[1] ? cleanIdent(fm[1]) : undefined,
            sourceTable: tableName,
            sourceColumn: cleanIdent(fm[2].split(',')[0]),
            targetTable: cleanIdent(fm[3]),
            targetColumn: cleanIdent(fm[4].split(',')[0]),
            onDelete: normalizeOnDelete(fm[5]),
          });
        }
        continue;
      }

      // Skip standalone CHECK constraints
      if (/^(?:CONSTRAINT\s+\S+\s+)?CHECK\s*\(/i.test(part)) continue;

      // Column definition: name type [constraints...]
      const cm = part.match(/^([`"[A-Za-z0-9_\]`"]+)\s+([A-Za-z][A-Za-z0-9_]*(?:\s*\([^)]*\))?)(.*)$/i);
      if (!cm) continue;
      const colName = cleanIdent(cm[1]);
      const typeInfo = mapSqlType(cm[2]);
      const rest = cm[3] ?? '';
      const restUpper = rest.toUpperCase();

      const isPrimaryKey = /\bPRIMARY\s+KEY\b/.test(restUpper);
      const isUnique = /\bUNIQUE\b/.test(restUpper) || isPrimaryKey;
      const isNotNull = /\bNOT\s+NULL\b/.test(restUpper) || isPrimaryKey;
      const isAutoIncrement =
        typeInfo.isAutoIncrement || /\bAUTO_INCREMENT\b|\bIDENTITY\b|\bAUTOINCREMENT\b/.test(restUpper);

      const defMatch = rest.match(/\bDEFAULT\s+('(?:[^']*)'|[^\s,]+)/i);
      const defaultValue = defMatch ? defMatch[1].replace(/^'|'$/g, '') : undefined;

      // Inline REFERENCES target(col)
      const refMatch = rest.match(/\bREFERENCES\s+([`"[A-Za-z0-9_.\]`"]+)\s*\(([^)]+)\)(?:\s+ON\s+DELETE\s+(CASCADE|SET\s+NULL|RESTRICT|NO\s+ACTION))?/i);
      if (refMatch) {
        pendingFks.push({
          sourceTable: tableName,
          sourceColumn: colName,
          targetTable: cleanIdent(refMatch[1]),
          targetColumn: cleanIdent(refMatch[2].split(',')[0]),
          onDelete: normalizeOnDelete(refMatch[3]),
        });
      }

      const prevCol = existingTbl?.columns.find((c) => c.name === colName);
      if (!upperPart.startsWith('INDEX ')) {
        columns.push({
          id: prevCol?.id ?? safeId('col'),
          name: colName,
          type: typeInfo.type,
          isPrimaryKey,
          isNullable: !isNotNull,
          isUnique,
          isAutoIncrement: isAutoIncrement || undefined,
          defaultValue,
          description: prevCol?.description,
        });
      }
    }

    if (compositePkCols.length > 0) {
      const pkSet = new Set(compositePkCols.map((c) => c.toLowerCase()));
      for (const c of columns) {
        if (pkSet.has(c.name.toLowerCase())) {
          c.isPrimaryKey = true;
          c.isNullable = false;
        }
      }
    }

    tables.push({
      id: meta.id,
      name: tableName,
      description: meta.description,
      estimatedRows: meta.estimatedRows,
      position: meta.position,
      columns,
      indexes: tableIndexes,
    });
  }

  if (tables.length === 0) {
    return {
      ok: false,
      tables: existingTables,
      relations: [],
      warnings,
      error: 'Aucune instruction `CREATE TABLE nom (...);` valide détectée dans le SQL DDL.',
    };
  }

  // 2. Parse ALTER TABLE ... FOREIGN KEY
  const alterRe = /ALTER\s+TABLE\s+([`"[A-Za-z0-9_.\]`"]+)\s+ADD\s+(?:CONSTRAINT\s+([`"[A-Za-z0-9_\]`"]+)\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s*REFERENCES\s+([`"[A-Za-z0-9_.\]`"]+)\s*\(([^)]+)\)(?:\s+ON\s+DELETE\s+(CASCADE|SET\s+NULL|RESTRICT|NO\s+ACTION))?/gi;
  let am: RegExpExecArray | null;
  while ((am = alterRe.exec(cleaned)) !== null) {
    pendingFks.push({
      sourceTable: cleanIdent(am[1]),
      name: am[2] ? cleanIdent(am[2]) : undefined,
      sourceColumn: cleanIdent(am[3].split(',')[0]),
      targetTable: cleanIdent(am[4]),
      targetColumn: cleanIdent(am[5].split(',')[0]),
      onDelete: normalizeOnDelete(am[6]),
    });
  }

  // 3. Parse CREATE [UNIQUE] INDEX ... ON table [USING method] (cols)
  const idxRe = /CREATE\s+(UNIQUE\s+)?INDEX\s+(?:IF\s+NOT\s+EXISTS\s+)?([`"[A-Za-z0-9_\]`"]+)\s+ON\s+([`"[A-Za-z0-9_.\]`"]+)\s*(?:USING\s+(btree|hash|gin)\s*)?\(([^)]+)\)/gi;
  let im: RegExpExecArray | null;
  while ((im = idxRe.exec(cleaned)) !== null) {
    const methodRaw = (im[4] ?? 'btree').toLowerCase();
    const method: 'btree' | 'hash' | 'gin' =
      methodRaw === 'hash' || methodRaw === 'gin' ? methodRaw : 'btree';
    pendingIndexes.push({
      isUnique: Boolean(im[1]),
      name: cleanIdent(im[2]),
      tableName: cleanIdent(im[3]),
      method,
      columns: im[5].split(',').map((c) => cleanIdent(c.split(/\s+/)[0])).filter(Boolean),
    });
  }

  // Attach indexes
  for (const pi of pendingIndexes) {
    const tbl = tables.find((t) => t.name.toLowerCase() === pi.tableName.toLowerCase());
    if (!tbl) continue;
    if (!tbl.indexes.some((i) => i.name === pi.name)) {
      tbl.indexes.push({
        id: safeId('idx'),
        name: pi.name,
        columns: pi.columns,
        isUnique: pi.isUnique,
        method: pi.method,
      });
    }
  }

  // Resolve FKs
  const relations: SchemaRelation[] = [];
  for (const fk of pendingFks) {
    const srcTbl = tables.find((t) => t.name.toLowerCase() === fk.sourceTable.toLowerCase());
    const tgtTbl = tables.find((t) => t.name.toLowerCase() === fk.targetTable.toLowerCase());
    if (!srcTbl || !tgtTbl) {
      warnings.push(`Clé étrangère ignorée : ${fk.sourceTable}.${fk.sourceColumn} → ${fk.targetTable}.`);
      continue;
    }
    const srcCol = srcTbl.columns.find((c) => c.name.toLowerCase() === fk.sourceColumn.toLowerCase());
    if (srcCol) {
      srcCol.isForeignKey = true;
      srcCol.referencesTable = tgtTbl.name;
      srcCol.referencesColumn = fk.targetColumn;
    }
    const cardinality = srcCol?.isUnique && !srcCol?.isPrimaryKey ? '1:1' : '1:N';
    if (
      !relations.some(
        (r) =>
          r.sourceTableId === srcTbl.id &&
          r.targetTableId === tgtTbl.id &&
          r.sourceColumn.toLowerCase() === fk.sourceColumn.toLowerCase(),
      )
    ) {
      relations.push({
        id: safeId('rel'),
        name: fk.name || `fk_${srcTbl.name}_${fk.sourceColumn}`,
        sourceTableId: srcTbl.id,
        sourceColumn: srcCol?.name ?? fk.sourceColumn,
        targetTableId: tgtTbl.id,
        targetColumn: fk.targetColumn,
        cardinality,
        onDelete: fk.onDelete,
      });
    }
  }

  const finalTables = hasBrandNewTable ? computeSmartErdLayout(tables, relations) : tables;
  return { ok: true, tables: finalTables, relations, warnings };
}
