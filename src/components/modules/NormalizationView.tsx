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
import { computeStatisticalScaling } from '../../lib/cleaningEngine';
import { profileDataset } from '../../lib/profilingEngine';
import { analyzeRelationalNormalization } from '../../lib/schemaGenerators';
import type { StatisticalScalingMethod, StudioProject } from '../../types/studio';
import { SectionTitle, Select, SeverityText, Surface } from '../ui/primitives';

export function NormalizationView({ project }: { project: StudioProject }) {
  const [tab, setTab] = useState<'relational' | 'statistical'>('relational');
  const [selectedDsId, setSelectedDsId] = useState(project.datasets[0]?.id ?? '');
  const [method, setMethod] = useState<StatisticalScalingMethod>('minmax');

  const findings = useMemo(
    () => analyzeRelationalNormalization(project.tables, project.relations),
    [project.tables, project.relations],
  );

  const dataset = project.datasets.find((d) => d.id === selectedDsId) ?? project.datasets[0];
  const numericCols = useMemo(() => {
    if (!dataset) return [];
    const profile = profileDataset(dataset.id, dataset.name, dataset.rows);
    return profile.columns.filter((c) => c.detectedKind === 'numeric').map((c) => c.name);
  }, [dataset]);

  const [selectedCol, setSelectedCol] = useState('');
  const activeCol = numericCols.includes(selectedCol) ? selectedCol : numericCols[0] ?? '';

  const scaling = useMemo(() => {
    if (!dataset || !activeCol) return null;
    return computeStatisticalScaling(dataset.rows, activeCol, method);
  }, [dataset, activeCol, method]);

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Normalisation & modélisation"
        description="Distingue clairement l’analyse relationnelle (1NF, 2NF, 3NF, BCNF) et la mise à l’échelle statistique des variables numériques."
      />

      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setTab('relational')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
            tab === 'relational'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
          }`}
        >
          Relationnelle (1NF → BCNF)
        </button>
        <button
          type="button"
          onClick={() => setTab('statistical')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer ${
            tab === 'statistical'
              ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
              : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
          }`}
        >
          Statistique (Scaling)
        </button>
      </div>

      {tab === 'relational' ? (
        <div className="space-y-4">
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Recommandations calculées à partir du schéma ERD actif. Aucune modification automatique n’est appliquée sans votre validation.
          </p>
          {findings.length === 0 ? (
            <Surface className="p-8 text-center text-sm text-emerald-700 dark:text-emerald-400">
              Aucune anomalie structurelle de normalisation détectée sur les tables actuelles.
            </Surface>
          ) : (
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              {findings.map((f) => (
                <Surface key={f.id} className="p-5 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="font-mono text-xs text-blue-700 dark:text-blue-400 font-semibold">
                        {f.normalForm} · {f.tableName} · {f.dependencyType}
                      </p>
                      <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {f.title}
                      </h3>
                    </div>
                    <SeverityText severity={f.severity} />
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400">{f.description}</p>
                  <div className="space-y-1">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Anomalies potentielles</p>
                    <ul className="list-disc pl-4 space-y-0.5 text-xs text-slate-600 dark:text-slate-400">
                      {f.anomalies.map((a) => <li key={a}>{a}</li>)}
                    </ul>
                  </div>
                  <div className="space-y-1 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">Proposition de décomposition</p>
                    <ul className="list-disc pl-4 space-y-0.5 text-xs text-slate-700 dark:text-slate-300">
                      {f.proposedDecomposition.map((p) => <li key={p}>{p}</li>)}
                    </ul>
                  </div>
                </Surface>
              ))}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-5">
          <Surface className="p-4 flex flex-wrap items-center gap-4">
            <div className="w-44">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Jeu de données</label>
              <Select value={dataset?.id ?? ''} onChange={(e) => setSelectedDsId(e.target.value)} className="py-1.5 text-xs">
                {project.datasets.map((ds) => (
                  <option key={ds.id} value={ds.id}>{ds.name}</option>
                ))}
              </Select>
            </div>
            <div className="w-44">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Colonne numérique</label>
              <Select value={activeCol} onChange={(e) => setSelectedCol(e.target.value)} className="py-1.5 text-xs">
                {numericCols.map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </Select>
            </div>
            <div className="w-56">
              <label className="block text-[11px] font-medium text-slate-500 mb-1">Méthode</label>
              <Select value={method} onChange={(e) => setMethod(e.target.value as StatisticalScalingMethod)} className="py-1.5 text-xs">
                <option value="minmax">Min-Max Scaling [0, 1]</option>
                <option value="zscore">Standardisation Z-score</option>
                <option value="robust">Robust Scaling (médiane / IQR)</option>
                <option value="l2_vector">Normalisation vectorielle L2</option>
              </Select>
            </div>
          </Surface>

          {scaling ? (
            <>
              <Surface className="p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">Formule mathématique</p>
                  <p className="mt-1 font-mono text-base font-semibold text-slate-900 dark:text-white">
                    {scaling.formula}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-4 text-xs font-mono text-slate-600 dark:text-slate-400 tabular-nums">
                  {Object.entries(scaling.parameters).map(([k, v]) => (
                    <span key={k}>
                      {k} = <strong className="text-slate-900 dark:text-white">{v}</strong>
                    </span>
                  ))}
                </div>
              </Surface>

              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                <Surface className="lg:col-span-7 p-5 space-y-3">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Valeurs normalisées — {scaling.column}
                  </h3>
                  <div className="h-64 w-full min-w-0">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={scaling.samples} margin={{ top: 8, right: 12, left: -12, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis dataKey="rowIndex" tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fontSize: 11, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        <Tooltip contentStyle={{ fontSize: '12px', borderRadius: '6px' }} />
                        <Bar dataKey="normalized" fill="#1d4ed8" radius={[3, 3, 0, 0]} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </Surface>

                <Surface className="lg:col-span-5 p-5 space-y-3 overflow-x-auto">
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                    Avant / Après
                  </h3>
                  <div className="text-xs font-mono text-slate-500 tabular-nums pb-2 border-b border-slate-100 dark:border-slate-800">
                    Avant : [{scaling.summary.beforeMin}, {scaling.summary.beforeMax}] (μ={scaling.summary.beforeMean})
                    <br />
                    Après : [{scaling.summary.afterMin}, {scaling.summary.afterMax}] (μ={scaling.summary.afterMean})
                  </div>
                  <table className="w-full text-left border-collapse text-xs font-mono">
                    <thead>
                      <tr className="text-slate-500">
                        <th className="py-1.5">Ligne</th>
                        <th className="py-1.5 text-right">Originale</th>
                        <th className="py-1.5 text-right">Normalisée</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {scaling.samples.slice(0, 12).map((s) => (
                        <tr key={s.rowIndex} className="h-8">
                          <td className="py-1 tabular-nums text-slate-500">#{s.rowIndex + 1}</td>
                          <td className="py-1 text-right tabular-nums text-slate-800 dark:text-slate-200">{s.original}</td>
                          <td className="py-1 text-right tabular-nums text-blue-700 dark:text-blue-400 font-semibold">{s.normalized}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </Surface>
              </div>
            </>
          ) : (
            <Surface className="p-8 text-center text-sm text-slate-500">
              Aucune colonne numérique disponible pour la normalisation statistique.
            </Surface>
          )}
        </div>
      )}
    </div>
  );
}
