import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Database,
  Download,
  Loader2,
  LogIn,
  Play,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Table2,
  Wand2,
} from 'lucide-react';
import { authFetch } from '../../lib/firebase';
import { analyzeSqlQuery, executeSqlOnDatasets, formatSqlQuery } from '../../lib/sqlEngine';
import { rowsToCsv, triggerFileDownload } from '../../lib/utils';
import type { DataRow, SqlPlanNode, StudioProject } from '../../types/studio';
import { Button, DataGridTable, SectionTitle, SeverityText, Surface, Textarea } from '../ui/primitives';

interface LiveSchemaInfo {
  schemaName: string;
  tables: Array<{ table_name: string }>;
  columns: Array<{ table_name: string; column_name: string; data_type: string; is_primary?: boolean }>;
  rowCounts: Record<string, number>;
}

interface LiveQueryApiResponse {
  result: {
    columns: string[];
    rows: DataRow[];
    rowCount: number;
    affectedRows: number | null;
    command: string;
    durationMs: number;
    truncated: boolean;
    schemaName: string;
    plan?: SqlPlanNode[];
    error?: string;
  };
  validation?: {
    allowed: boolean;
    statementType: string;
    isReadOnly: boolean;
    requiresConfirmation: boolean;
    error?: string;
  };
  error?: string;
}

const LOCAL_SAMPLE_QUERIES = [
  {
    label: 'Chiffre d’affaires par statut',
    sql: 'SELECT status, COUNT(*) AS nb_commandes, SUM(amount) AS total_eur\nFROM orders\nGROUP BY status\nORDER BY total_eur DESC\nLIMIT 10;',
  },
  {
    label: 'Commandes > 200 €',
    sql: 'SELECT order_id, customer_email, city, amount\nFROM orders\nWHERE amount > 200\nORDER BY amount DESC\nLIMIT 10;',
  },
  {
    label: 'Test audit anti-pattern',
    sql: "SELECT * FROM orders WHERE city LIKE '%par%';",
  },
  {
    label: 'Clients VIP & Enterprise',
    sql: "SELECT full_name, email, segment, lifetime_value\nFROM customers\nWHERE lifetime_value >= 1200\nORDER BY lifetime_value DESC\nLIMIT 10;",
  },
  {
    label: 'Test blocage DROP',
    sql: 'DROP TABLE orders;',
  },
];

const PG_SAMPLE_QUERIES = [
  {
    label: 'Jointure commandes × clients',
    sql: `SELECT c.full_name, c.segment, COUNT(o.order_id) AS nb_commandes, SUM(o.amount) AS total_eur
FROM customers c
INNER JOIN orders o ON o.customer_id = c.customer_id
GROUP BY c.customer_id, c.full_name, c.segment
ORDER BY total_eur DESC
LIMIT 20;`,
  },
  {
    label: 'Détail lignes par produit',
    sql: `SELECT p.name, p.category, SUM(oi.quantity) AS unites, SUM(oi.quantity * oi.unit_price) AS ca_eur
FROM order_items oi
JOIN products p ON p.product_id = oi.product_id
GROUP BY p.product_id, p.name, p.category
ORDER BY ca_eur DESC;`,
  },
  {
    label: 'CTE (WITH) panier moyen',
    sql: `WITH paid_orders AS (
  SELECT customer_id, amount
  FROM orders
  WHERE status = 'paid'
)
SELECT customer_id, COUNT(*) AS commandes_payees, ROUND(AVG(amount), 2) AS panier_moyen
FROM paid_orders
GROUP BY customer_id
ORDER BY panier_moyen DESC;`,
  },
  {
    label: 'INSERT réel (activer écriture)',
    sql: `INSERT INTO products (sku, name, category, price, stock)
VALUES ('AI-TEST-99', 'Connecteur Test Live', 'Service', 149.00, 10)
RETURNING product_id, sku, name, price;`,
  },
  {
    label: 'UPDATE réel (activer écriture)',
    sql: `UPDATE products
SET stock = stock + 5
WHERE sku = 'AI-TEST-99'
RETURNING sku, name, stock;`,
  },
  {
    label: 'CREATE TABLE réel (activer écriture)',
    sql: `CREATE TABLE IF NOT EXISTS notes_sql (
  id SERIAL PRIMARY KEY,
  titre VARCHAR(120) NOT NULL,
  created_at TIMESTAMP NOT NULL DEFAULT NOW()
);`,
  },
];

export function SqlStudioView({
  project,
  isAuthenticated,
  initialQuery,
  initialMode,
  onClearInitialQuery,
  onSignIn,
  onNotify,
}: {
  project: StudioProject;
  isAuthenticated: boolean;
  initialQuery?: string | null;
  initialMode?: 'postgresql_live' | 'dataset_engine' | null;
  onClearInitialQuery?: () => void;
  onSignIn: () => void;
  onNotify?: (msg: string) => void;
}) {
  const [mode, setMode] = useState<'postgresql_live' | 'dataset_engine'>(
    initialMode ?? (isAuthenticated ? 'postgresql_live' : 'dataset_engine'),
  );
  const [query, setQuery] = useState<string>(
    initialQuery || (isAuthenticated ? PG_SAMPLE_QUERIES[0].sql : LOCAL_SAMPLE_QUERIES[0].sql),
  );
  const [allowWrite, setAllowWrite] = useState(false);
  const [activeTab, setActiveTab] = useState<'results' | 'audit' | 'plan'>('results');
  const [running, setRunning] = useState(false);
  const [confirmPending, setConfirmPending] = useState<string | null>(null);

  // Live PostgreSQL metadata state
  const [pgSchema, setPgSchema] = useState<LiveSchemaInfo | null>(null);
  const [loadingSchema, setLoadingSchema] = useState(false);
  const [seeding, setSeeding] = useState(false);

  // Unified result display
  const [resultRows, setResultRows] = useState<DataRow[]>([]);
  const [resultColumns, setResultColumns] = useState<string[]>([]);
  const [resultRowCount, setResultRowCount] = useState(0);
  const [affectedRows, setAffectedRows] = useState<number | null>(null);
  const [resultCommand, setResultCommand] = useState('SELECT');
  const [resultDurationMs, setResultDurationMs] = useState(0);
  const [resultTruncated, setResultTruncated] = useState(false);
  const [resultError, setResultError] = useState<string | null>(null);
  const [resultSourceLabel, setResultSourceLabel] = useState('moteur local');
  const [resultPlan, setResultPlan] = useState<SqlPlanNode[]>([]);
  const [planIsRealPg, setPlanIsRealPg] = useState(false);

  const liveAnalysis = useMemo(() => analyzeSqlQuery(query, project.datasets), [query, project.datasets]);

  const loadPgSchema = useCallback(async () => {
    if (!isAuthenticated) return;
    setLoadingSchema(true);
    try {
      const res = await authFetch('/api/postgres/introspect');
      if (!res.ok) throw new Error('Erreur lors du chargement des tables PostgreSQL.');
      const data = (await res.json()) as { sandbox?: LiveSchemaInfo };
      if (data.sandbox) {
        setPgSchema(data.sandbox);
      }
    } catch (err) {
      setResultError(err instanceof Error ? err.message : 'Impossible de contacter PostgreSQL.');
    } finally {
      setLoadingSchema(false);
    }
  }, [isAuthenticated]);

  // Apply initial jump from DB Explorer
  useEffect(() => {
    if (initialMode) setMode(initialMode);
    if (initialQuery) {
      setQuery(initialQuery);
      onClearInitialQuery?.();
    }
  }, [initialMode, initialQuery, onClearInitialQuery]);

  // Switch cleanly when auth state changes
  useEffect(() => {
    if (isAuthenticated) {
      void loadPgSchema();
    } else {
      setPgSchema(null);
    }
  }, [isAuthenticated, loadPgSchema]);

  // Run initial local query on first mount when in local mode
  useEffect(() => {
    if (mode === 'dataset_engine' && resultRows.length === 0 && !resultError && !running) {
      const res = executeSqlOnDatasets(LOCAL_SAMPLE_QUERIES[0].sql, project.datasets, false);
      setResultRows(res.rows);
      setResultColumns(res.columns);
      setResultRowCount(res.rowCount);
      setResultDurationMs(res.durationMs);
      setResultCommand(res.analysis.statementType);
      setResultSourceLabel('moteur local');
      setResultPlan(res.analysis.plan);
      setPlanIsRealPg(false);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const executeLocal = (sqlToRun: string) => {
    const res = executeSqlOnDatasets(sqlToRun, project.datasets, allowWrite);
    setResultRows(res.rows);
    setResultColumns(res.columns);
    setResultRowCount(res.rowCount);
    setAffectedRows(null);
    setResultCommand(res.analysis.statementType);
    setResultDurationMs(res.durationMs);
    setResultTruncated(false);
    setResultError(res.error ?? null);
    setResultSourceLabel('moteur local (démo)');
    setResultPlan(res.analysis.plan);
    setPlanIsRealPg(false);
    setActiveTab(res.error ? 'audit' : 'results');
  };

  const executeLivePg = async (sqlToRun: string, skipConfirm = false) => {
    if (!isAuthenticated) {
      setResultError('Connectez-vous avec Google pour exécuter cette requête directement sur PostgreSQL Cloud SQL.');
      return;
    }

    const upper = sqlToRun.trim().toUpperCase();
    const isDestructive =
      upper.startsWith('DROP ') ||
      upper.startsWith('TRUNCATE ') ||
      ((upper.startsWith('DELETE ') || upper.startsWith('UPDATE ')) && !/\bWHERE\b/.test(upper));

    if (allowWrite && isDestructive && !skipConfirm) {
      setConfirmPending(sqlToRun);
      return;
    }

    setConfirmPending(null);
    setRunning(true);
    setResultError(null);
    try {
      const res = await authFetch('/api/postgres/query', {
        method: 'POST',
        body: JSON.stringify({
          sql: sqlToRun,
          allowWrite,
          includeExplain: true,
        }),
      });
      const data = (await res.json()) as LiveQueryApiResponse;
      if (!data.result) {
        setResultError(data.error ?? 'Échec d’exécution PostgreSQL.');
        setResultRows([]);
        setResultColumns([]);
        setResultRowCount(0);
        return;
      }

      const r = data.result;
      setResultRows(r.rows ?? []);
      setResultColumns(r.columns ?? []);
      setResultRowCount(r.rowCount ?? 0);
      setAffectedRows(r.affectedRows ?? null);
      setResultCommand(r.command ?? 'SQL');
      setResultDurationMs(r.durationMs ?? 0);
      setResultTruncated(Boolean(r.truncated));
      setResultError(r.error ?? null);
      setResultSourceLabel(`PostgreSQL (${r.schemaName})`);

      if (r.plan && r.plan.length > 0) {
        setResultPlan(r.plan);
        setPlanIsRealPg(true);
      } else {
        setResultPlan(liveAnalysis.plan);
        setPlanIsRealPg(false);
      }

      setActiveTab(r.error ? 'results' : 'results');

      // Refresh live schema table list & row counts after write/DDL operations
      if (allowWrite && !r.error && ['INSERT', 'UPDATE', 'DELETE', 'CREATE', 'ALTER', 'DROP', 'TRUNCATE'].includes(r.command.toUpperCase())) {
        void loadPgSchema();
      }
    } catch (err) {
      setResultError(err instanceof Error ? err.message : 'Erreur réseau lors de l’appel PostgreSQL.');
    } finally {
      setRunning(false);
    }
  };

  const handleRun = () => {
    if (mode === 'postgresql_live') {
      void executeLivePg(query);
    } else {
      executeLocal(query);
    }
  };

  const handleSeedSandbox = async (reset = false) => {
    if (!isAuthenticated) {
      onSignIn();
      return;
    }
    setSeeding(true);
    setResultError(null);
    try {
      const res = await authFetch('/api/postgres/sandbox/seed', {
        method: 'POST',
        body: JSON.stringify({ reset }),
      });
      const data = (await res.json()) as { sandbox?: LiveSchemaInfo; error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Échec d’initialisation du bac à sable.');
      }
      if (data.sandbox) setPgSchema(data.sandbox);
      onNotify?.(
        reset
          ? 'Tables PostgreSQL réinitialisées avec succès (customers, products, orders, order_items).'
          : 'Tables e-commerce créées dans PostgreSQL (customers, products, orders, order_items).',
      );
      const q = PG_SAMPLE_QUERIES[0].sql;
      setQuery(q);
      void executeLivePg(q, true);
    } catch (err) {
      setResultError(err instanceof Error ? err.message : 'Impossible d’initialiser la base.');
    } finally {
      setSeeding(false);
    }
  };

  const handleFormat = () => setQuery(formatSqlQuery(query));

  const handleExportCsv = () => {
    if (!resultRows.length) return;
    triggerFileDownload(rowsToCsv(resultRows, resultColumns), 'sql_result.csv', 'text/csv;charset=utf-8');
  };

  const samples = mode === 'postgresql_live' ? PG_SAMPLE_QUERIES : LOCAL_SAMPLE_QUERIES;

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Studio SQL & exécution réelle"
        description="Interrogez et manipulez directement votre base PostgreSQL isolée (Cloud SQL) ou testez sur les jeux locaux de démonstration."
        actions={
          <>
            <Button variant="secondary" onClick={handleFormat}>
              <Wand2 className="h-4 w-4" />
              Formater
            </Button>
            <Button
              variant="primary"
              onClick={handleRun}
              disabled={running || (mode === 'postgresql_live' && !isAuthenticated)}
            >
              {running ? <Loader2 className="h-4 w-4 animate-spin" /> : <Play className="h-4 w-4" />}
              {mode === 'postgresql_live' ? 'Exécuter sur PostgreSQL' : 'Exécuter en local'}
            </Button>
          </>
        }
      />

      {/* Engine Mode Selector */}
      <Surface className="p-3 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
          <button
            type="button"
            onClick={() => {
              setMode('postgresql_live');
              setResultError(null);
              setResultRows([]);
              setResultColumns([]);
              setResultRowCount(0);
              setAffectedRows(null);
              setResultPlan([]);
              setPlanIsRealPg(false);
              setResultSourceLabel('PostgreSQL Cloud SQL');
              if (query === LOCAL_SAMPLE_QUERIES[0].sql) setQuery(PG_SAMPLE_QUERIES[0].sql);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              mode === 'postgresql_live'
                ? 'bg-white text-blue-700 shadow-sm dark:bg-slate-900 dark:text-blue-400'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Database className="h-3.5 w-3.5" />
            PostgreSQL réel (Cloud SQL)
          </button>
          <button
            type="button"
            onClick={() => {
              setMode('dataset_engine');
              setResultError(null);
              const nextQ = query === PG_SAMPLE_QUERIES[0].sql ? LOCAL_SAMPLE_QUERIES[0].sql : query;
              setQuery(nextQ);
              executeLocal(nextQ);
            }}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
              mode === 'dataset_engine'
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
            }`}
          >
            <Table2 className="h-3.5 w-3.5" />
            Jeux locaux (démo)
          </button>
        </div>

        {mode === 'postgresql_live' && isAuthenticated && (
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-xs font-mono text-slate-500 dark:text-slate-400">
              Schéma : <strong className="text-slate-900 dark:text-slate-100">{pgSchema?.schemaName ?? '...'}</strong>
            </span>
            <Button size="sm" variant="secondary" onClick={() => void loadPgSchema()} disabled={loadingSchema}>
              <RefreshCw className={`h-3.5 w-3.5 ${loadingSchema ? 'animate-spin' : ''}`} />
              Actualiser
            </Button>
            <Button size="sm" variant="secondary" onClick={() => void handleSeedSandbox(Boolean(pgSchema?.tables.length))} disabled={seeding}>
              {seeding ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : pgSchema?.tables.length ? (
                <RotateCcw className="h-3.5 w-3.5" />
              ) : (
                <Sparkles className="h-3.5 w-3.5" />
              )}
              {pgSchema?.tables.length ? 'Réinitialiser démo PG' : 'Initialiser tables démo PG'}
            </Button>
          </div>
        )}
      </Surface>

      {/* Sign-in prompt if trying to use real PostgreSQL without auth */}
      {mode === 'postgresql_live' && !isAuthenticated && (
        <Surface className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 border-blue-200 bg-blue-50/60 dark:border-blue-900/50 dark:bg-blue-950/20">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              Connectez-vous pour manipuler la vraie base PostgreSQL
            </p>
            <p className="text-xs text-slate-600 dark:text-slate-300">
              Chaque utilisateur dispose de son propre schéma PostgreSQL isolé (<code className="font-mono">df_ws_*</code>) pour créer des tables, insérer, modifier et analyser des requêtes réelles avec <code className="font-mono">EXPLAIN</code>.
            </p>
          </div>
          <Button variant="primary" size="sm" onClick={onSignIn} className="shrink-0">
            <LogIn className="h-3.5 w-3.5" />
            Connexion Google
          </Button>
        </Surface>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        {/* Schema sidebar */}
        <Surface className="xl:col-span-3 p-4 space-y-4">
          {mode === 'postgresql_live' ? (
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Tables PostgreSQL réelles ({pgSchema?.tables.length ?? 0})
              </h3>
              {!isAuthenticated ? (
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  En attente d’authentification Google.
                </p>
              ) : pgSchema && pgSchema.tables.length === 0 ? (
                <div className="space-y-2.5">
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Votre schéma <code className="font-mono">{pgSchema.schemaName}</code> est encore vide.
                  </p>
                  <Button size="sm" variant="primary" onClick={() => void handleSeedSandbox(false)} disabled={seeding} className="w-full">
                    {seeding ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                    Créer tables e-commerce
                  </Button>
                </div>
              ) : (
                <div className="space-y-3">
                  {pgSchema?.tables.map((t) => {
                    const cols = pgSchema.columns.filter((c) => c.table_name === t.table_name);
                    const count = pgSchema.rowCounts[t.table_name] ?? 0;
                    return (
                      <div key={t.table_name} className="space-y-1">
                        <button
                          type="button"
                          onClick={() => {
                            const selectCols = cols.slice(0, 6).map((c) => c.column_name).join(', ') || '*';
                            setQuery(`SELECT ${selectCols}\nFROM ${t.table_name}\nLIMIT 25;`);
                          }}
                          className="text-xs font-mono font-semibold text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                        >
                          {t.table_name} ({count})
                        </button>
                        <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 leading-relaxed">
                          {cols.map((c) => `${c.column_name}${c.is_primary ? '*' : ''}`).join(', ')}
                        </p>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : (
            <div>
              <h3 className="text-xs font-semibold text-slate-900 dark:text-slate-100 mb-2">
                Tables locales (démo)
              </h3>
              <div className="space-y-3">
                {project.datasets.map((ds) => {
                  const cols = ds.rows.length > 0 ? Object.keys(ds.rows[0]) : [];
                  return (
                    <div key={ds.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => setQuery(`SELECT ${cols.slice(0, 5).join(', ')}\nFROM ${ds.name}\nLIMIT 15;`)}
                        className="text-xs font-mono font-semibold text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
                      >
                        {ds.name} ({ds.rows.length})
                      </button>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 leading-relaxed">
                        {cols.join(', ')}
                      </p>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
            <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Exemples rapides</p>
            {samples.map((sample) => (
              <button
                key={sample.label}
                type="button"
                onClick={() => {
                  setQuery(sample.sql);
                  if (mode === 'dataset_engine') {
                    executeLocal(sample.sql);
                  }
                }}
                className="block w-full text-left rounded px-2 py-1.5 text-xs text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800 dark:hover:text-white transition-colors cursor-pointer"
              >
                {sample.label}
              </button>
            ))}
          </div>
        </Surface>

        {/* Editor & Results */}
        <div className="xl:col-span-9 space-y-5">
          <Surface className="p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="font-mono text-slate-500 dark:text-slate-400">
                Type détecté : <strong className="text-slate-900 dark:text-slate-100">{liveAnalysis.statementType === 'UNKNOWN' && /^\s*(WITH|EXPLAIN)\b/i.test(query) ? query.trim().split(/\s+/)[0].toUpperCase() : liveAnalysis.statementType}</strong>
                {' · '}
                {mode === 'postgresql_live'
                  ? allowWrite
                    ? 'Écriture / DDL déverrouillée (schéma isolé)'
                    : 'Transaction PostgreSQL READ ONLY'
                  : liveAnalysis.isReadOnly
                    ? 'Lecture seule'
                    : 'Opération écriture'}
              </span>
              <label className="inline-flex items-center gap-2 text-slate-700 dark:text-slate-300 cursor-pointer font-medium">
                <input
                  type="checkbox"
                  checked={allowWrite}
                  onChange={(e) => setAllowWrite(e.target.checked)}
                />
                {mode === 'postgresql_live'
                  ? 'Autoriser écriture / DDL (bac à sable PG)'
                  : 'Simulation écriture (bac à sable)'}
              </label>
            </div>
            <Textarea
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
                  e.preventDefault();
                  handleRun();
                }
              }}
              rows={7}
              spellCheck={false}
              aria-label="Éditeur de requête SQL"
              className="font-mono text-xs bg-slate-950 text-slate-100 border-slate-800 focus-visible:ring-blue-500"
            />
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              Raccourci : Ctrl + Entrée (ou Cmd + Entrée) pour exécuter.
            </p>
          </Surface>

          {confirmPending && (
            <div className="rounded-lg border border-amber-300 bg-amber-50 px-4 py-3 text-xs text-amber-900 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <span>
                Opération destructive détectée (<strong>DROP / TRUNCATE / UPDATE-DELETE sans WHERE</strong>). Confirmer l’exécution réelle dans votre schéma PostgreSQL ?
              </span>
              <div className="flex items-center gap-2 shrink-0">
                <Button size="sm" variant="secondary" onClick={() => setConfirmPending(null)}>
                  Annuler
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => void executeLivePg(confirmPending, true)}
                >
                  Confirmer l’exécution
                </Button>
              </div>
            </div>
          )}

          {resultError && (
            <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-xs text-red-800 dark:border-red-900/60 dark:bg-red-950/40 dark:text-red-300 flex items-start gap-2.5">
              <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
              <span className="font-mono break-words">{resultError}</span>
            </div>
          )}

          {affectedRows !== null && !resultError && (
            <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-900 dark:border-emerald-900/60 dark:bg-emerald-950/40 dark:text-emerald-200">
              Commande <strong>{resultCommand}</strong> exécutée réellement sur PostgreSQL :{' '}
              <strong className="tabular-nums">{affectedRows}</strong> ligne(s) affectée(s).
            </div>
          )}

          <Surface className="p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
                {(
                  [
                    { id: 'results', label: `Résultats (${resultRowCount})` },
                    { id: 'audit', label: `Audit & Index (${liveAnalysis.warnings.length})` },
                    {
                      id: 'plan',
                      label: planIsRealPg
                        ? `Plan PostgreSQL (${resultPlan.length})`
                        : `Plan estimé (${resultPlan.length})`,
                    },
                  ] as const
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setActiveTab(t.id)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      activeTab === t.id
                        ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                        : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-3">
                <span className="text-xs font-mono text-slate-500 tabular-nums">
                  {resultDurationMs.toFixed(2)} ms · {resultCommand} · {resultSourceLabel}
                  {resultTruncated ? ' (tronqué à 500)' : ''}
                </span>
                {resultRows.length > 0 && (
                  <Button size="sm" variant="secondary" onClick={handleExportCsv}>
                    <Download className="h-3.5 w-3.5" />
                    CSV
                  </Button>
                )}
              </div>
            </div>

            {activeTab === 'results' && (
              <DataGridTable
                rows={resultRows}
                columns={resultColumns}
                pageSize={10}
                emptyLabel={
                  mode === 'postgresql_live'
                    ? 'Exécutez une requête SQL pour voir les lignes retournées directement par PostgreSQL Cloud SQL.'
                    : 'Exécutez une requête SELECT pour afficher les lignes retournées.'
                }
              />
            )}

            {activeTab === 'audit' && (
              <div className="space-y-4">
                {liveAnalysis.warnings.length === 0 ? (
                  <p className="text-sm text-emerald-700 dark:text-emerald-400">
                    Aucune mauvaise pratique majeure détectée dans cette requête.
                  </p>
                ) : (
                  <div className="divide-y divide-slate-100 dark:divide-slate-800">
                    {liveAnalysis.warnings.map((w) => (
                      <div key={w.id} className="py-3 space-y-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-sm font-medium text-slate-900 dark:text-slate-100">{w.title}</span>
                          <SeverityText severity={w.severity} />
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400">{w.explanation}</p>
                        <p className="text-xs text-blue-700 dark:text-blue-400">Suggestion : {w.suggestion}</p>
                      </div>
                    ))}
                  </div>
                )}

                {liveAnalysis.suggestedIndexes.length > 0 && (
                  <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      Index suggérés (exécutables en mode écriture sur votre schéma PostgreSQL)
                    </h4>
                    {liveAnalysis.suggestedIndexes.map((idx) => (
                      <div key={idx} className="space-y-1">
                        <pre className="rounded bg-slate-950 text-slate-100 p-3 text-xs font-mono overflow-x-auto">
                          {idx}
                        </pre>
                        {mode === 'postgresql_live' && (
                          <Button
                            size="sm"
                            variant="ghost"
                            onClick={() => {
                              setQuery(idx);
                              setAllowWrite(true);
                            }}
                          >
                            Charger dans l’éditeur
                          </Button>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}

            {activeTab === 'plan' && (
              <div className="space-y-3">
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {planIsRealPg
                    ? 'Plan d’exécution réel retourné par PostgreSQL Cloud SQL (EXPLAIN FORMAT JSON).'
                    : 'Estimation pédagogique locale (basculez en mode PostgreSQL réel et exécutez un SELECT pour obtenir le vrai EXPLAIN PostgreSQL).'}
                </p>
                <div className="divide-y divide-slate-100 dark:divide-slate-800">
                  {resultPlan.map((node, idx) => (
                    <div key={`${node.operation}_${idx}`} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
                      <div>
                        <p className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {idx + 1}. {node.operation} <span className="text-slate-500">sur {node.target}</span>
                        </p>
                        <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">{node.detail}</p>
                      </div>
                      <div className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
                        ~{node.estimatedRows} lignes · coût {node.estimatedCost}
                      </div>
                    </div>
                  ))}
                  {resultPlan.length === 0 && (
                    <p className="py-4 text-xs text-slate-500">Aucun plan d’exécution disponible pour cette instruction.</p>
                  )}
                </div>
              </div>
            )}
          </Surface>
        </div>
      </div>
    </div>
  );
}
