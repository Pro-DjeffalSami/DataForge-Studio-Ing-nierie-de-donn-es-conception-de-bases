import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeRelationalNormalization,
  generateDrizzleSchema,
  generatePrismaSchema,
  generateSqlDdl,
  validateSchema,
} from './schemaGenerators';
import { pearsonCorrelation, profileDataset } from './profilingEngine';
import { computeStatisticalScaling, previewCleaningAction } from './cleaningEngine';
import { analyzeSqlQuery, executeSqlOnDatasets } from './sqlEngine';
import { createInitialDemoProjects } from './demoData';
import { validateSandboxSql } from '../db/sandbox.ts';
import {
  SCHEMA_TEMPLATES,
  applySchemaAuditFix,
  auditSchemaArchitecture,
  computeSmartErdLayout,
} from './schemaToolkit';
import { parsePrismaToSchema, parseSqlDdlToSchema } from './schemaParsers';
import type { SchemaRelation, SchemaTable } from '../types/studio';

const demo = createInitialDemoProjects()[0];

test('Prisma generator emits models, relations, indexes, composite @@id, and @map', () => {
  const prisma = generatePrismaSchema(demo.tables, demo.relations, 'postgresql');
  assert.ok(prisma.includes('model User {'));
  assert.ok(prisma.includes('model Order {'));
  assert.ok(prisma.includes('@relation(fields: [userId], references: [id]'));
  assert.ok(prisma.includes('@@id([orderId, productId])'));
  assert.ok(prisma.includes('@@map("orders")'));
});

test('Drizzle generator emits pgTable definitions and foreign keys', () => {
  const drizzle = generateDrizzleSchema(demo.tables, demo.relations);
  assert.ok(drizzle.includes("pgTable(\n  'users'"));
  assert.ok(drizzle.includes('.references(() => users.id'));
  assert.ok(drizzle.includes('export const ordersRelations'));
});

test('SQL DDL generator adapts syntax for PostgreSQL and MySQL', () => {
  const pg = generateSqlDdl(demo.tables, demo.relations, 'postgresql');
  const mysql = generateSqlDdl(demo.tables, demo.relations, 'mysql');
  assert.ok(pg.includes('SERIAL PRIMARY KEY'));
  assert.ok(pg.includes('ALTER TABLE "orders" ADD CONSTRAINT'));
  assert.ok(mysql.includes('INT AUTO_INCREMENT'));
  assert.ok(mysql.includes('CREATE TABLE `users`'));
});

test('Schema validator flags unindexed foreign keys', () => {
  const issues = validateSchema(demo.tables, demo.relations);
  assert.ok(issues.some((i) => i.columnName === 'user_id' && i.severity === 'warning'));
});

test('Relational normalization detects 1NF, 2NF, and 3NF findings', () => {
  const findings = analyzeRelationalNormalization(demo.tables, demo.relations);
  assert.ok(findings.some((f) => f.normalForm === '1NF'));
  assert.ok(findings.some((f) => f.normalForm === '2NF'));
  assert.ok(findings.some((f) => f.normalForm === '3NF'));
});

test('Data profiling computes duplicates, nulls, outliers, and correlations', () => {
  const orders = demo.datasets[0];
  const profile = profileDataset(orders.id, orders.name, orders.rows);
  assert.equal(profile.rowCount, 18);
  assert.equal(profile.duplicateRowCount, 1);
  const emailCol = profile.columns.find((c) => c.name === 'customer_email');
  assert.ok(emailCol);
  assert.equal(emailCol.nullCount, 1);
  assert.ok(emailCol.invalidExamples.includes('email-invalide'));
  const amountCol = profile.columns.find((c) => c.name === 'amount');
  assert.ok(amountCol && amountCol.stats);
  assert.ok(amountCol.outlierCount >= 1);
  assert.ok(profile.quality.overall > 0 && profile.quality.overall <= 100);
});

test('Pearson correlation computes exact positive correlation', () => {
  const r = pearsonCorrelation([1, 2, 3, 4], [2, 4, 6, 8]);
  assert.equal(r, 1);
});

test('Cleaning engine deduplicates, trims whitespace, and standardizes dates with diffs', () => {
  const rows = demo.datasets[0].rows;
  const dedup = previewCleaningAction(rows, 'deduplicate');
  assert.equal(dedup.removedRows, 1);
  assert.equal(dedup.rows.length, rows.length - 1);

  const trimmed = previewCleaningAction(rows, 'trim_whitespace', 'city');
  assert.ok(trimmed.affectedCells >= 2);

  const dates = previewCleaningAction(rows, 'standardize_dates', 'order_date');
  assert.ok(dates.diffs.some((d) => d.before === '03/10/2026' && d.after === '2026-10-03'));
});

test('Statistical scaling produces accurate Min-Max, Z-score, and Robust scaling', () => {
  const rows = [
    { v: 10 },
    { v: 20 },
    { v: 30 },
    { v: 40 },
    { v: 50 },
  ];
  const mm = computeStatisticalScaling(rows, 'v', 'minmax');
  assert.ok(mm);
  assert.equal(mm.summary.afterMin, 0);
  assert.equal(mm.summary.afterMax, 1);

  const zs = computeStatisticalScaling(rows, 'v', 'zscore');
  assert.ok(zs);
  assert.ok(Math.abs(zs.summary.afterMean) < 0.001);

  const rob = computeStatisticalScaling(rows, 'v', 'robust');
  assert.ok(rob);
  assert.equal(rob.parameters.mediane, 30);
});

test('SQL engine executes SELECT with GROUP BY, blocks DROP in read-only, and flags anti-patterns', () => {
  const res = executeSqlOnDatasets(
    'SELECT status, COUNT(*) AS nb, SUM(amount) AS total FROM orders GROUP BY status ORDER BY total DESC LIMIT 5',
    demo.datasets,
  );
  assert.equal(res.error, undefined);
  assert.ok(res.rowCount > 0);
  assert.ok(res.columns.includes('status'));

  const blocked = executeSqlOnDatasets('DROP TABLE orders;', demo.datasets, false);
  assert.ok(blocked.error && blocked.error.includes('lecture seule'));

  const audit = analyzeSqlQuery("SELECT * FROM orders WHERE city LIKE '%par%'", demo.datasets);
  assert.ok(audit.warnings.some((w) => w.id === 'select_star'));
  assert.ok(audit.warnings.some((w) => w.id === 'no_limit'));
  assert.ok(audit.warnings.some((w) => w.id.startsWith('like_lead_')));
});

test('PostgreSQL sandbox SQL validator enforces isolation, read-only default, and blocks escapes', () => {
  const okSelect = validateSandboxSql("SELECT 'public.users' AS note, amount FROM orders WHERE status = 'paid';", 'df_ws_7', false);
  assert.equal(okSelect.allowed, true);
  assert.equal(okSelect.isReadOnly, true);

  const blockedMulti = validateSandboxSql('SELECT 1; DROP TABLE orders;', 'df_ws_7', true);
  assert.equal(blockedMulti.allowed, false);

  const blockedPublic = validateSandboxSql('SELECT * FROM public.users;', 'df_ws_7', true);
  assert.equal(blockedPublic.allowed, false);

  const blockedOtherWs = validateSandboxSql('SELECT * FROM df_ws_99.orders;', 'df_ws_7', true);
  assert.equal(blockedOtherWs.allowed, false);

  const okOwnWs = validateSandboxSql('SELECT * FROM df_ws_7.orders LIMIT 10;', 'df_ws_7', false);
  assert.equal(okOwnWs.allowed, true);

  const blockedFunc = validateSandboxSql('SELECT pg_sleep(10);', 'df_ws_7', true);
  assert.equal(blockedFunc.allowed, false);

  const blockedGrant = validateSandboxSql('GRANT ALL ON orders TO postgres;', 'df_ws_7', true);
  assert.equal(blockedGrant.allowed, false);

  const blockedWriteRo = validateSandboxSql("INSERT INTO products (sku, name, category, price, stock) VALUES ('X', 'Y', 'Z', 1, 1);", 'df_ws_7', false);
  assert.equal(blockedWriteRo.allowed, false);

  const blockedCteWriteRo = validateSandboxSql('WITH d AS (DELETE FROM orders RETURNING *) SELECT * FROM d;', 'df_ws_7', false);
  assert.equal(blockedCteWriteRo.allowed, false);

  const okWrite = validateSandboxSql("UPDATE products SET stock = stock + 1 WHERE sku = 'DF-PRO-01';", 'df_ws_7', true);
  assert.equal(okWrite.allowed, true);
  assert.equal(okWrite.requiresConfirmation, false);

  const destructive = validateSandboxSql('DELETE FROM orders;', 'df_ws_7', true);
  assert.equal(destructive.allowed, true);
  assert.equal(destructive.requiresConfirmation, true);
});

test('Schema health audit flags defects and auto-fixes improve score cleanly', () => {
  const brokenTables = [
    {
      id: 't_parent',
      name: 'ClientAccounts',
      position: { x: 400, y: 0 },
      columns: [
        { id: 'c_email', name: 'email', type: 'string' as const, isPrimaryKey: false, isNullable: false, isUnique: false },
      ],
      indexes: [],
    },
    {
      id: 't_child',
      name: 'invoices',
      position: { x: 0, y: 0 },
      columns: [
        { id: 'i_id', name: 'id', type: 'int' as const, isPrimaryKey: true, isNullable: false, isUnique: true },
        { id: 'i_cid', name: 'client_id', type: 'int' as const, isPrimaryKey: false, isNullable: false, isUnique: false, isForeignKey: true },
        { id: 'i_total', name: 'total_amount', type: 'float' as const, isPrimaryKey: false, isNullable: false, isUnique: false },
      ],
      indexes: [],
    },
  ];
  const brokenRels = [
    {
      id: 'r1',
      name: 'fk_inv_client',
      sourceTableId: 't_child',
      sourceColumn: 'client_id',
      targetTableId: 't_parent',
      targetColumn: 'id',
      cardinality: '1:N' as const,
      onDelete: 'RESTRICT' as const,
    },
  ];

  const initial = auditSchemaArchitecture(brokenTables, brokenRels);
  assert.ok(initial.issues.some((i) => i.fixKind === 'add_pk'));
  assert.ok(initial.issues.some((i) => i.fixKind === 'add_fk_index'));
  assert.ok(initial.issues.some((i) => i.fixKind === 'convert_float_to_decimal'));
  assert.ok(initial.issues.some((i) => i.fixKind === 'add_timestamps'));
  assert.ok(initial.issues.some((i) => i.fixKind === 'add_unique_email'));
  assert.ok(initial.score < 70);

  let nextTables: SchemaTable[] = brokenTables;
  let nextRels: SchemaRelation[] = brokenRels;
  for (const issue of initial.issues) {
    if (issue.fixKind) {
      const updated = applySchemaAuditFix(nextTables, nextRels, issue);
      nextTables = updated.tables;
      nextRels = updated.relations;
    }
  }

  const after = auditSchemaArchitecture(nextTables, nextRels);
  assert.ok(after.score > initial.score);
  assert.equal(after.score, 100);
  assert.equal(after.grade, 'A');
});

test('Topological ERD auto-layout places parent tables to the left of dependent tables', () => {
  const tpl = SCHEMA_TEMPLATES[0];
  const scrambled = tpl.tables.map((t, idx) => ({ ...t, position: { x: 900 - idx * 200, y: 0 } }));
  const laid = computeSmartErdLayout(scrambled, tpl.relations);
  const customers = laid.find((t) => t.name === 'customers')!;
  const orders = laid.find((t) => t.name === 'orders')!;
  const items = laid.find((t) => t.name === 'order_items')!;
  assert.ok(customers.position.x < orders.position.x);
  assert.ok(orders.position.x < items.position.x);
});

test('All starter 3NF schema templates pass health audit with grade A', () => {
  assert.ok(SCHEMA_TEMPLATES.length >= 3);
  for (const tpl of SCHEMA_TEMPLATES) {
    const report = auditSchemaArchitecture(tpl.tables, tpl.relations);
    assert.ok(report.score >= 90, `Template ${tpl.id} scored ${report.score}`);
    assert.equal(report.grade, 'A');
  }
});

test('Prisma parser round-trips generated schema and detects manual model additions', () => {
  const prisma = generatePrismaSchema(demo.tables, demo.relations, 'postgresql');
  const parsed = parsePrismaToSchema(prisma, demo.tables);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.tables.length, demo.tables.length);
  assert.ok(parsed.relations.length >= 3);
  const orderItems = parsed.tables.find((t) => t.name === 'order_items');
  assert.ok(orderItems);
  assert.equal(orderItems.columns.filter((c) => c.isPrimaryKey).length, 2);

  const extended = `${prisma}\nmodel Invoice {\n  id Int @id @default(autoincrement())\n  userId Int @map("user_id")\n  amount Decimal\n  user User @relation(fields: [userId], references: [id], onDelete: Cascade)\n  @@map("invoices")\n}\n`;
  const parsedExt = parsePrismaToSchema(extended, demo.tables);
  assert.equal(parsedExt.ok, true);
  const inv = parsedExt.tables.find((t) => t.name === 'invoices');
  assert.ok(inv);
  assert.ok(inv.columns.some((c) => c.name === 'user_id' && c.isForeignKey));
  assert.ok(parsedExt.relations.some((r) => r.sourceTableId === inv.id && r.onDelete === 'CASCADE'));

  const bad = parsePrismaToSchema('model Broken { id Int', demo.tables);
  assert.equal(bad.ok, false);
});

test('SQL DDL parser round-trips PostgreSQL schema with FKs and indexes', () => {
  const pgDdl = generateSqlDdl(demo.tables, demo.relations, 'postgresql');
  const parsed = parseSqlDdlToSchema(pgDdl, demo.tables);
  assert.equal(parsed.ok, true);
  assert.equal(parsed.tables.length, demo.tables.length);
  assert.ok(parsed.relations.length >= 3);
  const orders = parsed.tables.find((t) => t.name === 'orders');
  assert.ok(orders);
  assert.ok(orders.columns.some((c) => c.name === 'user_id' && c.isForeignKey));
  const users = parsed.tables.find((t) => t.name === 'users');
  assert.ok(users && users.indexes.length >= 1);

  const bad = parseSqlDdlToSchema('SELECT * FROM nothing;', demo.tables);
  assert.equal(bad.ok, false);
});
