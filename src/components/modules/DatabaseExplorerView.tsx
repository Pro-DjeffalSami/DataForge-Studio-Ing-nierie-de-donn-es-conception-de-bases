import React, { useCallback, useEffect, useState } from 'react';
import {
  Database,
  Download,
  Eye,
  KeyRound,
  Loader2,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  Table2,
  TerminalSquare,
  Upload,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase';
import { safeId, triggerFileDownload } from '../../lib/utils';
import type {
  ConnectionProfile,
  DataRow,
  DatabaseEngine,
  DatasetRecord,
  StudioProject,
} from '../../types/studio';
import { Button, DataGridTable, Input, SectionTitle, Select, Surface } from '../ui/primitives';

interface PgSchemaMetadata {
  schemaName: string;
  tables: Array<{ table_name: string }>;
  columns: Array<{
    table_name: string;
    column_name: string;
    data_type: string;
    is_nullable: string;
    is_primary?: boolean;
  }>;
  indexes: Array<{ table_name: string; index_name: string; indexdef: string }>;
  foreignKeys?: Array<{
    table_name: string;
    column_name: string;
    foreign_table_name: string;
    foreign_column_name: string;
  }>;
  rowCounts?: Record<string, number>;
}

interface LivePgMetadata {
  tables: Array<{ table_name: string }>;
  columns: Array<{
    table_name: string;
    column_name: string;
    data_type: string;
    is_nullable: string;
    is_primary?: boolean;
  }>;
  indexes: Array<{ table_name: string; index_name: string; indexdef: string }>;
  foreignKeys?: Array<{
    table_name: string;
    column_name: string;
    foreign_table_name: string;
    foreign_column_name: string;
  }>;
  sandbox?: PgSchemaMetadata;
}

const DEFAULT_PORTS: Record<DatabaseEngine, number> = {
  postgresql: 5432,
  mysql: 3306,
  mariadb: 3306,
  sqlite: 0,
  sqlserver: 1433,
  mongodb: 27017,
};

export function DatabaseExplorerView({
  project,
  isAuthenticated,
  onAddConnection,
  onOpenSqlWithQuery,
  onImportDataset,
  onSignIn,
}: {
  project: StudioProject;
  isAuthenticated: boolean;
  onAddConnection: (conn: ConnectionProfile) => void;
  onOpenSqlWithQuery: (sql: string, mode: 'postgresql_live' | 'dataset_engine') => void;
  onImportDataset: (ds: DatasetRecord) => void;
  onSignIn: () => void;
}) {
  const [selectedConnId, setSelectedConnId] = useState(project.connections[0]?.id ?? '');
  const [showAddForm, setShowAddForm] = useState(false);
  const [testNotice, setTestNotice] = useState<string | null>(null);
  const [livePg, setLivePg] = useState<LivePgMetadata | null>(null);
  const [loadingIntrospect, setLoadingIntrospect] = useState(false);
  const [seeding, setSeeding] = useState(false);
  const [scopeTab, setScopeTab] = useState<'sandbox' | 'system'>('sandbox');

  const [previewTable, setPreviewTable] = useState<{
    scope: 'sandbox' | 'system';
    name: string;
    columns: string[];
    rows: DataRow[];
  } | null>(null);
  const [loadingPreview, setLoadingPreview] = useState(false);

  const [form, setForm] = useState({
    name: '',
    engine: 'postgresql' as DatabaseEngine,
    host: 'localhost',
    port: 5432,
    databaseName: '',
    username: '',
    readOnly: true,
    sslEnabled: true,
  });

  const selectedConn = project.connections.find((c) => c.id === selectedConnId) ?? project.connections[0];

  const runIntrospect = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingIntrospect(true);
    setTestNotice(null);
    try {
      const res = await authFetch('/api/postgres/introspect');
      if (!res.ok) throw new Error('Erreur lors de l’introspection PostgreSQL.');
      const data = (await res.json()) as LivePgMetadata;
      setLivePg(data);
      const sandboxCount = data.sandbox?.tables.length ?? 0;
      setTestNotice(
        `Introspection réussie : ${sandboxCount} table(s) dans votre espace PostgreSQL (${data.sandbox?.schemaName ?? 'df_ws'}) et ${data.tables.length} tables système.`,
      );
    } catch (err) {
      setTestNotice(err instanceof Error ? err.message : 'Échec de la connexion.');
    } finally {
      setLoadingIntrospect(false);
    }
  }, [isAuthenticated]);

  useEffect(() => {
    if (isAuthenticated && selectedConn?.isLiveManaged && !livePg) {
      void runIntrospect();
    }
  }, [isAuthenticated, selectedConn?.isLiveManaged, livePg, runIntrospect]);

  const handleEngineChange = (engine: DatabaseEngine) => {
    setForm((prev) => ({ ...prev, engine, port: DEFAULT_PORTS[engine] }));
  };

  const handleCreateConnection = (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.name.trim() || !form.databaseName.trim() || !form.username.trim()) return;
    const created: ConnectionProfile = {
      id: safeId('conn'),
      name: form.name.trim(),
      engine: form.engine,
      host: form.host.trim() || 'localhost',
      port: Number(form.port) || DEFAULT_PORTS[form.engine],
      databaseName: form.databaseName.trim(),
      username: form.username.trim(),
      readOnly: form.readOnly,
      sslEnabled: form.sslEnabled,
      connectorSupport: form.engine === 'postgresql' ? 'native' : 'extensible',
      status: 'configured',
      tablesCount: 0,
      totalRowsEstimate: 0,
    };
    onAddConnection(created);
    setSelectedConnId(created.id);
    setShowAddForm(false);
    setForm({
      name: '',
      engine: 'postgresql',
      host: 'localhost',
      port: 5432,
      databaseName: '',
      username: '',
      readOnly: true,
      sslEnabled: true,
    });
    setTestNotice('Connexion enregistrée sans mot de passe exposé côté frontend.');
  };

  const handleTestAndIntrospect = async () => {
    if (!selectedConn) return;
    if (selectedConn.isLiveManaged && isAuthenticated) {
      await runIntrospect();
      return;
    }
    if (selectedConn.isLiveManaged && !isAuthenticated) {
      setTestNotice('Connectez-vous avec Google pour exécuter l’introspection et explorer les vraies tables PostgreSQL.');
      return;
    }
    setTestNotice(
      selectedConn.connectorSupport === 'extensible'
        ? `Connecteur ${selectedConn.engine.toUpperCase()} enregistré en architecture extensible (non connecté directement depuis cet environnement sandbox).`
        : 'Profil PostgreSQL validé. En environnement auto-hébergé Docker, les identifiants sont lus côté serveur via variables d’environnement.',
    );
  };

  const handleSeedSandbox = async (reset = false) => {
    if (!isAuthenticated) {
      onSignIn();
      return;
    }
    setSeeding(true);
    try {
      const res = await authFetch('/api/postgres/sandbox/seed', {
        method: 'POST',
        body: JSON.stringify({ reset }),
      });
      const data = (await res.json()) as { sandbox?: PgSchemaMetadata; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Échec de l’initialisation.');
      setLivePg((prev) => (prev ? { ...prev, sandbox: data.sandbox } : prev));
      setScopeTab('sandbox');
      setTestNotice(
        reset
          ? 'Espace PostgreSQL réinitialisé avec les tables e-commerce.'
          : 'Tables e-commerce créées dans PostgreSQL avec clés étrangères, contraintes et index.',
      );
      await runIntrospect();
    } catch (err) {
      setTestNotice(err instanceof Error ? err.message : 'Erreur lors du chargement des tables.');
    } finally {
      setSeeding(false);
    }
  };

  const handlePreviewTable = async (scope: 'sandbox' | 'system', tableName: string) => {
    setLoadingPreview(true);
    try {
      const res = await authFetch(`/api/postgres/tables/${scope}/${encodeURIComponent(tableName)}/preview?limit=100`);
      const data = (await res.json()) as { columns?: string[]; rows?: DataRow[]; error?: string };
      if (!res.ok) throw new Error(data.error ?? 'Impossible de charger les lignes.');
      setPreviewTable({
        scope,
        name: tableName,
        columns: data.columns ?? [],
        rows: data.rows ?? [],
      });
    } catch (err) {
      setTestNotice(err instanceof Error ? err.message : 'Erreur lors de l’aperçu des données.');
    } finally {
      setLoadingPreview(false);
    }
  };

  const handleImportPreviewToDataset = () => {
    if (!previewTable || previewTable.rows.length === 0) return;
    onImportDataset({
      id: safeId('ds_pg'),
      name: `pg_${previewTable.name}`,
      description: `Extrait en direct de PostgreSQL (${previewTable.scope === 'sandbox' ? livePg?.sandbox?.schemaName : 'public'}.${previewTable.name})`,
      sourceFormat: 'sql',
      rows: previewTable.rows,
      updatedAt: new Date().toISOString(),
      cleaningHistory: [],
    });
  };

  const handleExportMetadata = () => {
    const payload = livePg && selectedConn?.isLiveManaged
      ? livePg
      : {
          connection: selectedConn ? { ...selectedConn } : null,
          tables: project.tables,
          relations: project.relations,
        };
    triggerFileDownload(
      JSON.stringify(payload, null, 2),
      `${selectedConn?.databaseName ?? 'schema'}_metadata.json`,
      'application/json',
    );
  };

  const activeMeta =
    scopeTab === 'sandbox'
      ? livePg?.sandbox
      : livePg
        ? {
            schemaName: 'public',
            tables: livePg.tables,
            columns: livePg.columns,
            indexes: livePg.indexes,
            foreignKeys: livePg.foreignKeys,
            rowCounts: undefined,
          }
        : undefined;

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Explorateur de bases de données"
        description="Explorez en direct votre espace PostgreSQL (tables réelles, clés, index, lignes), puis envoyez vos tables dans le Studio SQL ou le Profilage."
        actions={
          <>
            <Button variant="secondary" onClick={handleExportMetadata}>
              <Download className="h-4 w-4" />
              Exporter métadonnées
            </Button>
            <Button variant="primary" onClick={() => setShowAddForm((v) => !v)}>
              <Plus className="h-4 w-4" />
              Nouvelle connexion
            </Button>
          </>
        }
      />

      {showAddForm && (
        <Surface className="p-5">
          <form onSubmit={handleCreateConnection} className="space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Ajouter une configuration de connexion
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Pour des raisons de sécurité, les mots de passe ne sont jamais stockés dans le navigateur ni affichés dans les journaux. Utilisez des secrets serveur en production.
            </p>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nom</label>
                <Input
                  required
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="ex: Entrepôt BI"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Moteur</label>
                <Select value={form.engine} onChange={(e) => handleEngineChange(e.target.value as DatabaseEngine)}>
                  <option value="postgresql">PostgreSQL (natif)</option>
                  <option value="mysql">MySQL (extensible)</option>
                  <option value="mariadb">MariaDB (extensible)</option>
                  <option value="sqlite">SQLite (extensible)</option>
                  <option value="sqlserver">SQL Server (extensible)</option>
                  <option value="mongodb">MongoDB (extensible)</option>
                </Select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Base de données</label>
                <Input
                  required
                  value={form.databaseName}
                  onChange={(e) => setForm({ ...form, databaseName: e.target.value })}
                  placeholder="ex: analytics_prod"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Hôte</label>
                <Input value={form.host} onChange={(e) => setForm({ ...form, host: e.target.value })} />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Port</label>
                <Input
                  type="number"
                  value={form.port}
                  onChange={(e) => setForm({ ...form, port: Number(e.target.value) })}
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Utilisateur</label>
                <Input
                  required
                  value={form.username}
                  onChange={(e) => setForm({ ...form, username: e.target.value })}
                  placeholder="ex: readonly_user"
                />
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-6 text-xs text-slate-700 dark:text-slate-300">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.readOnly}
                  onChange={(e) => setForm({ ...form, readOnly: e.target.checked })}
                />
                Mode lecture seule par défaut
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={form.sslEnabled}
                  onChange={(e) => setForm({ ...form, sslEnabled: e.target.checked })}
                />
                TLS / SSL activé
              </label>
            </div>
            <div className="flex items-center gap-2">
              <Button type="submit" variant="primary" size="sm">Enregistrer la connexion</Button>
              <Button variant="ghost" size="sm" onClick={() => setShowAddForm(false)}>Annuler</Button>
            </div>
          </form>
        </Surface>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
        <Surface className="lg:col-span-4 divide-y divide-slate-100 dark:divide-slate-800 h-fit">
          {project.connections.map((conn) => {
            const active = conn.id === selectedConn?.id;
            return (
              <button
                key={conn.id}
                type="button"
                onClick={() => {
                  setSelectedConnId(conn.id);
                  setTestNotice(null);
                  setPreviewTable(null);
                }}
                className={`w-full text-left px-4 py-3.5 transition-colors cursor-pointer ${
                  active
                    ? 'bg-blue-50/70 dark:bg-blue-950/30'
                    : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    <Database className="h-4 w-4 text-slate-400 shrink-0" />
                    {conn.name}
                  </span>
                </div>
                <p className="mt-1 pl-6 text-xs text-slate-500 dark:text-slate-400">
                  {conn.engine.toUpperCase()} · {conn.connectorSupport === 'native' ? 'Natif' : 'Extensible'} · {conn.readOnly ? 'RO' : 'RW'}
                </p>
              </button>
            );
          })}
        </Surface>

        <div className="lg:col-span-8 space-y-5">
          {selectedConn && (
            <Surface className="p-5 space-y-4">
              <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                <div>
                  <h3 className="text-base font-semibold text-slate-900 dark:text-slate-100">
                    {selectedConn.name}
                  </h3>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400 font-mono">
                    {selectedConn.engine}://{selectedConn.username}@{selectedConn.host}
                    {selectedConn.port > 0 ? `:${selectedConn.port}` : ''}/{selectedConn.databaseName}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {selectedConn.isLiveManaged && isAuthenticated && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => void handleSeedSandbox(Boolean(livePg?.sandbox?.tables.length))}
                      disabled={seeding}
                    >
                      {seeding ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : livePg?.sandbox?.tables.length ? (
                        <RotateCcw className="h-3.5 w-3.5" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5" />
                      )}
                      {livePg?.sandbox?.tables.length ? 'Réinitialiser tables démo' : 'Initialiser tables démo'}
                    </Button>
                  )}
                  <Button size="sm" variant="secondary" onClick={handleTestAndIntrospect} disabled={loadingIntrospect}>
                    <RefreshCw className={`h-3.5 w-3.5 ${loadingIntrospect ? 'animate-spin' : ''}`} />
                    Tester &amp; introspecter
                  </Button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-slate-600 dark:text-slate-400 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
                  {selectedConn.readOnly ? 'Lecture seule par défaut' : 'Écriture autorisée'}
                </span>
                <span>SSL : {selectedConn.sslEnabled ? 'Activé' : 'Désactivé'}</span>
                <span>Support : {selectedConn.connectorSupport === 'native' ? 'Connecteur natif PostgreSQL' : 'Interface extensible (non simulée)'}</span>
              </div>

              {selectedConn.isLiveManaged && !isAuthenticated && (
                <div className="rounded-md bg-blue-50/70 dark:bg-blue-950/30 border border-blue-200 dark:border-blue-900/50 px-3.5 py-2.5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 text-xs text-slate-700 dark:text-slate-200">
                  <span>Connectez-vous avec Google pour parcourir, créer et interroger vos vraies tables PostgreSQL Cloud SQL.</span>
                  <Button size="sm" variant="primary" onClick={onSignIn} className="shrink-0 self-start sm:self-auto">Connexion Google</Button>
                </div>
              )}

              {testNotice && (
                <div className="rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-700 dark:text-slate-300">
                  {testNotice}
                </div>
              )}
            </Surface>
          )}

          {/* Live PostgreSQL introspection results */}
          {livePg && selectedConn?.isLiveManaged ? (
            <Surface className="p-5 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                  <button
                    type="button"
                    onClick={() => {
                      setScopeTab('sandbox');
                      setPreviewTable(null);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      scopeTab === 'sandbox'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    Mon espace SQL ({livePg.sandbox?.tables.length ?? 0})
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setScopeTab('system');
                      setPreviewTable(null);
                    }}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
                      scopeTab === 'system'
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    Tables DataForge ({livePg.tables.length})
                  </button>
                </div>
                <span className="text-xs font-mono text-slate-500">
                  schéma : {activeMeta?.schemaName ?? 'public'}
                </span>
              </div>

              {activeMeta && activeMeta.tables.length === 0 ? (
                <div className="py-6 text-center space-y-3">
                  <p className="text-sm text-slate-600 dark:text-slate-400">
                    Aucune table dans votre espace PostgreSQL <code className="font-mono">{activeMeta.schemaName}</code> pour le moment.
                  </p>
                  <div className="flex flex-wrap items-center justify-center gap-2">
                    <Button size="sm" variant="primary" onClick={() => void handleSeedSandbox(false)} disabled={seeding}>
                      <Sparkles className="h-3.5 w-3.5" />
                      Initialiser les tables e-commerce
                    </Button>
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() =>
                        onOpenSqlWithQuery(
                          'CREATE TABLE IF NOT EXISTS notes (\n  id SERIAL PRIMARY KEY,\n  title TEXT NOT NULL,\n  created_at TIMESTAMP DEFAULT NOW()\n);',
                          'postgresql_live',
                        )
                      }
                    >
                      <TerminalSquare className="h-3.5 w-3.5" />
                      Créer en SQL
                    </Button>
                  </div>
                </div>
              ) : (
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {activeMeta?.tables.map((tbl) => {
                    const cols = activeMeta.columns.filter((c) => c.table_name === tbl.table_name);
                    const idxs = activeMeta.indexes.filter((i) => i.table_name === tbl.table_name);
                    const fks = (activeMeta.foreignKeys ?? []).filter((f) => f.table_name === tbl.table_name);
                    const rowCount = activeMeta.rowCounts?.[tbl.table_name];
                    return (
                      <div key={tbl.table_name} className="py-3.5 space-y-2.5">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <Table2 className="h-4 w-4 text-blue-600 shrink-0" />
                            <span className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                              {tbl.table_name}
                            </span>
                            <span className="text-xs text-slate-500 tabular-nums">
                              {cols.length} cols · {idxs.length} idx
                              {rowCount !== undefined ? ` · ${rowCount} lignes` : ''}
                            </span>
                          </div>
                          <div className="flex items-center gap-1.5">
                            <Button
                              size="sm"
                              variant="secondary"
                              onClick={() => void handlePreviewTable(scopeTab, tbl.table_name)}
                              disabled={loadingPreview}
                            >
                              <Eye className="h-3.5 w-3.5" />
                              Aperçu
                            </Button>
                            {scopeTab === 'sandbox' && (
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() =>
                                  onOpenSqlWithQuery(
                                    `SELECT ${cols.slice(0, 8).map((c) => c.column_name).join(', ') || '*'}\nFROM ${tbl.table_name}\nLIMIT 50;`,
                                    'postgresql_live',
                                  )
                                }
                              >
                                <TerminalSquare className="h-3.5 w-3.5" />
                                SQL
                              </Button>
                            )}
                          </div>
                        </div>

                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-x-4 gap-y-1 pl-6 text-xs">
                          {cols.map((c) => (
                            <div key={c.column_name} className="flex items-center justify-between gap-2 font-mono text-slate-600 dark:text-slate-400">
                              <span className="inline-flex items-center gap-1 truncate">
                                {c.is_primary && <KeyRound className="h-3 w-3 text-amber-600 shrink-0" />}
                                <span className="truncate">{c.column_name}</span>
                              </span>
                              <span className="text-slate-400 shrink-0">{c.data_type}</span>
                            </div>
                          ))}
                        </div>

                        {fks.length > 0 && (
                          <p className="pl-6 text-[11px] font-mono text-blue-700 dark:text-blue-400">
                            FK : {fks.map((f) => `${f.column_name} → ${f.foreign_table_name}.${f.foreign_column_name}`).join(' · ')}
                          </p>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </Surface>
          ) : (
            <Surface className="p-5 space-y-4">
              <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Structure modélisée du projet ({project.tables.length} tables)
              </h4>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <tr>
                      <th className="py-2 pr-4 font-semibold">Table</th>
                      <th className="py-2 pr-4 font-semibold">Colonnes</th>
                      <th className="py-2 pr-4 font-semibold">Clés primaires / étrangères</th>
                      <th className="py-2 font-semibold text-right">Index</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {project.tables.map((t) => {
                      const pks = t.columns.filter((c) => c.isPrimaryKey).map((c) => c.name);
                      const fks = t.columns.filter((c) => c.isForeignKey).map((c) => c.name);
                      return (
                        <tr key={t.id} className="h-10">
                          <td className="py-2 pr-4 font-mono font-semibold text-slate-900 dark:text-slate-100">
                            {t.name}
                          </td>
                          <td className="py-2 pr-4 text-slate-600 dark:text-slate-400 tabular-nums">
                            {t.columns.length}
                          </td>
                          <td className="py-2 pr-4 font-mono text-slate-600 dark:text-slate-400">
                            <span className="inline-flex items-center gap-1">
                              <KeyRound className="h-3 w-3 text-amber-600" />
                              {pks.join(', ') || '—'}
                            </span>
                            {fks.length > 0 && (
                              <span className="ml-2 text-blue-700 dark:text-blue-400">
                                FK: {fks.join(', ')}
                              </span>
                            )}
                          </td>
                          <td className="py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                            {t.indexes.length}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Surface>
          )}

          {/* Real PostgreSQL row preview drawer */}
          {previewTable && (
            <Surface className="p-5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h4 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono">
                    {previewTable.scope === 'sandbox' ? livePg?.sandbox?.schemaName : 'public'}.{previewTable.name} ({previewTable.rows.length} lignes chargées)
                  </h4>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Données lues en direct depuis PostgreSQL Cloud SQL.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  {previewTable.rows.length > 0 && (
                    <Button size="sm" variant="secondary" onClick={handleImportPreviewToDataset}>
                      <Upload className="h-3.5 w-3.5" />
                      Envoyer au Profilage
                    </Button>
                  )}
                  <Button size="sm" variant="ghost" onClick={() => setPreviewTable(null)}>
                    Fermer
                  </Button>
                </div>
              </div>
              <DataGridTable
                rows={previewTable.rows}
                columns={previewTable.columns}
                pageSize={8}
                emptyLabel="Cette table ne contient aucune ligne."
              />
            </Surface>
          )}
        </div>
      </div>
    </div>
  );
}
