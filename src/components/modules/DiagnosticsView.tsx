import React, { useState } from 'react';
import { Check, Eye, X } from 'lucide-react';
import type { DiagnosticIssue, StudioProject } from '../../types/studio';
import { Button, SectionTitle, SeverityText, Surface } from '../ui/primitives';

export function DiagnosticsView({
  project,
  onUpdateDiagnosticStatus,
  onApplyDiagnosticFix,
}: {
  project: StudioProject;
  onUpdateDiagnosticStatus: (id: string, status: DiagnosticIssue['status']) => void;
  onApplyDiagnosticFix: (issue: DiagnosticIssue) => void;
}) {
  const [filter, setFilter] = useState<'all' | 'open' | 'fixed' | 'ignored'>('all');
  const [expandedId, setExpandedId] = useState<string | null>(project.diagnostics[0]?.id ?? null);

  const visible = project.diagnostics.filter((d) => (filter === 'all' ? true : d.status === filter));

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Diagnostics & correction des erreurs"
        description="Moteur de détection des anomalies de schéma, types, doublons, formats et statistiques. Toute correction de données requiert votre validation."
      />

      <div className="flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg w-fit">
        {(
          [
            { id: 'all', label: `Toutes (${project.diagnostics.length})` },
            { id: 'open', label: `Ouvertes (${project.diagnostics.filter((d) => d.status === 'open').length})` },
            { id: 'fixed', label: `Corrigées (${project.diagnostics.filter((d) => d.status === 'fixed').length})` },
            { id: 'ignored', label: `Ignorées (${project.diagnostics.filter((d) => d.status === 'ignored').length})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
              filter === tab.id
                ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                : 'text-slate-600 hover:text-slate-900 dark:text-slate-400'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      <div className="space-y-3">
        {visible.map((issue) => {
          const isOpen = expandedId === issue.id;
          return (
            <Surface key={issue.id} className="p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-xs">
                    <SeverityText severity={issue.severity} />
                    <span className="text-slate-400">·</span>
                    <span className="font-mono text-slate-500 dark:text-slate-400">{issue.location}</span>
                    <span className="text-slate-400">·</span>
                    <span className="text-slate-600 dark:text-slate-300">
                      {issue.status === 'open'
                        ? 'Ouverte'
                        : issue.status === 'fixed'
                          ? 'Corrigée'
                          : issue.status === 'reviewing'
                            ? 'En examen'
                            : 'Ignorée'}
                    </span>
                  </div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">{issue.title}</h3>
                </div>

                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  {issue.status !== 'fixed' && (
                    <Button size="sm" variant="primary" onClick={() => onApplyDiagnosticFix(issue)}>
                      <Check className="h-3.5 w-3.5" />
                      Corriger
                    </Button>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      setExpandedId(isOpen ? null : issue.id);
                      if (issue.status === 'open') onUpdateDiagnosticStatus(issue.id, 'reviewing');
                    }}
                  >
                    <Eye className="h-3.5 w-3.5" />
                    Examiner
                  </Button>
                  {issue.status !== 'ignored' && issue.status !== 'fixed' && (
                    <Button size="sm" variant="ghost" onClick={() => onUpdateDiagnosticStatus(issue.id, 'ignored')}>
                      <X className="h-3.5 w-3.5" />
                      Ignorer
                    </Button>
                  )}
                </div>
              </div>

              {isOpen && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3 text-xs">
                  <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                      <p className="font-semibold text-slate-700 dark:text-slate-300">Cause probable</p>
                      <p className="mt-1 text-slate-600 dark:text-slate-400">{issue.probableCause}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-700 dark:text-slate-300">Impact</p>
                      <p className="mt-1 text-slate-600 dark:text-slate-400">{issue.impact}</p>
                    </div>
                    <div>
                      <p className="font-semibold text-slate-700 dark:text-slate-300">Correction proposée</p>
                      <p className="mt-1 text-slate-600 dark:text-slate-400">{issue.suggestion}</p>
                    </div>
                  </div>
                  {issue.fixSql && (
                    <pre className="rounded bg-slate-950 text-slate-100 p-3 text-xs font-mono overflow-x-auto">
                      {issue.fixSql}
                    </pre>
                  )}
                </div>
              )}
            </Surface>
          );
        })}

        {visible.length === 0 && (
          <Surface className="p-8 text-center text-sm text-slate-500">
            Aucun diagnostic dans cette catégorie.
          </Surface>
        )}
      </div>
    </div>
  );
}
