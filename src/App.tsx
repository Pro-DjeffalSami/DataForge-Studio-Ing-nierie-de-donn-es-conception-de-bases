import React, { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  Activity,
  BarChart3,
  BookOpen,
  Database,
  FileSpreadsheet,
  GitBranch,
  Layers,
  LayoutDashboard,
  LogIn,
  LogOut,
  Menu,
  Moon,
  Plus,
  Scale,
  Sparkles,
  Sun,
  TerminalSquare,
  Workflow,
  X,
  Zap,
} from 'lucide-react';
import { createInitialDemoProjects } from './lib/demoData';
import { auth, authFetch, logOut, signInWithGoogle } from './lib/firebase';
import { previewCleaningAction } from './lib/cleaningEngine';
import { safeId } from './lib/utils';
import type {
  CleaningStep,
  ConnectionProfile,
  DataRow,
  DatasetRecord,
  DiagnosticIssue,
  PipelineDefinition,
  SchemaRelation,
  SchemaTable,
  StudioModuleId,
  StudioProject,
} from './types/studio';
import { ShowcaseLandingView } from './components/ShowcaseLandingView';
import { Button, Input, Select, Surface } from './components/ui/primitives';

// Lazy-load all 12 studio modules so the landing page ships a lean initial bundle
const DashboardView = lazy(() => import('./components/modules/DashboardView').then((m) => ({ default: m.DashboardView })));
const DatabaseExplorerView = lazy(() => import('./components/modules/DatabaseExplorerView').then((m) => ({ default: m.DatabaseExplorerView })));
const SchemaDesignerView = lazy(() => import('./components/modules/SchemaDesignerView').then((m) => ({ default: m.SchemaDesignerView })));
const SqlStudioView = lazy(() => import('./components/modules/SqlStudioView').then((m) => ({ default: m.SqlStudioView })));
const DataProfilingView = lazy(() => import('./components/modules/DataProfilingView').then((m) => ({ default: m.DataProfilingView })));
const DataCleaningView = lazy(() => import('./components/modules/DataCleaningView').then((m) => ({ default: m.DataCleaningView })));
const NormalizationView = lazy(() => import('./components/modules/NormalizationView').then((m) => ({ default: m.NormalizationView })));
const OptimizationView = lazy(() => import('./components/modules/OptimizationView').then((m) => ({ default: m.OptimizationView })));
const ImportExportView = lazy(() => import('./components/modules/ImportExportView').then((m) => ({ default: m.ImportExportView })));
const PipelinesView = lazy(() => import('./components/modules/PipelinesView').then((m) => ({ default: m.PipelinesView })));
const DiagnosticsView = lazy(() => import('./components/modules/DiagnosticsView').then((m) => ({ default: m.DiagnosticsView })));
const DocsView = lazy(() => import('./components/modules/DocsView').then((m) => ({ default: m.DocsView })));

const THEME_STORAGE_KEY = 'dataforge_theme';

function ModuleSkeleton() {
  return (
    <div className="space-y-5 animate-pulse" aria-busy="true" aria-label="Chargement du module">
      <div className="space-y-2">
        <div className="h-7 w-64 rounded-md bg-slate-200 dark:bg-slate-800" />
        <div className="h-4 w-96 max-w-full rounded bg-slate-100 dark:bg-slate-800/70" />
      </div>
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="h-28 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800" />
        <div className="h-28 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800" />
        <div className="h-28 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800" />
      </div>
      <div className="h-72 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800" />
    </div>
  );
}

class ModuleErrorBoundary extends React.Component<
  { moduleKey: string; children: React.ReactNode },
  { hasError: boolean; message: string }
> {
  constructor(props: { moduleKey: string; children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error) {
    return { hasError: true, message: error?.message || 'Erreur inattendue dans ce module.' };
  }

  componentDidUpdate(prevProps: { moduleKey: string }) {
    if (prevProps.moduleKey !== this.props.moduleKey && this.state.hasError) {
      this.setState({ hasError: false, message: '' });
    }
  }

  render() {
    if (this.state.hasError) {
      return (
        <Surface className="p-6 space-y-3">
          <h2 className="text-base font-semibold text-slate-900 dark:text-white">
            Impossible d’afficher ce module
          </h2>
          <p className="text-xs text-slate-600 dark:text-slate-400">{this.state.message}</p>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => this.setState({ hasError: false, message: '' })}
          >
            Réessayer
          </Button>
        </Surface>
      );
    }
    return this.props.children;
  }
}

interface NavGroup {
  label: string;
  items: Array<{ id: StudioModuleId; label: string; icon: React.ComponentType<{ className?: string }> }>;
}

const NAV_GROUPS: NavGroup[] = [
  {
    label: 'Général',
    items: [{ id: 'dashboard', label: 'Tableau de bord', icon: LayoutDashboard }],
  },
  {
    label: 'Conception & SQL',
    items: [
      { id: 'explorer', label: 'Explorateur DB', icon: Database },
      { id: 'designer', label: 'Concepteur ERD', icon: GitBranch },
      { id: 'sql', label: 'Studio SQL', icon: TerminalSquare },
      { id: 'optimization', label: 'Optimisation', icon: Zap },
    ],
  },
  {
    label: 'Qualité & Données',
    items: [
      { id: 'profiling', label: 'Profilage', icon: BarChart3 },
      { id: 'cleaning', label: 'Nettoyage', icon: Sparkles },
      { id: 'normalization', label: 'Normalisation', icon: Scale },
      { id: 'import-export', label: 'Import / Export', icon: FileSpreadsheet },
    ],
  },
  {
    label: 'Automatisation',
    items: [
      { id: 'pipelines', label: 'Pipelines', icon: Workflow },
      { id: 'diagnostics', label: 'Diagnostics', icon: Activity },
      { id: 'docs', label: 'Documentation', icon: BookOpen },
    ],
  },
];

const MODULE_LABELS: Record<StudioModuleId, string> = {
  dashboard: 'Tableau de bord',
  explorer: 'Explorateur DB',
  designer: 'Concepteur ERD',
  sql: 'Studio SQL',
  profiling: 'Profilage',
  cleaning: 'Nettoyage',
  normalization: 'Normalisation',
  optimization: 'Optimisation',
  pipelines: 'Pipelines',
  'import-export': 'Import / Export',
  diagnostics: 'Diagnostics',
  docs: 'Documentation',
};

export default function App() {
  const [darkMode, setDarkMode] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem(THEME_STORAGE_KEY) === 'dark';
    } catch {
      return false;
    }
  });
  const [showLanding, setShowLanding] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [activeModule, setActiveModule] = useState<StudioModuleId>('dashboard');
  const [user, setUser] = useState<User | null>(null);
  const [projects, setProjects] = useState<StudioProject[]>(() => createInitialDemoProjects());
  const [activeProjectId, setActiveProjectId] = useState<string>(() => projects[0]?.id ?? 'proj_demo_ecommerce');
  const [rowUndoStack, setRowUndoStack] = useState<Record<string, DataRow[][]>>({});
  const [toast, setToast] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);
  const [showNewProjectModal, setShowNewProjectModal] = useState(false);
  const [newProjName, setNewProjName] = useState('');
  const [newProjDesc, setNewProjDesc] = useState('');
  const [newProjEnv, setNewProjEnv] = useState<'development' | 'staging' | 'production'>('development');
  const [pendingSql, setPendingSql] = useState<{ sql: string; mode: 'postgresql_live' | 'dataset_engine' } | null>(null);

  const notify = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = window.setTimeout(() => {
      setToast((curr) => (curr === msg ? null : curr));
      toastTimerRef.current = null;
    }, 3600);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    document.documentElement.classList.toggle('dark', darkMode);
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, darkMode ? 'dark' : 'light');
    } catch {
      // Ignore storage restrictions
    }
  }, [darkMode]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setShowNewProjectModal(false);
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      if (!currentUser) return;
      try {
        const res = await authFetch('/api/projects');
        if (!res.ok) return;
        const data = (await res.json()) as {
          projects: Array<{ id: number; name: string; description: string; environment: 'development' | 'staging' | 'production'; updatedAt: string }>;
        };
        if (data.projects && data.projects.length > 0) {
          const syncedProjects: StudioProject[] = data.projects.map((p) => {
            const base = createInitialDemoProjects()[0];
            return {
              ...base,
              id: `pg_${p.id}`,
              name: p.name,
              description: p.description || 'Projet synchronisé avec PostgreSQL.',
              environment: p.environment,
              updatedAt: p.updatedAt,
            };
          });
          setProjects((prev) => {
            const demoOnly = prev.filter((p) => !p.id.startsWith('pg_'));
            return [...syncedProjects, ...demoOnly];
          });
          notify(`Connecté en tant que ${currentUser.email}. ${data.projects.length} projet(s) PostgreSQL chargé(s).`);
        } else {
          notify(`Connecté en tant que ${currentUser.email}. Créez un projet pour persister vos schémas dans PostgreSQL.`);
        }
      } catch {
        // Keep demo mode smoothly if network call fails
      }
    });
    return () => unsub();
  }, []);

  const activeProject = useMemo(
    () => projects.find((p) => p.id === activeProjectId) ?? projects[0],
    [projects, activeProjectId],
  );

  const isPersistedProject = activeProject.id.startsWith('pg_');
  const numericProjectId = isPersistedProject ? Number(activeProject.id.slice(3)) : null;

  const mutateActiveProject = (updater: (p: StudioProject) => StudioProject) => {
    setProjects((prev) => prev.map((p) => (p.id === activeProject.id ? updater(p) : p)));
  };

  const handleSignIn = async () => {
    try {
      await signInWithGoogle();
    } catch (err) {
      notify(err instanceof Error ? `Connexion annulée : ${err.message}` : 'Échec de la connexion Google.');
    }
  };

  const handleSignOut = async () => {
    await logOut();
    notify('Session fermée. Retour au mode démonstration local.');
  };

  const handleCreateProject = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newProjName.trim()) return;
    const base = createInitialDemoProjects()[0];

    if (user) {
      try {
        const res = await authFetch('/api/projects', {
          method: 'POST',
          body: JSON.stringify({
            name: newProjName.trim(),
            description: newProjDesc.trim(),
            environment: newProjEnv,
          }),
        });
        if (res.ok) {
          const data = (await res.json()) as { project: { id: number; name: string; description: string; environment: 'development' | 'staging' | 'production' } };
          const created: StudioProject = {
            ...base,
            id: `pg_${data.project.id}`,
            name: data.project.name,
            description: data.project.description || 'Projet PostgreSQL.',
            environment: data.project.environment,
            updatedAt: new Date().toISOString(),
          };
          setProjects((prev) => [created, ...prev]);
          setActiveProjectId(created.id);
          setShowNewProjectModal(false);
          setNewProjName('');
          setNewProjDesc('');
          notify(`Projet "${created.name}" créé et enregistré dans PostgreSQL.`);
          return;
        }
      } catch {
        notify('Erreur lors de la sauvegarde serveur ; création locale effectuée.');
      }
    }

    const localProj: StudioProject = {
      ...base,
      id: safeId('proj'),
      name: newProjName.trim(),
      description: newProjDesc.trim() || 'Projet local (mode démonstration).',
      environment: newProjEnv,
      updatedAt: new Date().toISOString(),
    };
    setProjects((prev) => [localProj, ...prev]);
    setActiveProjectId(localProj.id);
    setShowNewProjectModal(false);
    setNewProjName('');
    setNewProjDesc('');
    notify(`Projet "${localProj.name}" créé localement.`);
  };

  const handleAddConnection = async (conn: ConnectionProfile) => {
    mutateActiveProject((p) => ({ ...p, connections: [...p.connections, conn] }));
    if (user && numericProjectId) {
      try {
        await authFetch(`/api/projects/${numericProjectId}/connections`, {
          method: 'POST',
          body: JSON.stringify({
            name: conn.name,
            engine: conn.engine,
            host: conn.host,
            port: conn.port,
            databaseName: conn.databaseName,
            username: conn.username,
            readOnly: conn.readOnly,
            sslEnabled: conn.sslEnabled,
          }),
        });
      } catch {
        // Keep local change visible
      }
    }
  };

  const handleUpdateSchema = (tables: SchemaTable[], relations: SchemaRelation[]) => {
    mutateActiveProject((p) => ({ ...p, tables, relations, updatedAt: new Date().toISOString() }));
  };

  const handleSaveSchemaToDb = async () => {
    if (!user) {
      notify('Connectez-vous avec Google pour sauvegarder ce schéma dans PostgreSQL.');
      return;
    }
    if (!numericProjectId) {
      notify('Créez un projet synchronisé (ou sélectionnez-en un) pour persister ce schéma.');
      return;
    }
    try {
      const res = await authFetch(`/api/projects/${numericProjectId}/schema`, {
        method: 'PUT',
        body: JSON.stringify({
          name: 'default',
          dialect: 'postgresql',
          tables: activeProject.tables,
          relations: activeProject.relations,
        }),
      });
      if (!res.ok) throw new Error('Échec de sauvegarde.');
      notify('Schéma ERD sauvegardé dans PostgreSQL.');
    } catch {
      notify('Impossible de sauvegarder le schéma pour le moment.');
    }
  };

  const handleDeploySchemaToDb = async () => {
    if (!user) {
      notify('Connectez-vous avec Google pour déployer ce schéma dans PostgreSQL Cloud SQL.');
      return;
    }
    try {
      const res = await authFetch('/api/postgres/sandbox/deploy-schema', {
        method: 'POST',
        body: JSON.stringify({
          tables: activeProject.tables,
          relations: activeProject.relations,
        }),
      });
      const data = (await res.json()) as { schemaName?: string; deployedTables?: string[]; error?: string };
      if (!res.ok) {
        throw new Error(data.error ?? 'Échec du déploiement.');
      }
      notify(
        `Schéma déployé dans PostgreSQL (${data.schemaName}) : ${(data.deployedTables ?? []).length} table(s) créée(s) ou vérifiée(s).`,
      );
    } catch (err) {
      notify(err instanceof Error ? err.message : 'Erreur lors du déploiement dans PostgreSQL.');
    }
  };

  const handleOpenSqlWithQuery = (sql: string, mode: 'postgresql_live' | 'dataset_engine') => {
    setPendingSql({ sql, mode });
    setActiveModule('sql');
  };

  const handleApproveIndex = (tableName: string, columnName: string) => {
    mutateActiveProject((p) => ({
      ...p,
      tables: p.tables.map((t) => {
        if (t.name !== tableName) return t;
        const idxName = `idx_${t.name}_${columnName}`;
        if (t.indexes.some((i) => i.name === idxName)) return t;
        return {
          ...t,
          indexes: [
            ...t.indexes,
            { id: safeId('idx'), name: idxName, columns: [columnName], isUnique: false, method: 'btree' },
          ],
        };
      }),
    }));
    notify(`Index idx_${tableName}_${columnName} ajouté au modèle ERD.`);
  };

  const handleApplyCleaning = (datasetId: string, nextRows: DataRow[], step: CleaningStep) => {
    const currentDs = activeProject.datasets.find((d) => d.id === datasetId);
    if (!currentDs) return;
    setRowUndoStack((prev) => ({
      ...prev,
      [datasetId]: [...(prev[datasetId] ?? []), currentDs.rows],
    }));
    mutateActiveProject((p) => ({
      ...p,
      datasets: p.datasets.map((d) =>
        d.id === datasetId
          ? { ...d, rows: nextRows, cleaningHistory: [...d.cleaningHistory, step], updatedAt: new Date().toISOString() }
          : d,
      ),
    }));
  };

  const handleUndoCleaning = (datasetId: string) => {
    const stack = rowUndoStack[datasetId] ?? [];
    if (stack.length === 0) return;
    const prevRows = stack[stack.length - 1];
    setRowUndoStack((prev) => ({ ...prev, [datasetId]: stack.slice(0, -1) }));
    mutateActiveProject((p) => ({
      ...p,
      datasets: p.datasets.map((d) =>
        d.id === datasetId
          ? { ...d, rows: prevRows, cleaningHistory: d.cleaningHistory.slice(0, -1) }
          : d,
      ),
    }));
  };

  const handleImportDataset = async (ds: DatasetRecord) => {
    mutateActiveProject((p) => ({ ...p, datasets: [...p.datasets, ds] }));
    if (user && numericProjectId) {
      try {
        await authFetch(`/api/projects/${numericProjectId}/datasets`, {
          method: 'POST',
          body: JSON.stringify({
            name: ds.name,
            sourceFormat: ds.sourceFormat,
            rows: ds.rows.slice(0, 1000),
            qualityScore: 80,
            cleaningHistory: [],
          }),
        });
      } catch {
        // Keep local dataset
      }
    }
    notify(`Jeu de données "${ds.name}" importé (${ds.rows.length} lignes).`);
  };

  const handleUpdatePipelines = (pipelines: PipelineDefinition[]) => {
    mutateActiveProject((p) => ({ ...p, pipelines }));
  };

  const handleUpdateDiagnosticStatus = (id: string, status: DiagnosticIssue['status']) => {
    mutateActiveProject((p) => ({
      ...p,
      diagnostics: p.diagnostics.map((d) => (d.id === id ? { ...d, status } : d)),
    }));
  };

  const handleApplyDiagnosticFix = (issue: DiagnosticIssue) => {
    if (issue.id === 'diag_fk_idx') {
      handleApproveIndex('orders', 'user_id');
    } else if (issue.autoFixAction) {
      const targetDs = activeProject.datasets[0];
      if (targetDs) {
        const preview = previewCleaningAction(
          targetDs.rows,
          issue.autoFixAction,
          issue.autoFixColumn,
          issue.autoFixParams,
        );
        handleApplyCleaning(targetDs.id, preview.rows, {
          id: safeId('diagfix'),
          action: issue.autoFixAction,
          column: issue.autoFixColumn,
          params: issue.autoFixParams ?? {},
          label: issue.title,
          appliedAt: new Date().toISOString(),
          affectedCells: preview.affectedCells,
          affectedRows: preview.affectedRows,
        });
      }
    }
    handleUpdateDiagnosticStatus(issue.id, 'fixed');
    notify(`Correction appliquée : ${issue.title}`);
  };

  const renderSidebarContent = () => (
    <div className="flex flex-col h-full">
      <div className="h-14 px-5 flex items-center justify-between gap-2 border-b border-slate-200 dark:border-slate-800 shrink-0">
        <button
          type="button"
          onClick={() => {
            setShowLanding(true);
            setMobileMenuOpen(false);
          }}
          className="flex items-center gap-2.5 text-left cursor-pointer"
          title="Retour à la présentation"
        >
          <Layers className="h-5 w-5 text-blue-700 dark:text-blue-500 shrink-0" />
          <span className="font-display text-sm font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap">
            DataForge Studio
          </span>
        </button>
      </div>

      {/* Project switcher */}
      <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 space-y-2">
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Projet actif</span>
          <button
            type="button"
            onClick={() => setShowNewProjectModal(true)}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer"
          >
            <Plus className="h-3 w-3" />
            Nouveau
          </button>
        </div>
        <Select
          value={activeProject.id}
          onChange={(e) => setActiveProjectId(e.target.value)}
          aria-label="Changer de projet"
          className="py-1.5 text-xs font-medium"
        >
          {projects.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name} ({p.id.startsWith('pg_') ? 'PG' : 'Démo'})
            </option>
          ))}
        </Select>
      </div>

      {/* Module navigation */}
      <nav className="flex-1 overflow-y-auto px-3 py-4 space-y-5" aria-label="Navigation principale">
        {NAV_GROUPS.map((group) => (
          <div key={group.label} className="space-y-1">
            <p className="px-2.5 text-[11px] font-medium text-slate-400 dark:text-slate-500 mb-1.5">
              {group.label}
            </p>
            {group.items.map((item) => {
              const Icon = item.icon;
              const isActive = activeModule === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setActiveModule(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-2.5 px-2.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    isActive
                      ? 'bg-blue-50 text-blue-800 dark:bg-blue-950/50 dark:text-blue-300'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-slate-800/70 dark:hover:text-slate-100'
                  }`}
                >
                  <Icon className="h-4 w-4 shrink-0" />
                  <span className="truncate">{item.label}</span>
                </button>
              );
            })}
          </div>
        ))}
      </nav>
      {/* Studio footer credit + return to presentation */}
      <div className="px-4 py-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
        <span className="truncate">par Djeffal Sami</span>
        <button
          type="button"
          onClick={() => {
            setShowLanding(true);
            setMobileMenuOpen(false);
          }}
          className="font-medium text-blue-700 hover:underline dark:text-blue-400 cursor-pointer shrink-0"
        >
          Vitrine
        </button>
      </div>
    </div>
  );

  if (showLanding) {
    return (
      <ShowcaseLandingView
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((v) => !v)}
        onEnterStudio={(mod) => {
          if (mod) setActiveModule(mod);
          setShowLanding(false);
        }}
      />
    );
  }

  return (
    <div className="min-h-screen flex bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100">
      {/* Desktop sidebar */}
      <aside className="hidden lg:block w-64 shrink-0 border-r border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 sticky top-0 h-screen">
        {renderSidebarContent()}
      </aside>

      {/* Mobile drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="fixed inset-0 bg-slate-950/40" onClick={() => setMobileMenuOpen(false)} />
          <aside className="relative w-64 max-w-[82vw] bg-white dark:bg-slate-900 h-full border-r border-slate-200 dark:border-slate-800 z-10">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute right-3 top-3.5 p-1 text-slate-500 hover:text-slate-900 dark:hover:text-white cursor-pointer"
              aria-label="Fermer le menu"
            >
              <X className="h-5 w-5" />
            </button>
            {renderSidebarContent()}
          </aside>
        </div>
      )}

      {/* Main workspace column */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Top bar contract: breadcrumb — single action */}
        <header className="h-14 sticky top-0 z-30 bg-white/95 dark:bg-slate-900/95 backdrop-blur border-b border-slate-200 dark:border-slate-800 px-4 lg:px-6 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
              aria-label="Ouvrir le menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 min-w-0 truncate">
              <span className="hidden sm:inline truncate">{activeProject.name}</span>
              <span className="hidden sm:inline" aria-hidden="true">/</span>
              <span className="font-semibold text-slate-900 dark:text-white truncate">
                {MODULE_LABELS[activeModule]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setDarkMode((v) => !v)}
              aria-label={darkMode ? 'Passer en mode clair' : 'Passer en mode sombre'}
              className="p-2 rounded-md text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer"
            >
              {darkMode ? <Sun className="h-4 w-4" /> : <Moon className="h-4 w-4" />}
            </button>

            {user ? (
              <div className="flex items-center gap-2">
                <span className="hidden md:inline text-xs text-slate-600 dark:text-slate-300 max-w-[180px] truncate">
                  {user.email}
                </span>
                <Button size="sm" variant="secondary" onClick={handleSignOut}>
                  <LogOut className="h-3.5 w-3.5" />
                  <span className="hidden sm:inline">Déconnexion</span>
                </Button>
              </div>
            ) : (
              <Button size="sm" variant="primary" onClick={handleSignIn}>
                <LogIn className="h-3.5 w-3.5" />
                Connexion Google
              </Button>
            )}
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-8 max-w-[1440px] w-full mx-auto">
          {toast && (
            <div
              role="status"
              className="mb-5 rounded-lg border border-slate-300 bg-white px-4 py-2.5 text-xs font-medium text-slate-800 shadow-sm dark:border-slate-700 dark:bg-slate-800 dark:text-slate-100 flex items-center justify-between gap-4"
            >
              <span>{toast}</span>
              <button
                type="button"
                onClick={() => setToast(null)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                aria-label="Fermer la notification"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          )}

          <ModuleErrorBoundary moduleKey={activeModule}>
            <Suspense fallback={<ModuleSkeleton />}>
              {activeModule === 'dashboard' && (
                <DashboardView
                  project={activeProject}
                  isDemo={!user}
                  onNavigate={setActiveModule}
                />
              )}
              {activeModule === 'explorer' && (
                <DatabaseExplorerView
                  project={activeProject}
                  isAuthenticated={Boolean(user)}
                  onAddConnection={handleAddConnection}
                  onOpenSqlWithQuery={handleOpenSqlWithQuery}
                  onImportDataset={handleImportDataset}
                  onSignIn={handleSignIn}
                />
              )}
              {activeModule === 'designer' && (
                <SchemaDesignerView
                  project={activeProject}
                  onUpdateSchema={handleUpdateSchema}
                  onSaveSchemaToDb={handleSaveSchemaToDb}
                  onDeploySchemaToDb={handleDeploySchemaToDb}
                />
              )}
              {activeModule === 'sql' && (
                <SqlStudioView
                  project={activeProject}
                  isAuthenticated={Boolean(user)}
                  initialQuery={pendingSql?.sql ?? null}
                  initialMode={pendingSql?.mode ?? null}
                  onClearInitialQuery={() => setPendingSql(null)}
                  onSignIn={handleSignIn}
                  onNotify={notify}
                />
              )}
              {activeModule === 'profiling' && <DataProfilingView project={activeProject} />}
              {activeModule === 'cleaning' && (
                <DataCleaningView
                  project={activeProject}
                  onApplyCleaning={handleApplyCleaning}
                  onUndoCleaning={handleUndoCleaning}
                />
              )}
              {activeModule === 'normalization' && <NormalizationView project={activeProject} />}
              {activeModule === 'optimization' && (
                <OptimizationView project={activeProject} onApproveIndex={handleApproveIndex} />
              )}
              {activeModule === 'import-export' && (
                <ImportExportView project={activeProject} onImportDataset={handleImportDataset} />
              )}
              {activeModule === 'pipelines' && (
                <PipelinesView project={activeProject} onUpdatePipelines={handleUpdatePipelines} />
              )}
              {activeModule === 'diagnostics' && (
                <DiagnosticsView
                  project={activeProject}
                  onUpdateDiagnosticStatus={handleUpdateDiagnosticStatus}
                  onApplyDiagnosticFix={handleApplyDiagnosticFix}
                />
              )}
              {activeModule === 'docs' && <DocsView />}
            </Suspense>
          </ModuleErrorBoundary>
        </main>
      </div>

      {/* New Project Modal */}
      {showNewProjectModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/50 p-4">
          <Surface className="w-full max-w-md p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="text-base font-semibold text-slate-900 dark:text-white">Nouveau projet</h3>
              <button
                type="button"
                onClick={() => setShowNewProjectModal(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
                aria-label="Fermer la fenêtre"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={handleCreateProject} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nom du projet</label>
                <Input
                  required
                  value={newProjName}
                  onChange={(e) => setNewProjName(e.target.value)}
                  placeholder="ex: Logistics DWH"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Description</label>
                <Input
                  value={newProjDesc}
                  onChange={(e) => setNewProjDesc(e.target.value)}
                  placeholder="Objectif et périmètre des données"
                />
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Environnement</label>
                <Select
                  value={newProjEnv}
                  onChange={(e) => setNewProjEnv(e.target.value as 'development' | 'staging' | 'production')}
                >
                  <option value="development">Développement</option>
                  <option value="staging">Staging</option>
                  <option value="production">Production</option>
                </Select>
              </div>
              <div className="flex items-center justify-end gap-2 pt-2">
                <Button variant="ghost" onClick={() => setShowNewProjectModal(false)}>Annuler</Button>
                <Button type="submit" variant="primary">Créer le projet</Button>
              </div>
            </form>
          </Surface>
        </div>
      )}
    </div>
  );
}
