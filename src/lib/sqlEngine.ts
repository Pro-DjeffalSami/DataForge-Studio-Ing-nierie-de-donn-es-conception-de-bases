import type {
  DataRow,
  DatasetRecord,
  SqlAnalysisResult,
  SqlAuditFinding,
  SqlExecutionResult,
  SqlPlanNode,
  SqlStatementType,
} from '../types/studio';

interface Token {
  type: 'keyword' | 'ident' | 'number' | 'string' | 'op' | 'punct' | 'star';
  value: string;
}

const KEYWORDS = new Set([
  'SELECT', 'FROM', 'WHERE', 'GROUP', 'BY', 'ORDER', 'ASC', 'DESC', 'LIMIT', 'OFFSET',
  'AS', 'AND', 'OR', 'NOT', 'NULL', 'IS', 'LIKE', 'IN', 'DISTINCT', 'JOIN', 'INNER',
  'LEFT', 'RIGHT', 'ON', 'COUNT', 'SUM', 'AVG', 'MIN', 'MAX', 'INSERT', 'INTO', 'VALUES',
  'UPDATE', 'SET', 'DELETE', 'CREATE', 'TABLE', 'ALTER', 'DROP', 'TRUNCATE', 'TRUE', 'FALSE',
]);

export function tokenizeSql(input: string): Token[] {
  const tokens: Token[] = [];
  let i = 0;
  while (i < input.length) {
    const ch = input[i];
    if (/\s/.test(ch)) {
      i += 1;
      continue;
    }
    // Line comment
    if (ch === '-' && input[i + 1] === '-') {
      while (i < input.length && input[i] !== '\n') i += 1;
      continue;
    }
    // Block comment
    if (ch === '/' && input[i + 1] === '*') {
      i += 2;
      while (i < input.length && !(input[i] === '*' && input[i + 1] === '/')) i += 1;
      i += 2;
      continue;
    }
    // String literal
    if (ch === "'") {
      let str = '';
      i += 1;
      while (i < input.length) {
        if (input[i] === "'" && input[i + 1] === "'") {
          str += "'";
          i += 2;
        } else if (input[i] === "'") {
          i += 1;
          break;
        } else {
          str += input[i++];
        }
      }
      tokens.push({ type: 'string', value: str });
      continue;
    }
    // Quoted identifier
    if (ch === '"' || ch === '`') {
      const q = ch;
      let id = '';
      i += 1;
      while (i < input.length && input[i] !== q) id += input[i++];
      i += 1;
      tokens.push({ type: 'ident', value: id });
      continue;
    }
    // Number
    if (/[0-9]/.test(ch)) {
      let num = '';
      while (i < input.length && /[0-9.]/.test(input[i])) num += input[i++];
      tokens.push({ type: 'number', value: num });
      continue;
    }
    // Word
    if (/[a-zA-Z_]/.test(ch)) {
      let word = '';
      while (i < input.length && /[a-zA-Z0-9_.]/.test(input[i])) word += input[i++];
      const upper = word.toUpperCase();
      tokens.push({
        type: KEYWORDS.has(upper) ? 'keyword' : 'ident',
        value: KEYWORDS.has(upper) ? upper : word,
      });
      continue;
    }
    if (ch === '*') {
      tokens.push({ type: 'star', value: '*' });
      i += 1;
      continue;
    }
    // Operators
    const two = input.slice(i, i + 2);
    if (['!=', '<>', '<=', '>='].includes(two)) {
      tokens.push({ type: 'op', value: two });
      i += 2;
      continue;
    }
    if (['=', '<', '>'].includes(ch)) {
      tokens.push({ type: 'op', value: ch });
      i += 1;
      continue;
    }
    if (['(', ')', ',', ';'].includes(ch)) {
      tokens.push({ type: 'punct', value: ch });
      i += 1;
      continue;
    }
    i += 1;
  }
  return tokens;
}

export function formatSqlQuery(sql: string): string {
  const cleaned = sql.trim().replace(/\s+/g, ' ');
  return cleaned
    .replace(/\b(FROM|WHERE|GROUP BY|ORDER BY|HAVING|LIMIT|OFFSET|INNER JOIN|LEFT JOIN|RIGHT JOIN|JOIN|ON|SET|VALUES)\b/gi, '\n$1')
    .replace(/\b(AND|OR)\b/gi, '\n  $1')
    .trim();
}

export function analyzeSqlQuery(rawSql: string, datasets: DatasetRecord[]): SqlAnalysisResult {
  const trimmed = rawSql.trim();
  const tokens = tokenizeSql(trimmed);
  const warnings: SqlAuditFinding[] = [];
  const suggestedIndexes: string[] = [];
  const referencedTables: string[] = [];
  const referencedColumns: string[] = [];

  if (tokens.length === 0) {
    return {
      statementType: 'UNKNOWN',
      isReadOnly: true,
      requiresConfirmation: false,
      referencedTables: [],
      referencedColumns: [],
      warnings: [],
      suggestedIndexes: [],
      syntaxValid: false,
      syntaxError: 'La requête SQL est vide.',
      plan: [],
      formattedSql: '',
    };
  }

  const firstKw = tokens[0].type === 'keyword' ? tokens[0].value : 'UNKNOWN';
  const validStmtTypes: SqlStatementType[] = ['SELECT', 'INSERT', 'UPDATE', 'DELETE', 'CREATE', 'ALTER', 'DROP', 'TRUNCATE'];
  const statementType: SqlStatementType = validStmtTypes.includes(firstKw as SqlStatementType)
    ? (firstKw as SqlStatementType)
    : 'UNKNOWN';

  const isReadOnly = statementType === 'SELECT';
  const requiresConfirmation = !isReadOnly && statementType !== 'UNKNOWN';

  // Detect multi-statement injection attempt
  const semicolonIndices = tokens.map((t, idx) => (t.value === ';' ? idx : -1)).filter((idx) => idx >= 0);
  const hasMultipleStatements = semicolonIndices.some((idx) => idx < tokens.length - 1);
  if (hasMultipleStatements) {
    warnings.push({
      id: 'multi_stmt',
      severity: 'critical',
      title: 'Instructions SQL multiples détectées',
      explanation: 'Le studio n’autorise qu’une seule instruction par exécution afin de prévenir les injections et effets de bord.',
      suggestion: 'Exécutez chaque requête séparément dans une transaction contrôlée.',
    });
  }

  // Extract FROM and JOIN table names
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if ((t.value === 'FROM' || t.value === 'JOIN' || t.value === 'INTO' || t.value === 'UPDATE' || t.value === 'TABLE') && tokens[i + 1]) {
      const next = tokens[i + 1];
      if (next.type === 'ident') {
        const tableName = next.value.toLowerCase();
        if (!referencedTables.includes(tableName)) referencedTables.push(tableName);
      }
    }
  }

  // Extract columns after WHERE / ORDER BY / GROUP BY
  const whereIdx = tokens.findIndex((t) => t.type === 'keyword' && t.value === 'WHERE');
  const groupIdx = tokens.findIndex((t) => t.type === 'keyword' && t.value === 'GROUP');
  const orderIdx = tokens.findIndex((t) => t.type === 'keyword' && t.value === 'ORDER');
  const limitIdx = tokens.findIndex((t) => t.type === 'keyword' && t.value === 'LIMIT');

  if (whereIdx >= 0) {
    const end = [groupIdx, orderIdx, limitIdx].filter((i) => i > whereIdx).sort((a, b) => a - b)[0] ?? tokens.length;
    for (let i = whereIdx + 1; i < end; i++) {
      if (tokens[i].type === 'ident') {
        const col = tokens[i].value;
        if (!referencedColumns.includes(col)) referencedColumns.push(col);
        if (tokens[i + 1]?.value === 'LIKE' && tokens[i + 2]?.type === 'string' && tokens[i + 2].value.startsWith('%')) {
          warnings.push({
            id: `like_lead_${col}`,
            severity: 'warning',
            title: `Jokers initiaux sur LIKE (${col})`,
            explanation: `Le motif "${tokens[i + 2].value}" empêche l’utilisation d’un index B-Tree standard et provoque un balayage séquentiel.`,
            suggestion: 'Utilisez un index trigramme (pg_trgm / GIN) ou un préfixe sans % initial.',
          });
        }
        const primaryTable = referencedTables[0] ?? 'table_name';
        const idxHint = `CREATE INDEX idx_${primaryTable}_${col.replace(/[^a-zA-Z0-9_]/g, '_')} ON ${primaryTable} (${col});`;
        if (!suggestedIndexes.includes(idxHint) && tokens[i + 1]?.type === 'op') {
          suggestedIndexes.push(idxHint);
        }
      }
    }
  }

  const hasSelectStar = statementType === 'SELECT' && tokens.slice(0, whereIdx >= 0 ? whereIdx : tokens.length).some((t) => t.type === 'star' && tokens[tokens.indexOf(t) - 1]?.value !== '(');
  if (statementType === 'SELECT' && hasSelectStar) {
    warnings.push({
      id: 'select_star',
      severity: 'info',
      title: 'Projection SELECT * détectée',
      explanation: 'Sélectionner toutes les colonnes augmente le volume transféré, la mémoire utilisée et empêche certains Covering Indexes.',
      suggestion: 'Listez explicitement uniquement les colonnes nécessaires.',
    });
  }

  if (statementType === 'SELECT' && limitIdx === -1 && groupIdx === -1) {
    warnings.push({
      id: 'no_limit',
      severity: 'warning',
      title: 'Clause LIMIT absente',
      explanation: 'Sur une table volumineuse, une requête sans LIMIT peut saturer la bande passante ou le navigateur.',
      suggestion: 'Ajoutez une pagination explicite (ex: LIMIT 100 ou pagination par curseur).',
    });
  }

  if ((statementType === 'UPDATE' || statementType === 'DELETE') && whereIdx === -1) {
    warnings.push({
      id: 'dml_no_where',
      severity: 'critical',
      title: `${statementType} sans clause WHERE`,
      explanation: 'Cette opération modifierait ou supprimerait l’intégralité des lignes de la table.',
      suggestion: 'Ajoutez impérativement une condition WHERE ciblée et enveloppez l’opération dans une transaction.',
    });
  }

  if (statementType === 'UNKNOWN') {
    return {
      statementType,
      isReadOnly: true,
      requiresConfirmation: false,
      referencedTables,
      referencedColumns,
      warnings,
      suggestedIndexes,
      syntaxValid: false,
      syntaxError: `Instruction SQL non reconnue : "${tokens[0].value}".`,
      plan: [],
      formattedSql: formatSqlQuery(trimmed),
    };
  }

  if (statementType === 'SELECT' && referencedTables.length === 0) {
    return {
      statementType,
      isReadOnly,
      requiresConfirmation,
      referencedTables,
      referencedColumns,
      warnings,
      suggestedIndexes,
      syntaxValid: false,
      syntaxError: 'Clause FROM manquante ou nom de table invalide.',
      plan: [],
      formattedSql: formatSqlQuery(trimmed),
    };
  }

  // Build pedagogical execution plan estimate from active datasets
  const primaryDataset = datasets.find((d) => d.name.toLowerCase().replace(/\.[^.]+$/, '') === referencedTables[0] || d.id.toLowerCase() === referencedTables[0]);
  const baseRows = primaryDataset?.rows.length ?? 1000;
  const plan: SqlPlanNode[] = [];

  if (statementType === 'SELECT') {
    plan.push({
      operation: whereIdx >= 0 ? 'Seq Scan + Filter' : 'Seq Scan',
      target: referencedTables[0] ?? 'source',
      estimatedRows: whereIdx >= 0 ? Math.max(1, Math.round(baseRows * 0.45)) : baseRows,
      estimatedCost: Number((baseRows * 0.015).toFixed(2)),
      detail: whereIdx >= 0 ? 'Filtrage en mémoire / balayage séquentiel sans index déclaré.' : 'Lecture intégrale de la table.',
    });
    if (groupIdx >= 0) {
      plan.push({
        operation: 'HashAggregate',
        target: 'GROUP BY',
        estimatedRows: Math.max(1, Math.round(baseRows * 0.3)),
        estimatedCost: Number((baseRows * 0.025).toFixed(2)),
        detail: 'Agrégation par table de hachage sur les clés de regroupement.',
      });
    }
    if (orderIdx >= 0) {
      plan.push({
        operation: 'Sort',
        target: 'ORDER BY',
        estimatedRows: groupIdx >= 0 ? Math.max(1, Math.round(baseRows * 0.3)) : baseRows,
        estimatedCost: Number((baseRows * Math.log2(Math.max(baseRows, 2)) * 0.005).toFixed(2)),
        detail: 'Tri en mémoire des résultats selon les colonnes demandées.',
      });
    }
    if (limitIdx >= 0) {
      const limVal = Number(tokens[limitIdx + 1]?.value ?? 100);
      plan.push({
        operation: 'Limit',
        target: `LIMIT ${limVal}`,
        estimatedRows: Math.min(limVal, baseRows),
        estimatedCost: 0.05,
        detail: 'Coupure anticipée du flux de sortie.',
      });
    }
  }

  return {
    statementType,
    isReadOnly,
    requiresConfirmation,
    referencedTables,
    referencedColumns,
    warnings,
    suggestedIndexes,
    syntaxValid: !hasMultipleStatements,
    syntaxError: hasMultipleStatements ? 'Une seule instruction SQL est autorisée par exécution.' : undefined,
    plan,
    formattedSql: formatSqlQuery(trimmed),
  };
}

interface SelectItem {
  raw: string;
  alias: string;
  agg?: 'COUNT' | 'SUM' | 'AVG' | 'MIN' | 'MAX';
  column: string;
}

function parseSelectList(slice: Token[]): SelectItem[] {
  const items: SelectItem[] = [];
  let buf: Token[] = [];
  let depth = 0;

  const flush = () => {
    if (buf.length === 0) return;
    if (buf.length === 1 && buf[0].type === 'star') {
      items.push({ raw: '*', alias: '*', column: '*' });
    } else {
      const asIdx = buf.findIndex((t) => t.type === 'keyword' && t.value === 'AS');
      const alias = asIdx >= 0 && buf[asIdx + 1] ? buf[asIdx + 1].value : '';
      const exprTokens = asIdx >= 0 ? buf.slice(0, asIdx) : buf;
      const first = exprTokens[0];
      if (
        first &&
        ['COUNT', 'SUM', 'AVG', 'MIN', 'MAX'].includes(first.value) &&
        exprTokens[1]?.value === '(' &&
        exprTokens[2]
      ) {
        const agg = first.value as NonNullable<SelectItem['agg']>;
        const col = exprTokens[2].value;
        items.push({
          raw: `${agg}(${col})`,
          alias: alias || `${agg.toLowerCase()}_${col === '*' ? 'all' : col}`,
          agg,
          column: col,
        });
      } else if (first) {
        items.push({
          raw: first.value,
          alias: alias || first.value,
          column: first.value,
        });
      }
    }
    buf = [];
  };

  for (const t of slice) {
    if (t.value === '(') depth += 1;
    if (t.value === ')') depth -= 1;
    if (t.value === ',' && depth === 0) {
      flush();
    } else {
      buf.push(t);
    }
  }
  flush();
  return items;
}

function compareValues(a: unknown, op: string, b: string | number | null): boolean {
  if (op === 'IS NULL') return a === null || a === undefined || String(a).trim() === '';
  if (op === 'IS NOT NULL') return a !== null && a !== undefined && String(a).trim() !== '';
  if (a === null || a === undefined) return false;

  if (op === 'LIKE') {
    const pattern = String(b ?? '').toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/%/g, '.*').replace(/_/g, '.');
    return new RegExp(`^${pattern}$`, 'i').test(String(a).trim());
  }

  const numA = typeof a === 'number' ? a : Number(String(a).trim());
  const numB = typeof b === 'number' ? b : Number(String(b).trim());
  const bothNum = Number.isFinite(numA) && Number.isFinite(numB) && String(a).trim() !== '' && String(b ?? '').trim() !== '';
  const left = bothNum ? numA : String(a).trim().toLowerCase();
  const right = bothNum ? numB : String(b ?? '').trim().toLowerCase();

  switch (op) {
    case '=':
      return left === right;
    case '!=':
    case '<>':
      return left !== right;
    case '>':
      return left > right;
    case '<':
      return left < right;
    case '>=':
      return left >= right;
    case '<=':
      return left <= right;
    default:
      return false;
  }
}

export function executeSqlOnDatasets(
  rawSql: string,
  datasets: DatasetRecord[],
  allowWrite = false,
): SqlExecutionResult {
  const start = performance.now();
  const analysis = analyzeSqlQuery(rawSql, datasets);

  if (!analysis.syntaxValid) {
    return {
      columns: [],
      rows: [],
      rowCount: 0,
      durationMs: Number((performance.now() - start).toFixed(2)),
      source: 'dataset_engine',
      analysis,
      error: analysis.syntaxError ?? 'Erreur de syntaxe SQL.',
    };
  }

  if (!analysis.isReadOnly && !allowWrite) {
    return {
      columns: [],
      rows: [],
      rowCount: 0,
      durationMs: Number((performance.now() - start).toFixed(2)),
      source: 'dataset_engine',
      analysis,
      error: `Sécurité lecture seule : l'instruction ${analysis.statementType} est bloquée. Activez le mode transactionnel ou confirmez explicitement.`,
    };
  }

  if (!analysis.isReadOnly) {
    return {
      columns: ['message'],
      rows: [{ message: `Instruction ${analysis.statementType} simulée en mode bac à sable sans altérer les données sources.` }],
      rowCount: 1,
      durationMs: Number((performance.now() - start).toFixed(2)),
      source: 'dataset_engine',
      analysis,
    };
  }

  const tokens = tokenizeSql(rawSql.replace(/;\s*$/, ''));
  const fromIdx = tokens.findIndex((t) => t.type === 'keyword' && t.value === 'FROM');
  const whereIdx = tokens.findIndex((t) => t.type === 'keyword' && t.value === 'WHERE');
  const groupIdx = tokens.findIndex((t) => t.type === 'keyword' && t.value === 'GROUP');
  const orderIdx = tokens.findIndex((t) => t.type === 'keyword' && t.value === 'ORDER');
  const limitIdx = tokens.findIndex((t) => t.type === 'keyword' && t.value === 'LIMIT');

  const isDistinct = tokens[1]?.type === 'keyword' && tokens[1].value === 'DISTINCT';
  const selectSlice = tokens.slice(isDistinct ? 2 : 1, fromIdx);
  const selectItems = parseSelectList(selectSlice);

  const tableName = analysis.referencedTables[0];
  const dataset = datasets.find((d) => {
    const clean = d.name.toLowerCase().replace(/\.[^.]+$/, '');
    return clean === tableName || d.name.toLowerCase() === tableName || d.id.toLowerCase() === tableName;
  });

  if (!dataset) {
    return {
      columns: [],
      rows: [],
      rowCount: 0,
      durationMs: Number((performance.now() - start).toFixed(2)),
      source: 'dataset_engine',
      analysis,
      error: `Table ou jeu de données "${tableName}" introuvable. Tables disponibles : ${datasets.map((d) => d.name.replace(/\.[^.]+$/, '')).join(', ')}.`,
    };
  }

  let workingRows: DataRow[] = [...dataset.rows];

  // WHERE filtering (supports AND / OR chains)
  if (whereIdx >= 0) {
    const end = [groupIdx, orderIdx, limitIdx].filter((i) => i > whereIdx).sort((a, b) => a - b)[0] ?? tokens.length;
    const whereTokens = tokens.slice(whereIdx + 1, end);

    const clauses: Array<{ col: string; op: string; val: string | number | null; connector?: 'AND' | 'OR' }> = [];
    let i = 0;
    let connector: 'AND' | 'OR' | undefined;
    while (i < whereTokens.length) {
      const t = whereTokens[i];
      if (t.type === 'keyword' && (t.value === 'AND' || t.value === 'OR')) {
        connector = t.value;
        i += 1;
        continue;
      }
      if (t.type === 'ident') {
        const col = t.value;
        if (whereTokens[i + 1]?.value === 'IS' && whereTokens[i + 2]?.value === 'NULL') {
          clauses.push({ col, op: 'IS NULL', val: null, connector });
          i += 3;
          continue;
        }
        if (
          whereTokens[i + 1]?.value === 'IS' &&
          whereTokens[i + 2]?.value === 'NOT' &&
          whereTokens[i + 3]?.value === 'NULL'
        ) {
          clauses.push({ col, op: 'IS NOT NULL', val: null, connector });
          i += 4;
          continue;
        }
        if (whereTokens[i + 1] && whereTokens[i + 2]) {
          const op = whereTokens[i + 1].value;
          const rawVal = whereTokens[i + 2];
          const val = rawVal.type === 'number' ? Number(rawVal.value) : rawVal.value;
          clauses.push({ col, op, val, connector });
          i += 3;
          continue;
        }
      }
      i += 1;
    }

    if (clauses.length > 0) {
      workingRows = workingRows.filter((row) => {
        let result = compareValues(row[clauses[0].col], clauses[0].op, clauses[0].val);
        for (let c = 1; c < clauses.length; c++) {
          const ok = compareValues(row[clauses[c].col], clauses[c].op, clauses[c].val);
          result = clauses[c].connector === 'OR' ? result || ok : result && ok;
        }
        return result;
      });
    }
  }

  const hasAgg = selectItems.some((s) => Boolean(s.agg));
  let resultRows: DataRow[] = [];
  let outColumns: string[] = [];

  if (groupIdx >= 0 || hasAgg) {
    const groupEnd = [orderIdx, limitIdx].filter((i) => i > groupIdx).sort((a, b) => a - b)[0] ?? tokens.length;
    const groupCols =
      groupIdx >= 0
        ? tokens
            .slice(groupIdx + 2, groupEnd)
            .filter((t) => t.type === 'ident')
            .map((t) => t.value)
        : [];

    const groups = new Map<string, DataRow[]>();
    if (groupCols.length === 0) {
      groups.set('__all__', workingRows);
    } else {
      for (const row of workingRows) {
        const key = JSON.stringify(groupCols.map((c) => row[c] ?? null));
        if (!groups.has(key)) groups.set(key, []);
        groups.get(key)!.push(row);
      }
    }

    outColumns = selectItems.map((s) => s.alias);
    groups.forEach((groupRows) => {
      const outRow: DataRow = {};
      for (const item of selectItems) {
        if (!item.agg) {
          outRow[item.alias] = groupRows[0]?.[item.column] ?? null;
        } else if (item.agg === 'COUNT') {
          outRow[item.alias] =
            item.column === '*'
              ? groupRows.length
              : groupRows.filter((r) => r[item.column] !== null && r[item.column] !== undefined && String(r[item.column]).trim() !== '').length;
        } else {
          const nums = groupRows
            .map((r) => Number(String(r[item.column] ?? '').replace(',', '.')))
            .filter((n) => Number.isFinite(n));
          if (nums.length === 0) outRow[item.alias] = null;
          else if (item.agg === 'SUM') outRow[item.alias] = Number(nums.reduce((a, b) => a + b, 0).toFixed(2));
          else if (item.agg === 'AVG') outRow[item.alias] = Number((nums.reduce((a, b) => a + b, 0) / nums.length).toFixed(2));
          else if (item.agg === 'MIN') outRow[item.alias] = Math.min(...nums);
          else if (item.agg === 'MAX') outRow[item.alias] = Math.max(...nums);
        }
      }
      resultRows.push(outRow);
    });
  } else {
    const baseCols = dataset.rows.length > 0 ? Object.keys(dataset.rows[0]) : [];
    const starMode = selectItems.some((s) => s.column === '*');
    outColumns = starMode ? baseCols : selectItems.map((s) => s.alias);
    resultRows = workingRows.map((row) => {
      if (starMode) return { ...row };
      const out: DataRow = {};
      for (const item of selectItems) {
        out[item.alias] = row[item.column] ?? null;
      }
      return out;
    });
  }

  if (isDistinct) {
    const seen = new Set<string>();
    resultRows = resultRows.filter((r) => {
      const k = JSON.stringify(outColumns.map((c) => r[c] ?? null));
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
  }

  if (orderIdx >= 0 && tokens[orderIdx + 2]) {
    const sortCol = tokens[orderIdx + 2].value;
    const dir = tokens[orderIdx + 3]?.value === 'DESC' ? -1 : 1;
    resultRows.sort((a, b) => {
      const va = a[sortCol];
      const vb = b[sortCol];
      if (va === vb) return 0;
      if (va === null || va === undefined) return 1;
      if (vb === null || vb === undefined) return -1;
      if (typeof va === 'number' && typeof vb === 'number') return (va - vb) * dir;
      return String(va).localeCompare(String(vb), 'fr') * dir;
    });
  }

  if (limitIdx >= 0 && tokens[limitIdx + 1]?.type === 'number') {
    const limit = Math.max(0, Number(tokens[limitIdx + 1].value));
    resultRows = resultRows.slice(0, limit);
  }

  return {
    columns: outColumns,
    rows: resultRows,
    rowCount: resultRows.length,
    durationMs: Number((performance.now() - start).toFixed(2)),
    source: 'dataset_engine',
    analysis,
  };
}
