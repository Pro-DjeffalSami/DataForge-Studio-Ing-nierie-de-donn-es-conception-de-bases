import React, { useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Download } from 'lucide-react';
import { profileDataset } from '../../lib/profilingEngine';
import { formatPercent, triggerFileDownload } from '../../lib/utils';
import type { StudioProject } from '../../types/studio';
import { Button, SectionTitle, Select, Surface } from '../ui/primitives';

export function DataProfilingView({ project }: { project: StudioProject }) {
  const [selectedDsId, setSelectedDsId] = useState(project.datasets[0]?.id ?? '');
  const dataset = project.datasets.find((d) => d.id === selectedDsId) ?? project.datasets[0];

  const profile = useMemo(
    () => (dataset ? profileDataset(dataset.id, dataset.name, dataset.rows) : null),
    [dataset],
  );

  const [selectedColName, setSelectedColName] = useState('');
  const activeCol =
    profile?.columns.find((c) => c.name === selectedColName) ?? profile?.columns[0];

  const handleExportReport = () => {
    if (!profile) return;
    triggerFileDownload(
      JSON.stringify(profile, null, 2),
      `rapport_profilage_${profile.datasetName}.json`,
      'application/json',
    );
  };

  if (!dataset || !profile) {
    return (
      <div className="space-y-4">
        <SectionTitle title="Profilage des données" description="Importez un jeu de données pour lancer l’analyse statistique." />
        <Surface className="p-10 text-center text-sm text-slate-500">Aucun jeu de données disponible dans ce projet.</Surface>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Profilage approfondi des données"
        description="Statistiques descriptives, distributions, valeurs aberrantes (IQR), corrélations de Pearson et rapport de qualité explicite."
        actions={
          <>
            <Select
              value={dataset.id}
              onChange={(e) => {
                setSelectedDsId(e.target.value);
                setSelectedColName('');
              }}
              aria-label="Choisir le jeu de données"
              className="w-44 py-2 text-xs"
            >
              {project.datasets.map((ds) => (
                <option key={ds.id} value={ds.id}>{ds.name}</option>
              ))}
            </Select>
            <Button variant="secondary" onClick={handleExportReport}>
              <Download className="h-4 w-4" />
              Exporter le rapport
            </Button>
          </>
        }
      />

      {/* Quality dimensions strip */}
      <Surface className="grid grid-cols-2 md:grid-cols-5 divide-y md:divide-y-0 md:divide-x divide-slate-200 dark:divide-slate-800">
        <div className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Score global</p>
          <p className="mt-1 font-mono text-2xl font-semibold tabular-nums text-blue-700 dark:text-blue-400">
            {formatPercent(profile.quality.overall)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Complétude</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatPercent(profile.quality.completeness)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Unicité</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatPercent(profile.quality.uniqueness)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Validité</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatPercent(profile.quality.validity)}
          </p>
        </div>
        <div className="p-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">Cohérence</p>
          <p className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-900 dark:text-white">
            {formatPercent(profile.quality.consistency)}
          </p>
        </div>
      </Surface>

      <p className="text-xs text-slate-500 dark:text-slate-400">
        {profile.quality.accuracyNote} · {profile.rowCount} lignes analysées · {profile.columnCount} colonnes · {profile.duplicateRowCount} doublon(s) exact(s).
      </p>

      {/* Column table */}
      <Surface className="overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Colonne</th>
                <th className="px-3 py-2.5 font-semibold">Type détecté</th>
                <th className="px-3 py-2.5 font-semibold text-right">Nulls / Vides</th>
                <th className="px-3 py-2.5 font-semibold text-right">Uniques</th>
                <th className="px-3 py-2.5 font-semibold text-right">Complétude</th>
                <th className="px-3 py-2.5 font-semibold text-right">Validité</th>
                <th className="px-3 py-2.5 font-semibold text-right">Anomalies</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {profile.columns.map((col) => {
                const selected = col.name === activeCol?.name;
                const anomCount = col.outlierCount + col.inconsistentCaseCount + col.leadingTrailingSpaceCount + col.invalidExamples.length;
                return (
                  <tr
                    key={col.name}
                    onClick={() => setSelectedColName(col.name)}
                    className={`h-10 cursor-pointer transition-colors ${
                      selected
                        ? 'bg-blue-50/70 dark:bg-blue-950/30'
                        : 'hover:bg-slate-50 dark:hover:bg-slate-800/40'
                    }`}
                  >
                    <td className="px-4 py-2 font-mono font-semibold text-slate-900 dark:text-slate-100">{col.name}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{col.detectedKind}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {col.nullCount + col.emptyCount}
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-slate-700 dark:text-slate-300">
                      {col.uniqueCount} ({Math.round(col.cardinalityRatio * 100)}%)
                    </td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatPercent(col.completenessPercent)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums">{formatPercent(col.validityPercent)}</td>
                    <td className="px-3 py-2 text-right font-mono tabular-nums text-amber-700 dark:text-amber-400">
                      {anomCount > 0 ? anomCount : '0'}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </Surface>

      {/* Column detail & charts */}
      {activeCol && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <Surface className="lg:col-span-7 p-5 space-y-4">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100 font-mono">
                Distribution — {activeCol.name}
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                {activeCol.histogram
                  ? 'Histogramme des valeurs numériques observées.'
                  : 'Répartition des catégories les plus fréquentes.'}
              </p>
            </div>
            <div className="h-60 w-full min-w-0">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={
                    activeCol.histogram
                      ? activeCol.histogram.map((b) => ({ name: b.label, count: b.count }))
                      : activeCol.topCategories.map((c) => ({ name: c.value, count: c.count }))
                  }
                  margin={{ top: 8, right: 12, left: -16, bottom: 0 }}
                >
                  <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                  <XAxis
                    dataKey="name"
                    tick={{ fontSize: 11, fill: '#64748b' }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                  <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '6px' }} />
                  <Bar dataKey="count" fill="#2563eb" radius={[4, 4, 0, 0]} maxBarSize={48} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </Surface>

          <Surface className="lg:col-span-5 p-5 space-y-4">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Détails statistiques &amp; qualité
            </h3>
            {activeCol.stats ? (
              <div className="grid grid-cols-2 gap-3 text-xs font-mono">
                <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/60">
                  <span className="text-slate-500 block">Min / Max</span>
                  <span className="text-slate-900 dark:text-white font-semibold tabular-nums">
                    {activeCol.stats.min} / {activeCol.stats.max}
                  </span>
                </div>
                <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/60">
                  <span className="text-slate-500 block">Moyenne</span>
                  <span className="text-slate-900 dark:text-white font-semibold tabular-nums">
                    {activeCol.stats.mean}
                  </span>
                </div>
                <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/60">
                  <span className="text-slate-500 block">Médiane</span>
                  <span className="text-slate-900 dark:text-white font-semibold tabular-nums">
                    {activeCol.stats.median}
                  </span>
                </div>
                <div className="p-2.5 rounded bg-slate-50 dark:bg-slate-800/60">
                  <span className="text-slate-500 block">Écart-type</span>
                  <span className="text-slate-900 dark:text-white font-semibold tabular-nums">
                    {activeCol.stats.stdDev}
                  </span>
                </div>
              </div>
            ) : null}

            <div className="space-y-2 text-xs text-slate-600 dark:text-slate-400">
              <p>Espaces superflus : <strong className="font-mono text-slate-900 dark:text-white tabular-nums">{activeCol.leadingTrailingSpaceCount}</strong></p>
              <p>Variantes de casse : <strong className="font-mono text-slate-900 dark:text-white tabular-nums">{activeCol.inconsistentCaseCount}</strong></p>
              <p>Valeurs aberrantes (IQR 1.5x) : <strong className="font-mono text-slate-900 dark:text-white tabular-nums">{activeCol.outlierCount}</strong></p>
              {activeCol.invalidExamples.length > 0 && (
                <p className="text-red-700 dark:text-red-400">
                  Exemples invalides : <span className="font-mono">{activeCol.invalidExamples.join(', ')}</span>
                </p>
              )}
            </div>

            {profile.correlations.length > 0 && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">Corrélations de Pearson</p>
                {profile.correlations.map((corr) => (
                  <div key={`${corr.x}_${corr.y}`} className="flex items-center justify-between text-xs font-mono">
                    <span className="text-slate-600 dark:text-slate-400">{corr.x} ↔ {corr.y}</span>
                    <span className="font-semibold text-slate-900 dark:text-white tabular-nums">r = {corr.r}</span>
                  </div>
                ))}
              </div>
            )}
          </Surface>
        </div>
      )}
    </div>
  );
}
