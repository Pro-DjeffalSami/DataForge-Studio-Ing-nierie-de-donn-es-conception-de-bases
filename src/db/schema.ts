import { relations } from 'drizzle-orm';
import {
  boolean,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

export const users = pgTable('users', {
  id: serial('id').primaryKey(),
  uid: text('uid').notNull().unique(),
  email: text('email').notNull(),
  displayName: text('display_name').notNull().default(''),
  role: text('role').notNull().default('engineer'),
  createdAt: timestamp('created_at').defaultNow().notNull(),
  updatedAt: timestamp('updated_at').defaultNow().notNull(),
});

export const projects = pgTable(
  'projects',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .references(() => users.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    environment: text('environment').notNull().default('development'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('projects_owner_idx').on(table.ownerId)],
);

export const dbConnections = pgTable(
  'db_connections',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    engine: text('engine').notNull(),
    host: text('host').notNull(),
    port: integer('port').notNull(),
    databaseName: text('database_name').notNull(),
    username: text('username').notNull(),
    readOnly: boolean('read_only').notNull().default(true),
    sslEnabled: boolean('ssl_enabled').notNull().default(true),
    status: text('status').notNull().default('configured'),
    metadataJson: jsonb('metadata_json').$type<Record<string, unknown>>().default({}),
    lastTestedAt: timestamp('last_tested_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('db_connections_project_idx').on(table.projectId)],
);

export const schemaModels = pgTable(
  'schema_models',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    dialect: text('dialect').notNull().default('postgresql'),
    tablesJson: jsonb('tables_json').$type<unknown[]>().notNull().default([]),
    relationsJson: jsonb('relations_json').$type<unknown[]>().notNull().default([]),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex('schema_models_project_name_idx').on(table.projectId, table.name),
  ],
);

export const datasets = pgTable(
  'datasets',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    sourceFormat: text('source_format').notNull().default('csv'),
    rowCount: integer('row_count').notNull().default(0),
    columnCount: integer('column_count').notNull().default(0),
    qualityScore: integer('quality_score').notNull().default(0),
    rowsJson: jsonb('rows_json').$type<Record<string, unknown>[]>().notNull().default([]),
    cleaningHistoryJson: jsonb('cleaning_history_json')
      .$type<unknown[]>()
      .notNull()
      .default([]),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('datasets_project_idx').on(table.projectId)],
);

export const pipelines = pgTable(
  'pipelines',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull(),
    name: text('name').notNull(),
    description: text('description').notNull().default(''),
    stepsJson: jsonb('steps_json').$type<unknown[]>().notNull().default([]),
    lastRunStatus: text('last_run_status').notNull().default('idle'),
    lastRunAt: timestamp('last_run_at'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
    updatedAt: timestamp('updated_at').defaultNow().notNull(),
  },
  (table) => [index('pipelines_project_idx').on(table.projectId)],
);

export const pipelineRuns = pgTable(
  'pipeline_runs',
  {
    id: serial('id').primaryKey(),
    pipelineId: integer('pipeline_id')
      .references(() => pipelines.id, { onDelete: 'cascade' })
      .notNull(),
    status: text('status').notNull(),
    rowsProcessed: integer('rows_processed').notNull().default(0),
    issuesDetected: integer('issues_detected').notNull().default(0),
    durationMs: integer('duration_ms').notNull().default(0),
    reportJson: jsonb('report_json').$type<Record<string, unknown>>().default({}),
    executedAt: timestamp('executed_at').defaultNow().notNull(),
  },
  (table) => [index('pipeline_runs_pipeline_idx').on(table.pipelineId)],
);

export const diagnostics = pgTable(
  'diagnostics',
  {
    id: serial('id').primaryKey(),
    projectId: integer('project_id')
      .references(() => projects.id, { onDelete: 'cascade' })
      .notNull(),
    title: text('title').notNull(),
    category: text('category').notNull(),
    severity: text('severity').notNull(),
    location: text('location').notNull(),
    probableCause: text('probable_cause').notNull(),
    impact: text('impact').notNull(),
    suggestion: text('suggestion').notNull(),
    fixSql: text('fix_sql').notNull().default(''),
    status: text('status').notNull().default('open'),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('diagnostics_project_idx').on(table.projectId)],
);

export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id').references(() => users.id, { onDelete: 'set null' }),
    projectId: integer('project_id').references(() => projects.id, { onDelete: 'cascade' }),
    action: text('action').notNull(),
    target: text('target').notNull(),
    detailsJson: jsonb('details_json').$type<Record<string, unknown>>().default({}),
    createdAt: timestamp('created_at').defaultNow().notNull(),
  },
  (table) => [index('audit_logs_project_idx').on(table.projectId)],
);

export const usersRelations = relations(users, ({ many }) => ({
  projects: many(projects),
  auditLogs: many(auditLogs),
}));

export const projectsRelations = relations(projects, ({ one, many }) => ({
  owner: one(users, {
    fields: [projects.ownerId],
    references: [users.id],
  }),
  connections: many(dbConnections),
  schemaModels: many(schemaModels),
  datasets: many(datasets),
  pipelines: many(pipelines),
  diagnostics: many(diagnostics),
  auditLogs: many(auditLogs),
}));
