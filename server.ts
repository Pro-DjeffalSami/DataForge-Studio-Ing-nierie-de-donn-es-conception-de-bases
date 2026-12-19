import dotenv from 'dotenv';
dotenv.config();

import express, { type NextFunction, type Request, type Response } from 'express';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import {
  createProjectForUser,
  getOrCreateUser,
  getProjectBundle,
  getProjectOwnedByUser,
  listAuditLogsForProject,
  listProjectsForUser,
  recordAuditLog,
  saveConnectionForProject,
  saveDatasetForProject,
  saveSchemaModelForProject,
} from './src/db/repository.ts';
import {
  deployErdToSandbox,
  ensureWorkspaceSchema,
  executeSandboxSql,
  introspectSchemaMetadata,
  previewTableRows,
  seedEcommerceSandbox,
} from './src/db/sandbox.ts';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import type { SchemaRelation, SchemaTable } from './src/types/studio.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env['PORT'] ?? 3000);
const DOCS_DIR = path.resolve(__dirname, 'docs');
const ALLOWED_DOC_FILES = new Map<string, { file: string; title: string; summary: string }>([
  ['README.md', { file: path.resolve(__dirname, 'README.md'), title: 'README.md', summary: 'Présentation générale, installation, lancement Docker et tests.' }],
  ['ARCHITECTURE.md', { file: path.resolve(DOCS_DIR, 'ARCHITECTURE.md'), title: 'ARCHITECTURE.md', summary: 'Architecture modulaire, flux de données, sécurité et scalabilité.' }],
  ['DATA_QUALITY.md', { file: path.resolve(DOCS_DIR, 'DATA_QUALITY.md'), title: 'DATA_QUALITY.md', summary: 'Profilage, nettoyage, anomalies et métriques de qualité.' }],
  ['DATABASE_MODELING.md', { file: path.resolve(DOCS_DIR, 'DATABASE_MODELING.md'), title: 'DATABASE_MODELING.md', summary: 'Conception relationnelle, dépendances fonctionnelles et 1NF→BCNF.' }],
  ['PRISMA_GUIDE.md', { file: path.resolve(DOCS_DIR, 'PRISMA_GUIDE.md'), title: 'PRISMA_GUIDE.md', summary: 'Guide complet Prisma ORM, relations, migrations et bonnes pratiques.' }],
  ['DRIZZLE_GUIDE.md', { file: path.resolve(DOCS_DIR, 'DRIZZLE_GUIDE.md'), title: 'DRIZZLE_GUIDE.md', summary: 'Approche SQL-first de Drizzle ORM et comparatif avec Prisma.' }],
  ['DATA_ANALYSIS_GUIDE.md', { file: path.resolve(DOCS_DIR, 'DATA_ANALYSIS_GUIDE.md'), title: 'DATA_ANALYSIS_GUIDE.md', summary: 'Statistiques descriptives, scaling et pipelines analytiques.' }],
  ['USER_GUIDE.md', { file: path.resolve(DOCS_DIR, 'USER_GUIDE.md'), title: 'USER_GUIDE.md', summary: 'Guide pas à pas de chaque module de DataForge Studio.' }],
  ['ROADMAP.md', { file: path.resolve(DOCS_DIR, 'ROADMAP.md'), title: 'ROADMAP.md', summary: 'Fonctionnalités opérationnelles, partielles et évolutions futures.' }],
]);

// Security headers
app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  next();
});

app.use(express.json({ limit: '4mb' }));

// Simple in-memory rate limiter for API routes
const rateBucket = new Map<string, { count: number; resetAt: number }>();
app.use('/api', (req, res, next) => {
  const ip = req.ip ?? 'local';
  const now = Date.now();
  const entry = rateBucket.get(ip);
  if (!entry || now > entry.resetAt) {
    rateBucket.set(ip, { count: 1, resetAt: now + 60_000 });
    next();
    return;
  }
  entry.count += 1;
  if (entry.count > 180) {
    res.status(429).json({ error: 'Trop de requêtes. Veuillez patienter une minute.' });
    return;
  }
  next();
});

// Validation schemas
const createProjectSchema = z.object({
  name: z.string().min(2).max(80),
  description: z.string().max(400).default(''),
  environment: z.enum(['development', 'staging', 'production']).default('development'),
});

const createConnectionSchema = z.object({
  name: z.string().min(2).max(80),
  engine: z.enum(['postgresql', 'mysql', 'mariadb', 'sqlite', 'sqlserver', 'mongodb']),
  host: z.string().min(1).max(200),
  port: z.number().int().min(0).max(65535),
  databaseName: z.string().min(1).max(120),
  username: z.string().min(1).max(120),
  readOnly: z.boolean().default(true),
  sslEnabled: z.boolean().default(true),
});

const saveSchemaModelSchema = z.object({
  name: z.string().min(1).max(80),
  dialect: z.string().default('postgresql'),
  tables: z.array(z.record(z.string(), z.unknown())),
  relations: z.array(z.record(z.string(), z.unknown())),
});

const saveDatasetSchema = z.object({
  name: z.string().min(1).max(120),
  sourceFormat: z.enum(['csv', 'json', 'xlsx', 'sql', 'parquet']).default('csv'),
  rows: z.array(z.record(z.string(), z.unknown())).max(5000),
  qualityScore: z.number().min(0).max(100).default(0),
  cleaningHistory: z.array(z.unknown()).default([]),
});

const sandboxQuerySchema = z.object({
  sql: z.string().min(1).max(16_000),
  allowWrite: z.boolean().default(false),
  includeExplain: z.boolean().default(true),
});

const sandboxSeedSchema = z.object({
  reset: z.boolean().default(false),
});

const deployErdSchema = z.object({
  tables: z.array(z.record(z.string(), z.unknown())).min(1).max(60),
  relations: z.array(z.record(z.string(), z.unknown())).max(120),
});

// Public health & documentation routes (never expose secrets or DB internals)
app.get('/api/health', (_req, res) => {
  res.json({ status: 'ok', service: 'dataforge-studio' });
});

app.get('/api/docs', (_req, res) => {
  const list = Array.from(ALLOWED_DOC_FILES.entries()).map(([id, info]) => ({
    id,
    filename: info.title,
    title: info.title.replace('.md', '').replace(/_/g, ' '),
    summary: info.summary,
  }));
  res.json({ docs: list });
});

app.get('/api/docs/:id', async (req, res) => {
  const docId = req.params['id'];
  const entry = ALLOWED_DOC_FILES.get(docId);
  if (!entry) {
    res.status(404).json({ error: 'Document introuvable.' });
    return;
  }
  const resolved = path.resolve(entry.file);
  const rootDir = path.resolve(__dirname);
  if (!resolved.startsWith(rootDir + path.sep)) {
    res.status(403).json({ error: 'Accès refusé.' });
    return;
  }
  try {
    const content = await fs.readFile(resolved, 'utf8');
    res.json({ id: docId, filename: entry.title, content });
  } catch {
    res.status(404).json({ error: 'Fichier de documentation indisponible.' });
  }
});

// Authenticated PostgreSQL live introspection (system metadata + user's isolated workspace schema)
app.get('/api/postgres/introspect', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const sandboxSchemaName = await ensureWorkspaceSchema(user.id);
    const [systemMeta, sandboxMeta] = await Promise.all([
      introspectSchemaMetadata('public'),
      introspectSchemaMetadata(sandboxSchemaName),
    ]);
    res.json({
      engine: 'postgresql',
      tables: systemMeta.tables,
      columns: systemMeta.columns,
      indexes: systemMeta.indexes,
      foreignKeys: systemMeta.foreignKeys,
      sandbox: sandboxMeta,
    });
  } catch (error) {
    console.error('PostgreSQL introspection failed:', error);
    res.status(503).json({ error: 'Impossible d’introspecter le schéma PostgreSQL pour le moment.' });
  }
});

// Seed or reset real e-commerce PostgreSQL tables in the authenticated user's isolated workspace
app.post('/api/postgres/sandbox/seed', requireAuth, async (req: AuthRequest, res) => {
  const parsed = sandboxSeedSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    res.status(400).json({ error: 'Paramètres invalides.' });
    return;
  }
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const seeded = await seedEcommerceSandbox(user.id, parsed.data.reset);
    const metadata = await introspectSchemaMetadata(seeded.schemaName);
    await recordAuditLog(user.id, null, 'postgres.sandbox.seeded', seeded.schemaName, {
      reset: parsed.data.reset,
      tables: seeded.tables,
    });
    res.json({ ...seeded, sandbox: metadata });
  } catch (error) {
    console.error('POST /api/postgres/sandbox/seed error:', error);
    res.status(500).json({ error: 'Impossible d’initialiser le bac à sable PostgreSQL.' });
  }
});

// Deploy ERD schema tables, constraints, foreign keys and indexes into the user's live PostgreSQL workspace
app.post('/api/postgres/sandbox/deploy-schema', requireAuth, async (req: AuthRequest, res) => {
  const parsed = deployErdSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Modèle ERD invalide pour déploiement.' });
    return;
  }
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const deployed = await deployErdToSandbox(
      user.id,
      parsed.data.tables as unknown as SchemaTable[],
      parsed.data.relations as unknown as SchemaRelation[],
    );
    const metadata = await introspectSchemaMetadata(deployed.schemaName);
    await recordAuditLog(user.id, null, 'postgres.sandbox.deploy_schema', deployed.schemaName, {
      tables: deployed.deployedTables,
    });
    res.json({ ...deployed, sandbox: metadata });
  } catch (error) {
    console.error('POST /api/postgres/sandbox/deploy-schema error:', error);
    const message = error instanceof Error ? error.message : 'Échec du déploiement DDL dans PostgreSQL.';
    res.status(400).json({ error: message });
  }
});

// Preview real rows from either the user's PostgreSQL sandbox or owner-scoped system tables
app.get('/api/postgres/tables/:scope/:table/preview', requireAuth, async (req: AuthRequest, res) => {
  const scope = req.params['scope'];
  const tableName = req.params['table'];
  const limitRaw = Number(req.query['limit'] ?? 50);
  if (scope !== 'sandbox' && scope !== 'system') {
    res.status(400).json({ error: 'Portée invalide.' });
    return;
  }
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const preview = await previewTableRows(
      user.id,
      scope,
      tableName,
      Number.isFinite(limitRaw) ? limitRaw : 50,
    );
    res.json({ table: tableName, scope, ...preview });
  } catch (error) {
    console.error('GET /api/postgres/tables preview error:', error);
    const message = error instanceof Error ? error.message : 'Impossible de lire les lignes de cette table.';
    res.status(400).json({ error: message });
  }
});

// Execute live SQL queries (SELECT/WITH/EXPLAIN read-only by default, DML/DDL when explicitly unlocked)
app.post('/api/postgres/query', requireAuth, async (req: AuthRequest, res) => {
  const parsed = sandboxQuerySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Requête SQL invalide.' });
    return;
  }
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const { result, validation } = await executeSandboxSql(user.id, parsed.data.sql, {
      allowWrite: parsed.data.allowWrite,
      includeExplain: parsed.data.includeExplain,
    });
    if (!validation.isReadOnly && validation.allowed && !result.error) {
      await recordAuditLog(user.id, null, `postgres.sql.${validation.statementType.toLowerCase()}`, result.schemaName, {
        affectedRows: result.affectedRows,
      });
    }
    const statusCode = !validation.allowed ? 403 : result.error ? 400 : 200;
    res.status(statusCode).json({ result, validation });
  } catch (error) {
    console.error('POST /api/postgres/query error:', error);
    res.status(500).json({ error: 'Impossible d’exécuter la requête sur PostgreSQL.' });
  }
});

// Authenticated Projects API
app.get('/api/projects', requireAuth, async (req: AuthRequest, res) => {
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const list = await listProjectsForUser(user.id);
    res.json({ projects: list, user: { email: user.email, displayName: user.displayName, role: user.role } });
  } catch (error) {
    console.error('GET /api/projects error:', error);
    res.status(500).json({ error: 'Impossible de récupérer vos projets.' });
  }
});

app.post('/api/projects', requireAuth, async (req: AuthRequest, res) => {
  const parsed = createProjectSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: 'Paramètres de projet invalides.', details: parsed.error.flatten() });
    return;
  }
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const created = await createProjectForUser(user.id, parsed.data);
    await recordAuditLog(user.id, created.id, 'project.created', created.name);
    res.status(201).json({ project: created });
  } catch (error) {
    console.error('POST /api/projects error:', error);
    res.status(500).json({ error: 'Impossible de créer le projet.' });
  }
});

app.get('/api/projects/:id/bundle', requireAuth, async (req: AuthRequest, res) => {
  const projectId = Number(req.params['id']);
  if (!Number.isInteger(projectId) || projectId <= 0) {
    res.status(400).json({ error: 'Identifiant de projet invalide.' });
    return;
  }
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const owned = await getProjectOwnedByUser(projectId, user.id);
    if (!owned) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    const bundle = await getProjectBundle(projectId);
    const logs = await listAuditLogsForProject(projectId);
    res.json({ project: owned, ...bundle, auditLogs: logs });
  } catch (error) {
    console.error('GET /api/projects/:id/bundle error:', error);
    res.status(500).json({ error: 'Impossible de charger les données du projet.' });
  }
});

app.post('/api/projects/:id/connections', requireAuth, async (req: AuthRequest, res) => {
  const projectId = Number(req.params['id']);
  const parsed = createConnectionSchema.safeParse(req.body);
  if (!Number.isInteger(projectId) || !parsed.success) {
    res.status(400).json({ error: 'Paramètres de connexion invalides.' });
    return;
  }
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const owned = await getProjectOwnedByUser(projectId, user.id);
    if (!owned) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    const saved = await saveConnectionForProject(projectId, parsed.data);
    await recordAuditLog(user.id, projectId, 'connection.saved', saved.name, { engine: saved.engine });
    res.status(201).json({ connection: saved });
  } catch (error) {
    console.error('POST /api/projects/:id/connections error:', error);
    res.status(500).json({ error: 'Impossible d’enregistrer la connexion.' });
  }
});

app.put('/api/projects/:id/schema', requireAuth, async (req: AuthRequest, res) => {
  const projectId = Number(req.params['id']);
  const parsed = saveSchemaModelSchema.safeParse(req.body);
  if (!Number.isInteger(projectId) || !parsed.success) {
    res.status(400).json({ error: 'Schéma invalide.' });
    return;
  }
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const owned = await getProjectOwnedByUser(projectId, user.id);
    if (!owned) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    const saved = await saveSchemaModelForProject(
      projectId,
      parsed.data.name,
      parsed.data.dialect,
      parsed.data.tables,
      parsed.data.relations,
    );
    await recordAuditLog(user.id, projectId, 'schema.saved', parsed.data.name);
    res.json({ schemaModel: saved });
  } catch (error) {
    console.error('PUT /api/projects/:id/schema error:', error);
    res.status(500).json({ error: 'Impossible de sauvegarder le schéma.' });
  }
});

app.post('/api/projects/:id/datasets', requireAuth, async (req: AuthRequest, res) => {
  const projectId = Number(req.params['id']);
  const parsed = saveDatasetSchema.safeParse(req.body);
  if (!Number.isInteger(projectId) || !parsed.success) {
    res.status(400).json({ error: 'Jeu de données invalide.' });
    return;
  }
  try {
    const user = await getOrCreateUser(req.user!.uid, req.user!.email ?? '', req.user!.name ?? '');
    const owned = await getProjectOwnedByUser(projectId, user.id);
    if (!owned) {
      res.status(404).json({ error: 'Projet introuvable.' });
      return;
    }
    const saved = await saveDatasetForProject(projectId, {
      name: parsed.data.name,
      sourceFormat: parsed.data.sourceFormat,
      rowsJson: parsed.data.rows,
      qualityScore: parsed.data.qualityScore,
      cleaningHistoryJson: parsed.data.cleaningHistory,
    });
    await recordAuditLog(user.id, projectId, 'dataset.saved', saved.name, { rows: saved.rowCount });
    res.status(201).json({ dataset: saved });
  } catch (error) {
    console.error('POST /api/projects/:id/datasets error:', error);
    res.status(500).json({ error: 'Impossible de sauvegarder le jeu de données.' });
  }
});

// Centralized error handler
app.use((err: Error, _req: Request, res: Response, _next: NextFunction) => {
  console.error('Unhandled API error:', err);
  res.status(500).json({ error: 'Une erreur interne est survenue.' });
});

async function startServer() {
  if (process.env['NODE_ENV'] !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.resolve(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`DataForge Studio running on http://localhost:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start DataForge Studio server:', err);
  process.exit(1);
});
