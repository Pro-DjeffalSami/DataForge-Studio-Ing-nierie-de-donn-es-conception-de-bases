import type {
  ColumnDataType,
  SchemaColumn,
  SchemaIndex,
  SchemaRelation,
  SchemaTable,
} from '../types/studio';
import { safeId } from './utils';

export type SchemaAuditFixKind =
  | 'add_pk'
  | 'add_fk_index'
  | 'add_timestamps'
  | 'convert_float_to_decimal'
  | 'add_unique_email'
  | 'normalize_name_snake';

export interface SchemaAuditRuleResult {
  id: string;
  category: 'integrity' | 'performance' | 'modeling' | 'naming' | 'types';
  severity: 'critical' | 'warning' | 'info';
  tableId: string;
  tableName: string;
  columnId?: string;
  columnName?: string;
  title: string;
  explanation: string;
  impact: string;
  fixLabel?: string;
  fixKind?: SchemaAuditFixKind;
}

export interface SchemaHealthReport {
  score: number;
  grade: 'A' | 'B' | 'C' | 'D';
  totalChecks: number;
  passedChecks: number;
  metrics: {
    tablesCount: number;
    columnsCount: number;
    relationsCount: number;
    indexesCount: number;
    pkCoveragePercent: number;
    fkIndexedPercent: number;
  };
  issues: SchemaAuditRuleResult[];
}

export interface SchemaTemplate {
  id: string;
  name: string;
  subtitle: string;
  description: string;
  tables: SchemaTable[];
  relations: SchemaRelation[];
}

const MONEY_NAME_RE = /(price|amount|total|cost|salary|fee|balance|tax|discount|revenue|montant|prix|tarif)/i;
const SNAKE_CASE_RE = /^[a-z][a-z0-9_]*$/;

export function toSnakeCase(input: string): string {
  return input
    .trim()
    .replace(/([a-z0-9])([A-Z])/g, '$1_$2')
    .replace(/[^a-zA-Z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .toLowerCase();
}

/**
 * Evaluates a relational ERD schema across integrity, indexing, typing,
 * naming conventions, and normalization criteria with actionable auto-fixes.
 */
export function auditSchemaArchitecture(
  tables: SchemaTable[],
  relations: SchemaRelation[],
): SchemaHealthReport {
  const issues: SchemaAuditRuleResult[] = [];
  let totalChecks = 0;
  let passedChecks = 0;

  let tablesWithPk = 0;
  let totalFks = 0;
  let indexedFks = 0;
  let totalColumns = 0;
  let totalIndexes = 0;

  for (const tbl of tables) {
    totalColumns += tbl.columns.length;
    totalIndexes += tbl.indexes.length;

    // 1. Primary key presence
    totalChecks += 1;
    const hasPk = tbl.columns.some((c) => c.isPrimaryKey);
    if (hasPk) {
      tablesWithPk += 1;
      passedChecks += 1;
    } else {
      issues.push({
        id: `pk_missing_${tbl.id}`,
        category: 'integrity',
        severity: 'critical',
        tableId: tbl.id,
        tableName: tbl.name,
        title: `Clé primaire manquante sur "${tbl.name}"`,
        explanation: 'Sans clé primaire, les lignes ne peuvent pas être identifiées de manière unique ni référencées par une clé étrangère.',
        impact: 'Risque de doublons silencieux, impossible de joindre ou mettre à jour une ligne de façon fiable.',
        fixLabel: 'Ajouter id (PK)',
        fixKind: 'add_pk',
      });
    }

    // 2. Table naming convention (snake_case)
    totalChecks += 1;
    if (SNAKE_CASE_RE.test(tbl.name)) {
      passedChecks += 1;
    } else {
      issues.push({
        id: `table_snake_${tbl.id}`,
        category: 'naming',
        severity: 'info',
        tableId: tbl.id,
        tableName: tbl.name,
        title: `Nom de table hors convention snake_case ("${tbl.name}")`,
        explanation: 'PostgreSQL met les identifiants non cités en minuscules ; utiliser snake_case évite les guillemets obligatoires dans vos requêtes SQL.',
        impact: 'Syntaxe SQL plus lourde et erreurs fréquentes entre ORM et scripts manuels.',
        fixLabel: `Renommer en ${toSnakeCase(tbl.name) || 'table_name'}`,
        fixKind: 'normalize_name_snake',
      });
    }

    // 3. Timestamps audit (created_at / updated_at)
    const isPureJunction =
      tbl.columns.filter((c) => c.isPrimaryKey).length >= 2 &&
      tbl.columns.length <= 4;
    if (!isPureJunction) {
      totalChecks += 1;
      const hasCreated = tbl.columns.some((c) => c.name === 'created_at');
      if (hasCreated) {
        passedChecks += 1;
      } else {
        issues.push({
          id: `timestamps_${tbl.id}`,
          category: 'modeling',
          severity: 'info',
          tableId: tbl.id,
          tableName: tbl.name,
          title: `Horodatage created_at absent sur "${tbl.name}"`,
          explanation: 'Conserver la date de création (et souvent de mise à jour) facilite le débogage, l’audit et les pipelines incrémentaux.',
          impact: 'Difficile de tracer l’historique ou de synchroniser des données par incrément.',
          fixLabel: 'Ajouter created_at & updated_at',
          fixKind: 'add_timestamps',
        });
      }
    }

    // 4. Column-level checks
    for (const col of tbl.columns) {
      // Float used for monetary values
      if (col.type === 'float' && MONEY_NAME_RE.test(col.name)) {
        totalChecks += 1;
        issues.push({
          id: `float_money_${tbl.id}_${col.id}`,
          category: 'types',
          severity: 'warning',
          tableId: tbl.id,
          tableName: tbl.name,
          columnId: col.id,
          columnName: col.name,
          title: `Type float utilisé pour un montant ("${tbl.name}.${col.name}")`,
          explanation: 'Les nombres flottants introduisent des erreurs d’arrondi binaire (ex : 0.1 + 0.2 = 0.30000000000000004).',
          impact: 'Écarts comptables sur les factures, totaux et agrégats financiers.',
          fixLabel: 'Convertir en decimal',
          fixKind: 'convert_float_to_decimal',
        });
      }

      // Email column without unique constraint on entity tables (not orders/logs)
      if (col.name === 'email' && !col.isUnique && !col.isPrimaryKey && !/(order|log|event|audit)/i.test(tbl.name)) {
        totalChecks += 1;
        issues.push({
          id: `uq_email_${tbl.id}_${col.id}`,
          category: 'integrity',
          severity: 'warning',
          tableId: tbl.id,
          tableName: tbl.name,
          columnId: col.id,
          columnName: col.name,
          title: `Contrainte UNIQUE manquante sur "${tbl.name}.email"`,
          explanation: 'Un email servant d’identifiant métier devrait être unique pour éviter les comptes en double.',
          impact: 'Doublons de profils et ambiguïté lors des recherches ou authentifications.',
          fixLabel: 'Rendre unique',
          fixKind: 'add_unique_email',
        });
      }

      // JSON column normalization hint
      if (col.type === 'json' && /(tag|list|items|categories|roles)/i.test(col.name)) {
        totalChecks += 1;
        issues.push({
          id: `norm_json_${tbl.id}_${col.id}`,
          category: 'modeling',
          severity: 'info',
          tableId: tbl.id,
          tableName: tbl.name,
          columnId: col.id,
          columnName: col.name,
          title: `Liste stockée en JSON dans "${tbl.name}.${col.name}"`,
          explanation: 'En 1NF/3NF, stocker des valeurs répétables dans un champ JSON rend les jointures et l’intégrité référentielle plus difficiles.',
          impact: 'Requêtes de filtrage plus complexes ; envisagez une table d’association si ces valeurs sont filtrées souvent.',
        });
      }
    }

    // 5. Foreign key indexing check
    const fkCols = new Set<string>();
    for (const c of tbl.columns) {
      if (c.isForeignKey) fkCols.add(c.name);
    }
    for (const r of relations) {
      if (r.sourceTableId === tbl.id) fkCols.add(r.sourceColumn);
    }

    for (const fkCol of fkCols) {
      totalFks += 1;
      totalChecks += 1;
      const isCoveredByIndex = tbl.indexes.some((idx) => idx.columns[0] === fkCol);
      const isLeadingPk = tbl.columns.find((c) => c.name === fkCol)?.isPrimaryKey &&
        tbl.columns.filter((c) => c.isPrimaryKey)[0]?.name === fkCol;

      if (isCoveredByIndex || isLeadingPk) {
        indexedFks += 1;
        passedChecks += 1;
      } else {
        issues.push({
          id: `fk_idx_${tbl.id}_${fkCol}`,
          category: 'performance',
          severity: 'warning',
          tableId: tbl.id,
          tableName: tbl.name,
          columnName: fkCol,
          title: `Clé étrangère non indexée : "${tbl.name}.${fkCol}"`,
          explanation: 'PostgreSQL ne crée pas automatiquement d’index sur les clés étrangères. Sans index, chaque JOIN ou DELETE côté parent peut déclencher un balayage séquentiel.',
          impact: 'Ralentissement sensible des jointures et risques de verrous longs lors de suppressions.',
          fixLabel: `Créer idx_${tbl.name}_${fkCol}`,
          fixKind: 'add_fk_index',
        });
      }
    }
  }

  // Deduplicate/sort by severity
  const sevRank = { critical: 0, warning: 1, info: 2 };
  issues.sort((a, b) => sevRank[a.severity] - sevRank[b.severity]);

  const penalty = issues.reduce(
    (sum, i) => sum + (i.severity === 'critical' ? 18 : i.severity === 'warning' ? 9 : 3),
    0,
  );
  const score = tables.length === 0 ? 0 : Math.max(0, Math.min(100, 100 - penalty));
  const grade: SchemaHealthReport['grade'] =
    score >= 90 ? 'A' : score >= 75 ? 'B' : score >= 55 ? 'C' : 'D';

  return {
    score,
    grade,
    totalChecks,
    passedChecks,
    metrics: {
      tablesCount: tables.length,
      columnsCount: totalColumns,
      relationsCount: relations.length,
      indexesCount: totalIndexes,
      pkCoveragePercent: tables.length === 0 ? 0 : Math.round((tablesWithPk / tables.length) * 100),
      fkIndexedPercent: totalFks === 0 ? 100 : Math.round((indexedFks / totalFks) * 100),
    },
    issues,
  };
}

/**
 * Applies a single audit fix cleanly and immutably.
 */
export function applySchemaAuditFix(
  tables: SchemaTable[],
  relations: SchemaRelation[],
  issue: SchemaAuditRuleResult,
): { tables: SchemaTable[]; relations: SchemaRelation[] } {
  if (!issue.fixKind) return { tables, relations };

  const nextTables = tables.map((tbl) => {
    if (tbl.id !== issue.tableId) return tbl;

    if (issue.fixKind === 'add_pk') {
      if (tbl.columns.some((c) => c.isPrimaryKey)) return tbl;
      const pkCol: SchemaColumn = {
        id: safeId('col'),
        name: 'id',
        type: 'int',
        isPrimaryKey: true,
        isNullable: false,
        isUnique: true,
        isAutoIncrement: true,
        description: 'Identifiant unique auto-incrémenté',
      };
      return { ...tbl, columns: [pkCol, ...tbl.columns] };
    }

    if (issue.fixKind === 'add_fk_index' && issue.columnName) {
      const idxName = `idx_${tbl.name}_${issue.columnName}`;
      if (tbl.indexes.some((i) => i.name === idxName)) return tbl;
      const idx: SchemaIndex = {
        id: safeId('idx'),
        name: idxName,
        columns: [issue.columnName],
        isUnique: false,
        method: 'btree',
      };
      return { ...tbl, indexes: [...tbl.indexes, idx] };
    }

    if (issue.fixKind === 'add_timestamps') {
      const additions: SchemaColumn[] = [];
      if (!tbl.columns.some((c) => c.name === 'created_at')) {
        additions.push({
          id: safeId('col'),
          name: 'created_at',
          type: 'datetime',
          isPrimaryKey: false,
          isNullable: false,
          isUnique: false,
          defaultValue: 'NOW()',
          description: 'Date de création',
        });
      }
      if (!tbl.columns.some((c) => c.name === 'updated_at')) {
        additions.push({
          id: safeId('col'),
          name: 'updated_at',
          type: 'datetime',
          isPrimaryKey: false,
          isNullable: false,
          isUnique: false,
          defaultValue: 'NOW()',
          description: 'Date de dernière mise à jour',
        });
      }
      return { ...tbl, columns: [...tbl.columns, ...additions] };
    }

    if (issue.fixKind === 'convert_float_to_decimal' && issue.columnId) {
      return {
        ...tbl,
        columns: tbl.columns.map((c) =>
          c.id === issue.columnId ? { ...c, type: 'decimal' as ColumnDataType } : c,
        ),
      };
    }

    if (issue.fixKind === 'add_unique_email' && issue.columnId) {
      return {
        ...tbl,
        columns: tbl.columns.map((c) =>
          c.id === issue.columnId ? { ...c, isUnique: true } : c,
        ),
      };
    }

    if (issue.fixKind === 'normalize_name_snake') {
      const nextName = toSnakeCase(tbl.name) || tbl.name;
      return { ...tbl, name: nextName };
    }

    return tbl;
  });

  return { tables: nextTables, relations };
}

/**
 * Computes a clean left-to-right hierarchical layout based on FK dependency depth:
 * parent entities sit on the left, dependent tables & junction tables sit to the right.
 */
export function computeSmartErdLayout(
  tables: SchemaTable[],
  relations: SchemaRelation[],
): SchemaTable[] {
  if (tables.length === 0) return [];

  const levelMap = new Map<string, number>();
  for (const t of tables) levelMap.set(t.id, 0);

  // Relax levels up to tables.length iterations (safe against cycles)
  for (let pass = 0; pass < tables.length; pass++) {
    let changed = false;
    for (const rel of relations) {
      const targetLevel = levelMap.get(rel.targetTableId) ?? 0;
      const sourceLevel = levelMap.get(rel.sourceTableId) ?? 0;
      if (sourceLevel <= targetLevel && targetLevel + 1 < tables.length) {
        levelMap.set(rel.sourceTableId, targetLevel + 1);
        changed = true;
      }
    }
    if (!changed) break;
  }

  const columnsByLevel = new Map<number, SchemaTable[]>();
  for (const t of tables) {
    const lvl = Math.min(levelMap.get(t.id) ?? 0, 3);
    if (!columnsByLevel.has(lvl)) columnsByLevel.set(lvl, []);
    columnsByLevel.get(lvl)!.push(t);
  }

  const posMap = new Map<string, { x: number; y: number }>();
  const sortedLevels = Array.from(columnsByLevel.keys()).sort((a, b) => a - b);

  const COL_GAP = 320;
  const ROW_GAP = 290;
  sortedLevels.forEach((lvl, colIdx) => {
    const group = columnsByLevel.get(lvl)!;
    group.forEach((tbl, rowIdx) => {
      posMap.set(tbl.id, {
        x: 40 + colIdx * COL_GAP,
        y: 40 + rowIdx * ROW_GAP,
      });
    });
  });

  return tables.map((t) => ({
    ...t,
    position: posMap.get(t.id) ?? t.position,
  }));
}

export const SCHEMA_TEMPLATES: SchemaTemplate[] = [
  {
    id: 'ecommerce_3nf',
    name: 'E-commerce (3NF propre)',
    subtitle: '4 tables · clés composées & index FK',
    description: 'Architecture relationnelle normalisée : clients, commandes, produits et table de liaison order_items avec montants decimal et index complets.',
    tables: [
      {
        id: 'tpl_ec_customers',
        name: 'customers',
        description: 'Clients enregistrés',
        position: { x: 40, y: 60 },
        columns: [
          { id: 'c1', name: 'id', type: 'int', isPrimaryKey: true, isNullable: false, isUnique: true, isAutoIncrement: true },
          { id: 'c2', name: 'email', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: true },
          { id: 'c3', name: 'full_name', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'c4', name: 'city', type: 'string', isPrimaryKey: false, isNullable: true, isUnique: false },
          { id: 'c5', name: 'created_at', type: 'datetime', isPrimaryKey: false, isNullable: false, isUnique: false, defaultValue: 'NOW()' },
        ],
        indexes: [{ id: 'i1', name: 'idx_customers_email', columns: ['email'], isUnique: true, method: 'btree' }],
      },
      {
        id: 'tpl_ec_orders',
        name: 'orders',
        description: 'Commandes clients',
        position: { x: 360, y: 60 },
        columns: [
          { id: 'o1', name: 'id', type: 'int', isPrimaryKey: true, isNullable: false, isUnique: true, isAutoIncrement: true },
          { id: 'o2', name: 'customer_id', type: 'int', isPrimaryKey: false, isNullable: false, isUnique: false, isForeignKey: true, referencesTable: 'customers', referencesColumn: 'id' },
          { id: 'o3', name: 'status', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: false, defaultValue: 'pending' },
          { id: 'o4', name: 'total_amount', type: 'decimal', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'o5', name: 'created_at', type: 'datetime', isPrimaryKey: false, isNullable: false, isUnique: false, defaultValue: 'NOW()' },
        ],
        indexes: [
          { id: 'io1', name: 'idx_orders_customer_id', columns: ['customer_id'], isUnique: false, method: 'btree' },
          { id: 'io2', name: 'idx_orders_status', columns: ['status'], isUnique: false, method: 'btree' },
        ],
      },
      {
        id: 'tpl_ec_products',
        name: 'products',
        description: 'Catalogue produits',
        position: { x: 360, y: 340 },
        columns: [
          { id: 'p1', name: 'id', type: 'int', isPrimaryKey: true, isNullable: false, isUnique: true, isAutoIncrement: true },
          { id: 'p2', name: 'sku', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: true },
          { id: 'p3', name: 'name', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'p4', name: 'price', type: 'decimal', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'p5', name: 'created_at', type: 'datetime', isPrimaryKey: false, isNullable: false, isUnique: false, defaultValue: 'NOW()' },
        ],
        indexes: [{ id: 'ip1', name: 'idx_products_sku', columns: ['sku'], isUnique: true, method: 'btree' }],
      },
      {
        id: 'tpl_ec_items',
        name: 'order_items',
        description: 'Lignes de commande (N:N)',
        position: { x: 680, y: 180 },
        columns: [
          { id: 'oi1', name: 'order_id', type: 'int', isPrimaryKey: true, isNullable: false, isUnique: false, isForeignKey: true, referencesTable: 'orders', referencesColumn: 'id' },
          { id: 'oi2', name: 'product_id', type: 'int', isPrimaryKey: true, isNullable: false, isUnique: false, isForeignKey: true, referencesTable: 'products', referencesColumn: 'id' },
          { id: 'oi3', name: 'quantity', type: 'int', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'oi4', name: 'unit_price', type: 'decimal', isPrimaryKey: false, isNullable: false, isUnique: false },
        ],
        indexes: [{ id: 'ioi1', name: 'idx_order_items_product_id', columns: ['product_id'], isUnique: false, method: 'btree' }],
      },
    ],
    relations: [
      { id: 'r_ec_1', name: 'fk_orders_customer', sourceTableId: 'tpl_ec_orders', sourceColumn: 'customer_id', targetTableId: 'tpl_ec_customers', targetColumn: 'id', cardinality: '1:N', onDelete: 'RESTRICT' },
      { id: 'r_ec_2', name: 'fk_items_order', sourceTableId: 'tpl_ec_items', sourceColumn: 'order_id', targetTableId: 'tpl_ec_orders', targetColumn: 'id', cardinality: '1:N', onDelete: 'CASCADE' },
      { id: 'r_ec_3', name: 'fk_items_product', sourceTableId: 'tpl_ec_items', sourceColumn: 'product_id', targetTableId: 'tpl_ec_products', targetColumn: 'id', cardinality: '1:N', onDelete: 'RESTRICT' },
    ],
  },
  {
    id: 'saas_multitenant',
    name: 'SaaS Multi-tenant',
    subtitle: '4 tables · organisations, rôles & abonnements',
    description: 'Modèle d’application SaaS B2B avec isolation par organisation, membreships typés et facturation mensuelle.',
    tables: [
      {
        id: 'tpl_s_orgs',
        name: 'organizations',
        description: 'Espaces clients B2B',
        position: { x: 40, y: 120 },
        columns: [
          { id: 'so1', name: 'id', type: 'uuid', isPrimaryKey: true, isNullable: false, isUnique: true },
          { id: 'so2', name: 'name', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'so3', name: 'slug', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: true },
          { id: 'so4', name: 'created_at', type: 'datetime', isPrimaryKey: false, isNullable: false, isUnique: false, defaultValue: 'NOW()' },
        ],
        indexes: [{ id: 'iso1', name: 'idx_orgs_slug', columns: ['slug'], isUnique: true, method: 'btree' }],
      },
      {
        id: 'tpl_s_users',
        name: 'users',
        description: 'Comptes utilisateurs',
        position: { x: 40, y: 390 },
        columns: [
          { id: 'su1', name: 'id', type: 'uuid', isPrimaryKey: true, isNullable: false, isUnique: true },
          { id: 'su2', name: 'email', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: true },
          { id: 'su3', name: 'full_name', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'su4', name: 'created_at', type: 'datetime', isPrimaryKey: false, isNullable: false, isUnique: false, defaultValue: 'NOW()' },
        ],
        indexes: [{ id: 'isu1', name: 'idx_users_email', columns: ['email'], isUnique: true, method: 'btree' }],
      },
      {
        id: 'tpl_s_members',
        name: 'memberships',
        description: 'Appartenance & rôle par org',
        position: { x: 370, y: 260 },
        columns: [
          { id: 'sm1', name: 'organization_id', type: 'uuid', isPrimaryKey: true, isNullable: false, isUnique: false, isForeignKey: true, referencesTable: 'organizations', referencesColumn: 'id' },
          { id: 'sm2', name: 'user_id', type: 'uuid', isPrimaryKey: true, isNullable: false, isUnique: false, isForeignKey: true, referencesTable: 'users', referencesColumn: 'id' },
          { id: 'sm3', name: 'role', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: false, defaultValue: 'member' },
        ],
        indexes: [{ id: 'ism1', name: 'idx_memberships_user_id', columns: ['user_id'], isUnique: false, method: 'btree' }],
      },
      {
        id: 'tpl_s_subs',
        name: 'subscriptions',
        description: 'Abonnements facturés',
        position: { x: 370, y: 40 },
        columns: [
          { id: 'ss1', name: 'id', type: 'uuid', isPrimaryKey: true, isNullable: false, isUnique: true },
          { id: 'ss2', name: 'organization_id', type: 'uuid', isPrimaryKey: false, isNullable: false, isUnique: true, isForeignKey: true, referencesTable: 'organizations', referencesColumn: 'id' },
          { id: 'ss3', name: 'plan_name', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'ss4', name: 'monthly_price', type: 'decimal', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'ss5', name: 'status', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'ss6', name: 'created_at', type: 'datetime', isPrimaryKey: false, isNullable: false, isUnique: false, defaultValue: 'NOW()' },
        ],
        indexes: [{ id: 'iss1', name: 'idx_subs_org_id', columns: ['organization_id'], isUnique: true, method: 'btree' }],
      },
    ],
    relations: [
      { id: 'r_s_1', name: 'fk_members_org', sourceTableId: 'tpl_s_members', sourceColumn: 'organization_id', targetTableId: 'tpl_s_orgs', targetColumn: 'id', cardinality: '1:N', onDelete: 'CASCADE' },
      { id: 'r_s_2', name: 'fk_members_user', sourceTableId: 'tpl_s_members', sourceColumn: 'user_id', targetTableId: 'tpl_s_users', targetColumn: 'id', cardinality: '1:N', onDelete: 'CASCADE' },
      { id: 'r_s_3', name: 'fk_subs_org', sourceTableId: 'tpl_s_subs', sourceColumn: 'organization_id', targetTableId: 'tpl_s_orgs', targetColumn: 'id', cardinality: '1:1', onDelete: 'CASCADE' },
    ],
  },
  {
    id: 'booking_billing',
    name: 'Réservation & Facturation',
    subtitle: '3 tables · ressources, créneaux & factures',
    description: 'Idéal pour une plateforme de rendez-vous, location ou gestion de salles avec facturation liée.',
    tables: [
      {
        id: 'tpl_b_resources',
        name: 'resources',
        description: 'Salles, équipements ou praticiens',
        position: { x: 40, y: 120 },
        columns: [
          { id: 'br1', name: 'id', type: 'int', isPrimaryKey: true, isNullable: false, isUnique: true, isAutoIncrement: true },
          { id: 'br2', name: 'name', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'br3', name: 'hourly_rate', type: 'decimal', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'br4', name: 'created_at', type: 'datetime', isPrimaryKey: false, isNullable: false, isUnique: false, defaultValue: 'NOW()' },
        ],
        indexes: [],
      },
      {
        id: 'tpl_b_bookings',
        name: 'bookings',
        description: 'Créneaux réservés',
        position: { x: 360, y: 120 },
        columns: [
          { id: 'bb1', name: 'id', type: 'int', isPrimaryKey: true, isNullable: false, isUnique: true, isAutoIncrement: true },
          { id: 'bb2', name: 'resource_id', type: 'int', isPrimaryKey: false, isNullable: false, isUnique: false, isForeignKey: true, referencesTable: 'resources', referencesColumn: 'id' },
          { id: 'bb3', name: 'starts_at', type: 'datetime', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'bb4', name: 'ends_at', type: 'datetime', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'bb5', name: 'status', type: 'string', isPrimaryKey: false, isNullable: false, isUnique: false, defaultValue: 'confirmed' },
          { id: 'bb6', name: 'created_at', type: 'datetime', isPrimaryKey: false, isNullable: false, isUnique: false, defaultValue: 'NOW()' },
        ],
        indexes: [{ id: 'ibb1', name: 'idx_bookings_resource_id', columns: ['resource_id'], isUnique: false, method: 'btree' }],
      },
      {
        id: 'tpl_b_invoices',
        name: 'invoices',
        description: 'Factures associées',
        position: { x: 680, y: 120 },
        columns: [
          { id: 'bi1', name: 'id', type: 'int', isPrimaryKey: true, isNullable: false, isUnique: true, isAutoIncrement: true },
          { id: 'bi2', name: 'booking_id', type: 'int', isPrimaryKey: false, isNullable: false, isUnique: true, isForeignKey: true, referencesTable: 'bookings', referencesColumn: 'id' },
          { id: 'bi3', name: 'total_amount', type: 'decimal', isPrimaryKey: false, isNullable: false, isUnique: false },
          { id: 'bi4', name: 'paid_at', type: 'datetime', isPrimaryKey: false, isNullable: true, isUnique: false },
          { id: 'bi5', name: 'created_at', type: 'datetime', isPrimaryKey: false, isNullable: false, isUnique: false, defaultValue: 'NOW()' },
        ],
        indexes: [{ id: 'ibi1', name: 'idx_invoices_booking_id', columns: ['booking_id'], isUnique: true, method: 'btree' }],
      },
    ],
    relations: [
      { id: 'r_b_1', name: 'fk_bookings_resource', sourceTableId: 'tpl_b_bookings', sourceColumn: 'resource_id', targetTableId: 'tpl_b_resources', targetColumn: 'id', cardinality: '1:N', onDelete: 'RESTRICT' },
      { id: 'r_b_2', name: 'fk_invoices_booking', sourceTableId: 'tpl_b_invoices', sourceColumn: 'booking_id', targetTableId: 'tpl_b_bookings', targetColumn: 'id', cardinality: '1:1', onDelete: 'RESTRICT' },
    ],
  },
];
