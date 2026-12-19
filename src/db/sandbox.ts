import type { PoolClient } from 'pg';
import { pool } from './index.ts';
import type { ColumnDataType, SchemaRelation, SchemaTable } from '../types/studio.ts';

export type SandboxStatementType =
  | 'SELECT'
  | 'WITH'
  | 'EXPLAIN'
  | 'INSERT'
  | 'UPDATE'
  | 'DELETE'
  | 'CREATE'
  | 'ALTER'
  | 'DROP'
  | 'TRUNCATE'
  | 'UNKNOWN';

export interface SandboxValidationResult {
  allowed: boolean;
  statementType: SandboxStatementType;
  isReadOnly: boolean;
  requiresConfirmation: boolean;
  error?: string;
}

export interface LivePlanNode {
  operation: string;
  target: string;
  estimatedRows: number;
  estimatedCost: number;
  detail: string;
}

export interface LiveQueryResult {
  columns: string[];
  rows: Record<string, string | number | boolean | null>[];
  rowCount: number;
  affectedRows: number | null;
  command: string;
  durationMs: number;
  truncated: boolean;
  schemaName: string;
  plan?: LivePlanNode[];
  error?: string;
}

const READ_ONLY_STATEMENTS = new Set<SandboxStatementType>(['SELECT', 'WITH', 'EXPLAIN']);
const ALLOWED_STATEMENTS = new Set<SandboxStatementType>([
  'SELECT',
  'WITH',
  'EXPLAIN',
  'INSERT',
  'UPDATE',
  'DELETE',
  'CREATE',
  'ALTER',
  'DROP',
  'TRUNCATE',
]);

const FORBIDDEN_KEYWORDS = [
  'GRANT',
  'REVOKE',
  'ROLE',
  'DATABASE',
  'SCHEMA',
  'EXTENSION',
  'TABLESPACE',
  'COPY',
  'VACUUM',
  'CLUSTER',
  'SET',
  'RESET',
  'LOAD',
  'DO',
  'CALL',
  'SECURITY',
  'LISTEN',
  'NOTIFY',
  'UNLISTEN',
  'PREPARE',
  'EXECUTE',
  'DEALLOCATE',
  'LOCK',
  'REASSIGN',
  'DISCARD',
  'COMMENT',
];

const FORBIDDEN_FUNCTIONS = [
  'pg_sleep',
  'pg_read_file',
  'pg_read_binary_file',
  'pg_write_file',
  'pg_ls_dir',
  'pg_stat_file',
  'pg_terminate_backend',
  'pg_cancel_backend',
  'pg_reload_conf',
  'pg_rotate_logfile',
  'pg_advisory_lock',
  'pg_advisory_xact_lock',
  'lo_import',
  'lo_export',
  'dblink',
  'current_setting',
  'set_config',
  'query_to_xml',
];

const ALLOWED_SYSTEM_TABLES = new Set([
  'users',
  'projects',
  'db_connections',
  'schema_models',
  'datasets',
  'pipelines',
  'pipeline_runs',
  'diagnostics',
  'audit_logs',
]);

const SAFE_IDENT_RE = /^[a-zA-Z_][a-zA-Z0-9_]{0,62}$/;

export function getWorkspaceSchemaName(userId: number): string {
  if (!Number.isSafeInteger(userId) || userId <= 0) {
    throw new Error('Identifiant utilisateur invalide pour le schéma PostgreSQL.');
  }
  return `df_ws_${userId}`;
}

export function quoteIdent(identifier: string): string {
  return `"${identifier.replace(/"/g, '""')}"`;
}

/**
 * Strips SQL comments and single-quoted string literals so validation inspects
 * only executable SQL syntax without false positives on literal text values.
 */
export function stripSqlCommentsAndLiterals(raw: string): string {
  let out = '';
  let i = 0;
  while (i < raw.length) {
    const ch = raw[i];
    const next = raw[i + 1];
    // Line comment
    if (ch === '-' && next === '-') {
      while (i < raw.length && raw[i] !== '\n') i += 1;
      out += ' ';
      continue;
    }
    // Block comment
    if (ch === '/' && next === '*') {
      i += 2;
      while (i < raw.length && !(raw[i] === '*' && raw[i + 1] === '/')) i += 1;
      i += 2;
      out += ' ';
      continue;
    }
    // Dollar-quoted literal (e.g. $$...$$) - blocked in general if used for DO, but stripped safely here
    if (ch === '$') {
      const match = raw.slice(i).match(/^\$[a-zA-Z0-9_]*\$/);
      if (match) {
        const tag = match[0];
        const endIdx = raw.indexOf(tag, i + tag.length);
        if (endIdx === -1) {
          out += ' ';
          break;
        }
        i = endIdx + tag.length;
        out += " '' ";
        continue;
      }
    }
    // Single-quoted string literal
    if (ch === "'") {
      i += 1;
      while (i < raw.length) {
        if (raw[i] === "'" && raw[i + 1] === "'") {
          i += 2;
        } else if (raw[i] === "'") {
          i += 1;
          break;
        } else {
          i += 1;
        }
      }
      out += " '' ";
      continue;
    }
    out += ch;
    i += 1;
  }
  return out;
}

export function validateSandboxSql(
  rawSql: string,
  userSchemaName: string,
  allowWrite = false,
): SandboxValidationResult {
  const trimmed = rawSql.trim();
  if (!trimmed) {
    return {
      allowed: false,
      statementType: 'UNKNOWN',
      isReadOnly: true,
      requiresConfirmation: false,
      error: 'La requête SQL est vide.',
    };
  }

  if (trimmed.length > 16_000) {
    return {
      allowed: false,
      statementType: 'UNKNOWN',
      isReadOnly: true,
      requiresConfirmation: false,
      error: 'Requête trop longue (limite : 16 000 caractères).',
    };
  }

  const sanitized = stripSqlCommentsAndLiterals(trimmed).trim();
  if (!sanitized) {
    return {
      allowed: false,
      statementType: 'UNKNOWN',
      isReadOnly: true,
      requiresConfirmation: false,
      error: 'Aucune instruction SQL exécutable détectée.',
    };
  }

  // Block dollar-quoting or multiple statements
  if (rawSql.includes('$$')) {
    return {
      allowed: false,
      statementType: 'UNKNOWN',
      isReadOnly: true,
      requiresConfirmation: false,
      error: 'Les blocs dollar-quoted ($$) ne sont pas autorisés dans le bac à sable.',
    };
  }

  const withoutTrailingSemicolon = sanitized.replace(/;\s*$/, '');
  if (withoutTrailingSemicolon.includes(';')) {
    return {
      allowed: false,
      statementType: 'UNKNOWN',
      isReadOnly: true,
      requiresConfirmation: false,
      error: 'Une seule instruction SQL est autorisée par exécution.',
    };
  }

  const upper = withoutTrailingSemicolon.toUpperCase();
  const firstWord = (upper.match(/^[A-Z]+/)?.[0] ?? 'UNKNOWN') as SandboxStatementType;
  const statementType: SandboxStatementType = ALLOWED_STATEMENTS.has(firstWord) ? firstWord : 'UNKNOWN';

  if (statementType === 'UNKNOWN') {
    return {
      allowed: false,
      statementType,
      isReadOnly: true,
      requiresConfirmation: false,
      error: `Instruction "${firstWord}" non autorisée. Utilisez SELECT, WITH, EXPLAIN, INSERT, UPDATE, DELETE, CREATE, ALTER, DROP ou TRUNCATE.`,
    };
  }

  // Check forbidden admin/system commands (allow "SET" only inside "UPDATE ... SET")
  for (const kw of FORBIDDEN_KEYWORDS) {
    if (kw === 'SET') {
      if (statementType !== 'UPDATE' && statementType !== 'ALTER' && statementType !== 'CREATE') {
        if (/\bSET\b/.test(upper)) {
          return {
            allowed: false,
            statementType,
            isReadOnly: READ_ONLY_STATEMENTS.has(statementType),
            requiresConfirmation: false,
            error: 'La commande SET de session n’est pas autorisée.',
          };
        }
      }
      continue;
    }
    if (new RegExp(`\\b${kw}\\b`).test(upper)) {
      return {
        allowed: false,
        statementType,
        isReadOnly: READ_ONLY_STATEMENTS.has(statementType),
        requiresConfirmation: false,
        error: `Commande protégée détectée (${kw}). Les opérations système sont bloquées.`,
      };
    }
  }

  // Check forbidden PostgreSQL functions
  const lower = withoutTrailingSemicolon.toLowerCase();
  for (const fn of FORBIDDEN_FUNCTIONS) {
    if (new RegExp(`\\b${fn}\\s*\\(`).test(lower)) {
      return {
        allowed: false,
        statementType,
        isReadOnly: READ_ONLY_STATEMENTS.has(statementType),
        requiresConfirmation: false,
        error: `Fonction PostgreSQL restreinte : ${fn}().`,
      };
    }
  }

  // Block explicit references outside the user's isolated schema
  const schemaRefs = lower.matchAll(/\b([a-z_][a-z0-9_]*)\s*\.\s*[a-z_"*]/g);
  const blockedSchemas = ['public', 'pg_catalog', 'pg_toast', 'pg_temp', 'information_schema'];
  for (const m of schemaRefs) {
    const prefix = m[1];
    if (blockedSchemas.includes(prefix) || (prefix.startsWith('df_ws_') && prefix !== userSchemaName.toLowerCase())) {
      return {
        allowed: false,
        statementType,
        isReadOnly: READ_ONLY_STATEMENTS.has(statementType),
        requiresConfirmation: false,
        error: `Accès au schéma "${prefix}" restreint. Toutes vos requêtes s’exécutent directement dans votre espace PostgreSQL isolé (${userSchemaName}).`,
      };
    }
  }

  // Check read-only safety (including data-modifying CTEs and EXPLAIN ANALYZE on writes)
  const containsWriteKeyword = /\b(INSERT|UPDATE|DELETE|CREATE|ALTER|DROP|TRUNCATE)\b/.test(upper);
  const isReadOnly = READ_ONLY_STATEMENTS.has(statementType) && !containsWriteKeyword;

  if (!isReadOnly && !allowWrite) {
    return {
      allowed: false,
      statementType,
      isReadOnly: false,
      requiresConfirmation: true,
      error: `Mode lecture seule actif : l’instruction ${statementType} est bloquée. Activez « Autoriser écriture / DDL » pour modifier les tables de votre espace PostgreSQL.`,
    };
  }

  const requiresConfirmation =
    statementType === 'DROP' ||
    statementType === 'TRUNCATE' ||
    ((statementType === 'DELETE' || statementType === 'UPDATE') && !/\bWHERE\b/.test(upper));

  return {
    allowed: true,
    statementType,
    isReadOnly,
    requiresConfirmation,
  };
}

function serializeValue(value: unknown): string | number | boolean | null {
  if (value === null || value === undefined) return null;
  if (typeof value === 'boolean' || typeof value === 'number' || typeof value === 'string') return value;
  if (typeof value === 'bigint') return value.toString();
  if (value instanceof Date) return value.toISOString();
  return JSON.stringify(value);
}

function flattenExplainPlan(planObj: Record<string, unknown>, acc: LivePlanNode[] = []): LivePlanNode[] {
  const nodeType = String(planObj['Node Type'] ?? 'Node');
  const relation = planObj['Relation Name'] ? String(planObj['Relation Name']) : String(planObj['Alias'] ?? '—');
  const rows = Number(planObj['Plan Rows'] ?? 0);
  const cost = Number(planObj['Total Cost'] ?? 0);
  const parts: string[] = [];
  if (planObj['Filter']) parts.push(`Filtre : ${String(planObj['Filter'])}`);
  if (planObj['Index Name']) parts.push(`Index : ${String(planObj['Index Name'])}`);
  if (planObj['Join Type']) parts.push(`Jointure : ${String(planObj['Join Type'])}`);
  if (planObj['Hash Cond']) parts.push(`Condition : ${String(planObj['Hash Cond'])}`);
  if (planObj['Sort Key']) parts.push(`Tri : ${JSON.stringify(planObj['Sort Key'])}`);
  if (planObj['Group Key']) parts.push(`Groupement : ${JSON.stringify(planObj['Group Key'])}`);
  if (parts.length === 0) parts.push(`Coût initial : ${String(planObj['Startup Cost'] ?? 0)} · Largeur : ${String(planObj['Plan Width'] ?? 0)} o`);

  acc.push({
    operation: nodeType,
    target: relation,
    estimatedRows: rows,
    estimatedCost: Number(cost.toFixed(2)),
    detail: parts.join(' · '),
  });

  if (Array.isArray(planObj['Plans'])) {
    for (const child of planObj['Plans']) {
      if (child && typeof child === 'object') {
        flattenExplainPlan(child as Record<string, unknown>, acc);
      }
    }
  }
  return acc;
}

export async function ensureWorkspaceSchema(userId: number): Promise<string> {
  const schemaName = getWorkspaceSchemaName(userId);
  await pool.query(`CREATE SCHEMA IF NOT EXISTS ${quoteIdent(schemaName)};`);
  return schemaName;
}

export async function seedEcommerceSandbox(userId: number, reset = false): Promise<{ schemaName: string; tables: string[] }> {
  const schemaName = await ensureWorkspaceSchema(userId);
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL statement_timeout = '10000ms'`);
    await client.query(`SET LOCAL search_path TO ${quoteIdent(schemaName)}`);

    if (reset) {
      await client.query('DROP TABLE IF EXISTS order_items CASCADE;');
      await client.query('DROP TABLE IF EXISTS orders CASCADE;');
      await client.query('DROP TABLE IF EXISTS products CASCADE;');
      await client.query('DROP TABLE IF EXISTS customers CASCADE;');
    }

    await client.query(`
      CREATE TABLE IF NOT EXISTS customers (
        customer_id SERIAL PRIMARY KEY,
        full_name VARCHAR(120) NOT NULL,
        email VARCHAR(160) NOT NULL UNIQUE,
        city VARCHAR(80),
        segment VARCHAR(40) NOT NULL DEFAULT 'standard',
        lifetime_value NUMERIC(10, 2) NOT NULL DEFAULT 0,
        created_at TIMESTAMP NOT NULL DEFAULT NOW()
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS products (
        product_id SERIAL PRIMARY KEY,
        sku VARCHAR(40) NOT NULL UNIQUE,
        name VARCHAR(140) NOT NULL,
        category VARCHAR(60) NOT NULL,
        price NUMERIC(10, 2) NOT NULL CHECK (price >= 0),
        stock INT NOT NULL DEFAULT 0 CHECK (stock >= 0)
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS orders (
        order_id SERIAL PRIMARY KEY,
        customer_id INT NOT NULL REFERENCES customers(customer_id) ON DELETE CASCADE,
        order_date DATE NOT NULL DEFAULT CURRENT_DATE,
        status VARCHAR(30) NOT NULL DEFAULT 'pending',
        city VARCHAR(80),
        amount NUMERIC(10, 2) NOT NULL CHECK (amount >= 0),
        payment_method VARCHAR(30) NOT NULL DEFAULT 'card'
      );
    `);

    await client.query(`
      CREATE TABLE IF NOT EXISTS order_items (
        order_id INT NOT NULL REFERENCES orders(order_id) ON DELETE CASCADE,
        product_id INT NOT NULL REFERENCES products(product_id) ON DELETE RESTRICT,
        quantity INT NOT NULL CHECK (quantity > 0),
        unit_price NUMERIC(10, 2) NOT NULL CHECK (unit_price >= 0),
        PRIMARY KEY (order_id, product_id)
      );
    `);

    await client.query(`CREATE INDEX IF NOT EXISTS idx_orders_customer_id ON orders (customer_id);`);
    await client.query(`CREATE INDEX IF NOT EXISTS idx_orders_status ON orders (status);`);

    const countRes = await client.query<{ cnt: string }>(`SELECT COUNT(*)::text AS cnt FROM customers;`);
    if (Number(countRes.rows[0]?.cnt ?? 0) === 0) {
      await client.query(`
        INSERT INTO customers (full_name, email, city, segment, lifetime_value, created_at) VALUES
          ('Alice Martin', 'alice.martin@exemple.fr', 'Paris', 'enterprise', 4280.00, '2025-01-12 09:30:00'),
          ('Karim Benali', 'karim.benali@exemple.fr', 'Lyon', 'pro', 1640.50, '2025-02-04 14:15:00'),
          ('Sophie Laurent', 'sophie.laurent@exemple.fr', 'Marseille', 'standard', 520.00, '2025-02-18 11:00:00'),
          ('Lucas Bernard', 'lucas.bernard@exemple.fr', 'Bordeaux', 'enterprise', 5890.00, '2025-03-01 16:45:00'),
          ('Nadia Moreau', 'nadia.moreau@exemple.fr', 'Toulouse', 'pro', 1290.00, '2025-03-19 10:20:00'),
          ('Thomas Petit', 'thomas.petit@exemple.fr', 'Nantes', 'standard', 310.00, '2025-04-02 08:50:00')
        ON CONFLICT (email) DO NOTHING;
      `);

      await client.query(`
        INSERT INTO products (sku, name, category, price, stock) VALUES
          ('DF-PRO-01', 'Licence DataForge Pro', 'Logiciel', 490.00, 100),
          ('SQL-KIT-02', 'Kit Audit Performance SQL', 'Formation', 250.00, 45),
          ('ETL-NODE-03', 'Connecteur ETL Haute Perf', 'Infrastructure', 320.00, 60),
          ('DQ-MON-04', 'Module Qualité de Données', 'Logiciel', 190.00, 120),
          ('DB-SUP-05', 'Support Architecture DBA', 'Service', 750.00, 20)
        ON CONFLICT (sku) DO NOTHING;
      `);

      await client.query(`
        INSERT INTO orders (customer_id, order_date, status, city, amount, payment_method) VALUES
          (1, '2025-03-05', 'paid', 'Paris', 740.00, 'card'),
          (1, '2025-04-11', 'paid', 'Paris', 1240.00, 'transfer'),
          (2, '2025-03-15', 'paid', 'Lyon', 490.00, 'card'),
          (2, '2025-04-20', 'pending', 'Lyon', 320.00, 'card'),
          (3, '2025-03-22', 'shipped', 'Marseille', 190.00, 'paypal'),
          (4, '2025-03-29', 'paid', 'Bordeaux', 1500.00, 'transfer'),
          (4, '2025-04-04', 'paid', 'Bordeaux', 810.00, 'card'),
          (5, '2025-04-08', 'cancelled', 'Toulouse', 250.00, 'card'),
          (5, '2025-04-15', 'paid', 'Toulouse', 680.00, 'card'),
          (6, '2025-04-18', 'pending', 'Nantes', 190.00, 'paypal'),
          (3, '2025-04-21', 'paid', 'Marseille', 330.00, 'card'),
          (1, '2025-04-25', 'shipped', 'Paris', 990.00, 'transfer');
      `);

      await client.query(`
        INSERT INTO order_items (order_id, product_id, quantity, unit_price) VALUES
          (1, 1, 1, 490.00), (1, 2, 1, 250.00),
          (2, 1, 1, 490.00), (2, 5, 1, 750.00),
          (3, 1, 1, 490.00),
          (4, 3, 1, 320.00),
          (5, 4, 1, 190.00),
          (6, 5, 2, 750.00),
          (7, 1, 1, 490.00), (7, 3, 1, 320.00),
          (8, 2, 1, 250.00),
          (9, 1, 1, 490.00), (9, 4, 1, 190.00),
          (10, 4, 1, 190.00),
          (11, 2, 1, 250.00), (11, 4, 1, 80.00),
          (12, 3, 2, 320.00), (12, 4, 1, 190.00)
        ON CONFLICT DO NOTHING;
      `);
    }

    await client.query('COMMIT');
    return { schemaName, tables: ['customers', 'products', 'orders', 'order_items'] };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}

export async function introspectSchemaMetadata(schemaName: string) {
  const [tablesRes, colsRes, idxRes, fkRes] = await Promise.all([
    pool.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = $1 AND table_type = 'BASE TABLE'
       ORDER BY table_name;`,
      [schemaName],
    ),
    pool.query<{
      table_name: string;
      column_name: string;
      data_type: string;
      is_nullable: string;
      column_default: string | null;
      is_primary: boolean;
    }>(
      `SELECT
         c.table_name,
         c.column_name,
         c.data_type,
         c.is_nullable,
         c.column_default,
         EXISTS (
           SELECT 1
           FROM information_schema.table_constraints tc
           JOIN information_schema.key_column_usage kcu
             ON tc.constraint_name = kcu.constraint_name
            AND tc.table_schema = kcu.table_schema
           WHERE tc.constraint_type = 'PRIMARY KEY'
             AND tc.table_schema = c.table_schema
             AND tc.table_name = c.table_name
             AND kcu.column_name = c.column_name
         ) AS is_primary
       FROM information_schema.columns c
       WHERE c.table_schema = $1
       ORDER BY c.table_name, c.ordinal_position;`,
      [schemaName],
    ),
    pool.query<{ table_name: string; index_name: string; indexdef: string }>(
      `SELECT tablename AS table_name, indexname AS index_name, indexdef
       FROM pg_indexes
       WHERE schemaname = $1
       ORDER BY tablename, indexname;`,
      [schemaName],
    ),
    pool.query<{
      table_name: string;
      column_name: string;
      foreign_table_name: string;
      foreign_column_name: string;
    }>(
      `SELECT
         tc.table_name,
         kcu.column_name,
         ccu.table_name AS foreign_table_name,
         ccu.column_name AS foreign_column_name
       FROM information_schema.table_constraints tc
       JOIN information_schema.key_column_usage kcu
         ON tc.constraint_name = kcu.constraint_name
        AND tc.table_schema = kcu.table_schema
       JOIN information_schema.constraint_column_usage ccu
         ON ccu.constraint_name = tc.constraint_name
        AND ccu.table_schema = tc.table_schema
       WHERE tc.constraint_type = 'FOREIGN KEY'
         AND tc.table_schema = $1
       ORDER BY tc.table_name, kcu.column_name;`,
      [schemaName],
    ),
  ]);

  const rowCounts: Record<string, number> = {};
  for (const row of tablesRes.rows) {
    if (SAFE_IDENT_RE.test(row.table_name)) {
      const cnt = await pool.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM ${quoteIdent(schemaName)}.${quoteIdent(row.table_name)};`,
      );
      rowCounts[row.table_name] = Number(cnt.rows[0]?.cnt ?? 0);
    }
  }

  return {
    schemaName,
    tables: tablesRes.rows,
    columns: colsRes.rows,
    indexes: idxRes.rows,
    foreignKeys: fkRes.rows,
    rowCounts,
  };
}

export async function previewTableRows(
  userId: number,
  scope: 'sandbox' | 'system',
  tableName: string,
  limit = 50,
): Promise<{ columns: string[]; rows: Record<string, string | number | boolean | null>[]; rowCount: number }> {
  const safeLimit = Math.max(1, Math.min(200, Math.trunc(limit)));

  if (scope === 'sandbox') {
    const schemaName = await ensureWorkspaceSchema(userId);
    const existsRes = await pool.query<{ table_name: string }>(
      `SELECT table_name
       FROM information_schema.tables
       WHERE table_schema = $1 AND table_type = 'BASE TABLE' AND table_name = $2;`,
      [schemaName, tableName],
    );
    const actualTable = existsRes.rows[0]?.table_name;
    if (!actualTable) {
      throw new Error(`Table "${tableName}" introuvable dans votre espace PostgreSQL.`);
    }
    const dataRes = await pool.query(
      `SELECT * FROM ${quoteIdent(schemaName)}.${quoteIdent(actualTable)} LIMIT $1;`,
      [safeLimit],
    );
    const columns = dataRes.fields.map((f) => f.name);
    const rows = dataRes.rows.map((r) => {
      const obj: Record<string, string | number | boolean | null> = {};
      for (const col of columns) obj[col] = serializeValue(r[col]);
      return obj;
    });
    return { columns, rows, rowCount: rows.length };
  }

  // Strictly owner-scoped read on system tables
  if (!ALLOWED_SYSTEM_TABLES.has(tableName)) {
    throw new Error('Table système non autorisée.');
  }

  let dataRes;
  if (tableName === 'users') {
    dataRes = await pool.query(
      `SELECT id, email, display_name, role, created_at, updated_at FROM public.users WHERE id = $1 LIMIT $2;`,
      [userId, safeLimit],
    );
  } else if (tableName === 'projects') {
    dataRes = await pool.query(
      `SELECT id, name, description, environment, created_at, updated_at FROM public.projects WHERE owner_id = $1 ORDER BY updated_at DESC LIMIT $2;`,
      [userId, safeLimit],
    );
  } else if (tableName === 'pipeline_runs') {
    dataRes = await pool.query(
      `SELECT pr.id, pr.pipeline_id, pr.status, pr.rows_processed, pr.issues_detected, pr.duration_ms, pr.executed_at
       FROM public.pipeline_runs pr
       JOIN public.pipelines p ON p.id = pr.pipeline_id
       JOIN public.projects proj ON proj.id = p.project_id
       WHERE proj.owner_id = $1
       ORDER BY pr.executed_at DESC
       LIMIT $2;`,
      [userId, safeLimit],
    );
  } else if (tableName === 'audit_logs') {
    dataRes = await pool.query(
      `SELECT id, project_id, action, target, details_json, created_at
       FROM public.audit_logs
       WHERE user_id = $1
       ORDER BY created_at DESC
       LIMIT $2;`,
      [userId, safeLimit],
    );
  } else {
    dataRes = await pool.query(
      `SELECT t.*
       FROM public.${quoteIdent(tableName)} t
       JOIN public.projects proj ON proj.id = t.project_id
       WHERE proj.owner_id = $1
       LIMIT $2;`,
      [userId, safeLimit],
    );
  }

  const columns = dataRes.fields.map((f) => f.name);
  const rows = dataRes.rows.map((r) => {
    const obj: Record<string, string | number | boolean | null> = {};
    for (const col of columns) obj[col] = serializeValue(r[col]);
    return obj;
  });
  return { columns, rows, rowCount: rows.length };
}

export async function executeSandboxSql(
  userId: number,
  sql: string,
  options: { allowWrite?: boolean; includeExplain?: boolean } = {},
): Promise<{ result: LiveQueryResult; validation: SandboxValidationResult }> {
  const schemaName = await ensureWorkspaceSchema(userId);
  const validation = validateSandboxSql(sql, schemaName, Boolean(options.allowWrite));

  if (!validation.allowed) {
    return {
      validation,
      result: {
        columns: [],
        rows: [],
        rowCount: 0,
        affectedRows: null,
        command: validation.statementType,
        durationMs: 0,
        truncated: false,
        schemaName,
        error: validation.error,
      },
    };
  }

  const cleanSql = sql.trim().replace(/;\s*$/, '');
  const start = performance.now();
  let client: PoolClient | undefined;
  let inTx = false;

  try {
    client = await pool.connect();
    await client.query(validation.isReadOnly ? 'BEGIN READ ONLY' : 'BEGIN');
    inTx = true;
    await client.query(`SET LOCAL statement_timeout = '5000ms'`);
    await client.query(`SET LOCAL search_path TO ${quoteIdent(schemaName)}`);

    let plan: LivePlanNode[] | undefined;
    if (
      options.includeExplain &&
      (validation.statementType === 'SELECT' || validation.statementType === 'WITH') &&
      validation.isReadOnly
    ) {
      const expRes = await client.query(`EXPLAIN (FORMAT JSON) ${cleanSql}`);
      const firstRow = expRes.rows[0] as Record<string, unknown> | undefined;
      const planArray = firstRow?.['QUERY PLAN'];
      if (Array.isArray(planArray) && planArray[0] && typeof planArray[0] === 'object') {
        const rootPlan = (planArray[0] as Record<string, unknown>)['Plan'];
        if (rootPlan && typeof rootPlan === 'object') {
          plan = flattenExplainPlan(rootPlan as Record<string, unknown>);
        }
      }
    }

    const queryRes = await client.query(cleanSql);
    const durationMs = Number((performance.now() - start).toFixed(2));

    if (validation.isReadOnly) {
      await client.query('ROLLBACK');
    } else {
      await client.query('COMMIT');
    }
    inTx = false;

    // Handle direct EXPLAIN (text/json) output neatly
    const MAX_ROWS = 500;
    const rawRows = Array.isArray(queryRes.rows) ? queryRes.rows : [];
    const truncated = rawRows.length > MAX_ROWS;
    const sliced = rawRows.slice(0, MAX_ROWS);
    const columns = queryRes.fields ? queryRes.fields.map((f) => f.name) : [];
    const rows = sliced.map((r) => {
      const obj: Record<string, string | number | boolean | null> = {};
      for (const col of columns) obj[col] = serializeValue(r[col]);
      return obj;
    });

    const isDml = ['INSERT', 'UPDATE', 'DELETE'].includes(validation.statementType);

    return {
      validation,
      result: {
        columns,
        rows,
        rowCount: rows.length,
        affectedRows: isDml ? (queryRes.rowCount ?? 0) : null,
        command: queryRes.command || validation.statementType,
        durationMs,
        truncated,
        schemaName,
        plan,
      },
    };
  } catch (err) {
    if (client && inTx) {
      try {
        await client.query('ROLLBACK');
      } catch {
        // Ignore rollback failure on aborted client
      }
    }
    const pgErr = err as { message?: string; code?: string; detail?: string; hint?: string };
    const details = [pgErr.message, pgErr.detail, pgErr.hint].filter(Boolean).join(' — ');
    return {
      validation,
      result: {
        columns: [],
        rows: [],
        rowCount: 0,
        affectedRows: null,
        command: validation.statementType,
        durationMs: Number((performance.now() - start).toFixed(2)),
        truncated: false,
        schemaName,
        error: details || 'Erreur PostgreSQL lors de l’exécution.',
      },
    };
  } finally {
    client?.release();
  }
}

function mapErdTypeToPg(type: ColumnDataType, isAutoIncrement?: boolean): string {
  if (isAutoIncrement && type === 'int') return 'SERIAL';
  if (isAutoIncrement && type === 'bigint') return 'BIGSERIAL';
  switch (type) {
    case 'int':
      return 'INTEGER';
    case 'bigint':
      return 'BIGINT';
    case 'decimal':
      return 'NUMERIC(12, 2)';
    case 'float':
      return 'DOUBLE PRECISION';
    case 'string':
      return 'VARCHAR(255)';
    case 'text':
      return 'TEXT';
    case 'boolean':
      return 'BOOLEAN';
    case 'date':
      return 'DATE';
    case 'datetime':
      return 'TIMESTAMP';
    case 'uuid':
      return 'UUID';
    case 'json':
      return 'JSONB';
    default:
      return 'TEXT';
  }
}

export async function deployErdToSandbox(
  userId: number,
  tables: SchemaTable[],
  relations: SchemaRelation[],
): Promise<{ schemaName: string; deployedTables: string[]; statementsExecuted: number }> {
  const schemaName = await ensureWorkspaceSchema(userId);
  const statements: string[] = [];
  const deployedTables: string[] = [];

  for (const tbl of tables) {
    if (!SAFE_IDENT_RE.test(tbl.name)) {
      throw new Error(`Nom de table invalide : "${tbl.name}". Utilisez uniquement lettres, chiffres et underscores.`);
    }
    const pkCols = tbl.columns.filter((c) => c.isPrimaryKey).map((c) => c.name);
    const colDefs: string[] = [];
    for (const col of tbl.columns) {
      if (!SAFE_IDENT_RE.test(col.name)) {
        throw new Error(`Nom de colonne invalide : "${col.name}".`);
      }
      const parts = [quoteIdent(col.name), mapErdTypeToPg(col.type, col.isAutoIncrement)];
      if (!col.isNullable && !col.isPrimaryKey) parts.push('NOT NULL');
      if (col.isUnique && !col.isPrimaryKey) parts.push('UNIQUE');
      colDefs.push(parts.join(' '));
    }
    if (pkCols.length > 0 && pkCols.every((c) => SAFE_IDENT_RE.test(c))) {
      colDefs.push(`PRIMARY KEY (${pkCols.map(quoteIdent).join(', ')})`);
    }
    statements.push(`CREATE TABLE IF NOT EXISTS ${quoteIdent(tbl.name)} (\n  ${colDefs.join(',\n  ')}\n);`);
    deployedTables.push(tbl.name);

    for (const idx of tbl.indexes ?? []) {
      if (
        SAFE_IDENT_RE.test(idx.name) &&
        idx.columns.length > 0 &&
        idx.columns.every((c) => SAFE_IDENT_RE.test(c))
      ) {
        const uniqueKw = idx.isUnique ? 'UNIQUE ' : '';
        statements.push(
          `CREATE ${uniqueKw}INDEX IF NOT EXISTS ${quoteIdent(idx.name)} ON ${quoteIdent(tbl.name)} (${idx.columns.map(quoteIdent).join(', ')});`,
        );
      }
    }
  }

  const fkSpecs: Array<{
    fkName: string;
    srcTable: string;
    srcCol: string;
    tgtTable: string;
    tgtCol: string;
    onDelete: 'CASCADE' | 'SET NULL' | 'RESTRICT';
  }> = [];

  for (const rel of relations) {
    const src = tables.find((t) => t.id === rel.sourceTableId);
    const tgt = tables.find((t) => t.id === rel.targetTableId);
    if (!src || !tgt) continue;
    if (
      !SAFE_IDENT_RE.test(src.name) ||
      !SAFE_IDENT_RE.test(tgt.name) ||
      !SAFE_IDENT_RE.test(rel.sourceColumn) ||
      !SAFE_IDENT_RE.test(rel.targetColumn)
    ) {
      continue;
    }
    const fkName = `fk_${src.name}_${rel.sourceColumn}`.slice(0, 60);
    const onDelete = rel.onDelete === 'CASCADE' ? 'CASCADE' : rel.onDelete === 'SET NULL' ? 'SET NULL' : 'RESTRICT';
    fkSpecs.push({ fkName, srcTable: src.name, srcCol: rel.sourceColumn, tgtTable: tgt.name, tgtCol: rel.targetColumn, onDelete });
  }

  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query(`SET LOCAL statement_timeout = '10000ms'`);
    await client.query(`SET LOCAL search_path TO ${quoteIdent(schemaName)}`);
    let statementsExecuted = 0;
    for (const stmt of statements) {
      await client.query(stmt);
      statementsExecuted += 1;
    }
    for (const fk of fkSpecs) {
      const existsRes = await client.query(
        `SELECT 1 FROM pg_constraint WHERE conname = $1 AND connamespace = $2::regnamespace LIMIT 1;`,
        [fk.fkName, schemaName],
      );
      if (existsRes.rowCount === 0) {
        await client.query(
          `ALTER TABLE ${quoteIdent(fk.srcTable)}
             ADD CONSTRAINT ${quoteIdent(fk.fkName)}
             FOREIGN KEY (${quoteIdent(fk.srcCol)})
             REFERENCES ${quoteIdent(fk.tgtTable)} (${quoteIdent(fk.tgtCol)})
             ON DELETE ${fk.onDelete};`,
        );
        statementsExecuted += 1;
      }
    }
    await client.query('COMMIT');
    return { schemaName, deployedTables, statementsExecuted };
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
