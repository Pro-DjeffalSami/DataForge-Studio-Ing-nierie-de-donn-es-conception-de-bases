import React, { useMemo } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { ArrowRight } from 'lucide-react';
import { profileDataset } from '../../lib/profilingEngine';
import { validateSchema } from '../../lib/schemaGenerators';
import { formatNumber, formatPercent } from '../../lib/utils';
import type { StudioModuleId, StudioProject } from '../../types/studio';
import { Button, SectionTitle, SeverityText, Surface } from '../ui/primitives';

export function DashboardView({
  project,
  isDemo,
  onNavigate,
}: {
  project: StudioProject;
  isDemo: boolean;
  onNavigate: (module: StudioModuleId) => void;
}) {
  const datasetProfiles = useMemo(
    () => project.datasets.map((ds) => profileDataset(ds.id, ds.name, ds.rows)),
    [project.datasets],
  );

  const schemaIssues = useMemo(
    () => validateSchema(project.tables, project.relations),
    [project.tables, project.relations],
  );

  const avgQuality = useMemo(() => {
    if (datasetProfiles.length === 0) return null;
    const sum = datasetProfiles.reduce((acc, p) => acc + p.quality.overall, 0);
    return Number((sum / datasetProfiles.length).toFixed(1));
  }, [datasetProfiles]);

  const primaryProfile = datasetProfiles[0];
  const openDiagnostics = project.diagnostics.filter((d) => d.status === 'open');
  const totalRows = project.datasets.reduce((acc, d) => acc + d.rows.length, 0);

  const qualityChartData = primaryProfile
    ? [
        { metric: 'Complétude', score: primaryProfile.quality.completeness },
        { metric: 'Unicité', score: primaryProfile.quality.uniqueness },
        { metric: 'Validité', score: primaryProfile.quality.validity },
        { metric: 'Cohérence', score: primaryProfile.quality.consistency },
      ]
    : [];

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Tableau de bord"
        description={`${project.name} · ${project.description}`}
        actions={
          <>
            <Button variant="secondary" onClick={() => onNavigate('profiling')}>
              Ouvrir le profilage
            </Button>
            <Button variant="primary" onClick={() => onNavigate('designer')}>
              Concepteur ERD
            </Button>
          </>
        }
      />

      {isDemo && (
        <div className="rounded-lg border border-slate-200 bg-slate-100/70 px-4 py-3 text-xs text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300">
          Mode démonstration actif : vous explorez des données fictives de commerce électronique. Connectez-vous avec Google en haut à droite pour créer et persister vos propres projets dans PostgreSQL.
        </div>
      )}

      {/* Flat KPI row separated by hairlines */}
      <Surface className="grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Bases configurées</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {project.connections.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {project.connections.filter((c) => c.connectorSupport === 'native').length} connecteur natif
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Tables modélisées</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {project.tables.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {project.relations.length} relations · {schemaIssues.length} alertes schéma
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Indice qualité moyen</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {avgQuality !== null ? formatPercent(avgQuality) : '—'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {formatNumber(totalRows)} lignes analysées
          </p>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500 dark:text-slate-400">Anomalies ouvertes</p>
          <p className="mt-2 font-mono text-2xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {openDiagnostics.length}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {openDiagnostics.filter((d) => d.severity === 'critical').length} critique(s) · {project.pipelines.length} pipeline
          </p>
        </div>
      </Surface>

      {/* Main 2-column grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <Surface className="lg:col-span-7 p-5 flex flex-col">
          <div className="flex items-start justify-between gap-4 mb-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Qualité mesurée — {primaryProfile?.datasetName ?? 'Aucun dataset'}
              </h3>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                Critères calculés automatiquement à partir des lignes chargées (hors exactitude métier externe).
              </p>
            </div>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('cleaning')}>
              Nettoyer <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className="h-64 w-full min-w-0">
            {qualityChartData.length > 0 ? (
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={qualityChartData} margin={{ top: 8, right: 16, left: -16, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis dataKey="metric" tick={{ fontSize: 12, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <YAxis domain={[0, 100]} tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip
                    formatter={(val) => [`${val} %`, 'Score']}
                    contentStyle={{
                      fontSize: '12px',
                      borderRadius: '6px',
                      border: '1px solid #cbd5e1',
                    }}
                  />
                  <Bar dataKey="score" fill="#1d4ed8" radius={[4, 4, 0, 0]} maxBarSize={56} />
                </BarChart>
              </ResponsiveContainer>
            ) : (
              <div className="h-full flex items-center justify-center text-sm text-slate-500">
                Importez un jeu de données pour visualiser son profil de qualité.
              </div>
            )}
          </div>
        </Surface>

        <Surface className="lg:col-span-5 p-5 flex flex-col">
          <div className="flex items-start justify-between gap-4 mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Diagnostics récents
            </h3>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('diagnostics')}>
              Tout voir <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>

          <div className="divide-y divide-slate-100 dark:divide-slate-800 flex-1">
            {openDiagnostics.slice(0, 5).map((diag) => (
              <div key={diag.id} className="py-3 flex flex-col gap-1">
                <div className="flex items-start justify-between gap-3">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100 leading-snug">
                    {diag.title}
                  </span>
                  <div className="shrink-0 pt-0.5">
                    <SeverityText severity={diag.severity} />
                  </div>
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 font-mono truncate">
                  {diag.location}
                </p>
              </div>
            ))}
            {openDiagnostics.length === 0 && (
              <p className="py-8 text-sm text-slate-500 dark:text-slate-400">
                Aucune anomalie ouverte. Toutes les alertes connues ont été traitées.
              </p>
            )}
          </div>
        </Surface>
      </div>

      {/* Bottom row: datasets & pipelines overview */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        <Surface className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Jeux de données du projet
            </h3>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('import-export')}>
              Importer <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {datasetProfiles.map((dp) => {
              const ds = project.datasets.find((d) => d.id === dp.datasetId);
              return (
                <div key={dp.datasetId} className="py-3 flex items-center justify-between gap-4">
                  <div className="min-w-0">
                    <p className="font-mono text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                      {dp.datasetName}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      {ds?.sourceFormat.toUpperCase()} · {dp.rowCount} lignes · {dp.columnCount} colonnes · {dp.duplicateRowCount} doublon(s)
                    </p>
                  </div>
                  <div className="text-right shrink-0">
                    <p className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {formatPercent(dp.quality.overall)}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">qualité</p>
                  </div>
                </div>
              );
            })}
          </div>
        </Surface>

        <Surface className="p-5">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Connexions bases de données
            </h3>
            <Button size="sm" variant="ghost" onClick={() => onNavigate('explorer')}>
              Explorer <ArrowRight className="h-3.5 w-3.5" />
            </Button>
          </div>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {project.connections.map((conn) => (
              <div key={conn.id} className="py-3 flex items-center justify-between gap-4">
                <div className="min-w-0">
                  <p className="text-sm font-medium text-slate-900 dark:text-slate-100 truncate">
                    {conn.name}
                  </p>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {conn.engine.toUpperCase()} · {conn.readOnly ? 'Lecture seule' : 'Lecture/Écriture'} · {conn.connectorSupport === 'native' ? 'Connecteur natif' : 'Architecture extensible'}
                  </p>
                </div>
                <span className="text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0 tabular-nums">
                  {conn.tablesCount} tables
                </span>
              </div>
            ))}
          </div>
        </Surface>
      </div>
    </div>
  );
}
