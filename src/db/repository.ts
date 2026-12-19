import { desc, eq } from 'drizzle-orm';
import { db } from './index.ts';
import {
  auditLogs,
  datasets,
  dbConnections,
  diagnostics,
  pipelineRuns,
  pipelines,
  projects,
  schemaModels,
  users,
} from './schema.ts';

export async function getOrCreateUser(uid: string, email: string, displayName = '') {
  try {
    const result = await db
      .insert(users)
      .values({ uid, email, displayName })
      .onConflictDoUpdate({
        target: users.uid,
        set: { email, displayName: displayName || undefined, updatedAt: new Date() },
      })
      .returning();
    return result[0];
  } catch (error) {
    console.error('Database user upsert failed:', error);
    throw new Error('Impossible de synchroniser le compte utilisateur.', { cause: error });
  }
}

export async function listProjectsForUser(userId: number) {
  try {
    return await db
      .select()
      .from(projects)
      .where(eq(projects.ownerId, userId))
      .orderBy(desc(projects.updatedAt));
  } catch (error) {
    console.error('Failed to list projects:', error);
    throw new Error('Impossible de charger les projets.', { cause: error });
  }
}

export async function createProjectForUser(
  userId: number,
  data: { name: string; description: string; environment: string },
) {
  try {
    const [created] = await db
      .insert(projects)
      .values({
        ownerId: userId,
        name: data.name,
        description: data.description,
        environment: data.environment,
      })
      .returning();
    return created;
  } catch (error) {
    console.error('Failed to create project:', error);
    throw new Error('Impossible de créer le projet.', { cause: error });
  }
}

export async function getProjectOwnedByUser(projectId: number, userId: number) {
  try {
    const [proj] = await db.select().from(projects).where(eq(projects.id, projectId));
    if (!proj || proj.ownerId !== userId) return null;
    return proj;
  } catch (error) {
    console.error('Failed to fetch project:', error);
    throw new Error('Erreur lors de la lecture du projet.', { cause: error });
  }
}

export async function getProjectBundle(projectId: number) {
  try {
    const [conns, schemas, ds, pipes, diags] = await Promise.all([
      db.select({
        id: dbConnections.id,
        name: dbConnections.name,
        engine: dbConnections.engine,
        host: dbConnections.host,
        port: dbConnections.port,
        databaseName: dbConnections.databaseName,
        username: dbConnections.username,
        readOnly: dbConnections.readOnly,
        sslEnabled: dbConnections.sslEnabled,
        status: dbConnections.status,
        metadataJson: dbConnections.metadataJson,
        lastTestedAt: dbConnections.lastTestedAt,
      }).from(dbConnections).where(eq(dbConnections.projectId, projectId)),
      db.select().from(schemaModels).where(eq(schemaModels.projectId, projectId)),
      db.select().from(datasets).where(eq(datasets.projectId, projectId)),
      db.select().from(pipelines).where(eq(pipelines.projectId, projectId)),
      db.select().from(diagnostics).where(eq(diagnostics.projectId, projectId)),
    ]);
    return { connections: conns, schemaModels: schemas, datasets: ds, pipelines: pipes, diagnostics: diags };
  } catch (error) {
    console.error('Failed to load project bundle:', error);
    throw new Error('Impossible de charger les ressources du projet.', { cause: error });
  }
}

export async function saveSchemaModelForProject(
  projectId: number,
  name: string,
  dialect: string,
  tablesJson: unknown[],
  relationsJson: unknown[],
) {
  try {
    const [saved] = await db
      .insert(schemaModels)
      .values({ projectId, name, dialect, tablesJson, relationsJson })
      .onConflictDoUpdate({
        target: [schemaModels.projectId, schemaModels.name],
        set: { dialect, tablesJson, relationsJson, updatedAt: new Date() },
      })
      .returning();
    return saved;
  } catch (error) {
    console.error('Failed to save schema model:', error);
    throw new Error('Impossible de sauvegarder le modèle de schéma.', { cause: error });
  }
}

export async function saveConnectionForProject(
  projectId: number,
  data: {
    name: string;
    engine: string;
    host: string;
    port: number;
    databaseName: string;
    username: string;
    readOnly: boolean;
    sslEnabled: boolean;
  },
) {
  try {
    const [saved] = await db
      .insert(dbConnections)
      .values({
        projectId,
        name: data.name,
        engine: data.engine,
        host: data.host,
        port: data.port,
        databaseName: data.databaseName,
        username: data.username,
        readOnly: data.readOnly,
        sslEnabled: data.sslEnabled,
        status: 'configured',
      })
      .returning({
        id: dbConnections.id,
        name: dbConnections.name,
        engine: dbConnections.engine,
        host: dbConnections.host,
        port: dbConnections.port,
        databaseName: dbConnections.databaseName,
        username: dbConnections.username,
        readOnly: dbConnections.readOnly,
        sslEnabled: dbConnections.sslEnabled,
        status: dbConnections.status,
      });
    return saved;
  } catch (error) {
    console.error('Failed to save connection:', error);
    throw new Error('Impossible d’enregistrer la connexion.', { cause: error });
  }
}

export async function saveDatasetForProject(
  projectId: number,
  data: {
    name: string;
    sourceFormat: string;
    rowsJson: Record<string, unknown>[];
    qualityScore: number;
    cleaningHistoryJson: unknown[];
  },
) {
  try {
    const colCount = data.rowsJson.length > 0 ? Object.keys(data.rowsJson[0]).length : 0;
    const [saved] = await db
      .insert(datasets)
      .values({
        projectId,
        name: data.name,
        sourceFormat: data.sourceFormat,
        rowCount: data.rowsJson.length,
        columnCount: colCount,
        qualityScore: Math.round(data.qualityScore),
        rowsJson: data.rowsJson,
        cleaningHistoryJson: data.cleaningHistoryJson,
      })
      .returning();
    return saved;
  } catch (error) {
    console.error('Failed to save dataset:', error);
    throw new Error('Impossible de sauvegarder le jeu de données.', { cause: error });
  }
}

export async function recordAuditLog(
  userId: number,
  projectId: number | null,
  action: string,
  target: string,
  detailsJson: Record<string, unknown> = {},
) {
  try {
    await db.insert(auditLogs).values({ userId, projectId, action, target, detailsJson });
  } catch (error) {
    console.error('Audit log insert failed:', error);
  }
}

export async function listAuditLogsForProject(projectId: number) {
  try {
    return await db
      .select()
      .from(auditLogs)
      .where(eq(auditLogs.projectId, projectId))
      .orderBy(desc(auditLogs.createdAt))
      .limit(50);
  } catch (error) {
    console.error('Failed to list audit logs:', error);
    return [];
  }
}

export async function recordPipelineRun(
  pipelineId: number,
  status: string,
  rowsProcessed: number,
  issuesDetected: number,
  durationMs: number,
  reportJson: Record<string, unknown>,
) {
  try {
    const [run] = await db
      .insert(pipelineRuns)
      .values({ pipelineId, status, rowsProcessed, issuesDetected, durationMs, reportJson })
      .returning();
    await db
      .update(pipelines)
      .set({ lastRunStatus: status, lastRunAt: new Date(), updatedAt: new Date() })
      .where(eq(pipelines.id, pipelineId));
    return run;
  } catch (error) {
    console.error('Failed to record pipeline run:', error);
    throw new Error('Impossible d’enregistrer l’exécution du pipeline.', { cause: error });
  }
}
