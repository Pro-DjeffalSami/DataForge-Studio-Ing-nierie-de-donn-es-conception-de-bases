import React, { useState } from 'react';
import { ArrowDown, ArrowUp, CheckCircle2, Play, Plus } from 'lucide-react';
import { computeStatisticalScaling, previewCleaningAction } from '../../lib/cleaningEngine';
import { profileDataset } from '../../lib/profilingEngine';
import { safeId } from '../../lib/utils';
import type {
  PipelineDefinition,
  PipelineRunRecord,
  PipelineStageType,
  PipelineStepReport,
  StudioProject,
} from '../../types/studio';
import { Button, Input, SectionTitle, Select, Surface } from '../ui/primitives';

export function PipelinesView({
  project,
  onUpdatePipelines,
}: {
  project: StudioProject;
  onUpdatePipelines: (pipelines: PipelineDefinition[]) => void;
}) {
  const [selectedPipeId, setSelectedPipeId] = useState(project.pipelines[0]?.id ?? '');
  const [newStepName, setNewStepName] = useState('');
  const [newStepType, setNewStepType] = useState<PipelineStageType>('validate');
  const [notice, setNotice] = useState<string | null>(null);

  const pipeline = project.pipelines.find((p) => p.id === selectedPipeId) ?? project.pipelines[0];

  const handleToggleStep = (stepId: string) => {
    if (!pipeline) return;
    const next = project.pipelines.map((p) =>
      p.id === pipeline.id
        ? { ...p, steps: p.steps.map((s) => (s.id === stepId ? { ...s, enabled: !s.enabled } : s)) }
        : p,
    );
    onUpdatePipelines(next);
  };

  const handleMoveStep = (index: number, delta: number) => {
    if (!pipeline) return;
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= pipeline.steps.length) return;
    const cloned = [...pipeline.steps];
    const [moved] = cloned.splice(index, 1);
    cloned.splice(targetIdx, 0, moved);
    const reordered = cloned.map((s, i) => ({ ...s, order: i + 1 }));
    onUpdatePipelines(project.pipelines.map((p) => (p.id === pipeline.id ? { ...p, steps: reordered } : p)));
  };

  const handleAddStep = (e: React.FormEvent) => {
    e.preventDefault();
    if (!pipeline || !newStepName.trim()) return;
    const nextStep = {
      id: safeId('step'),
      order: pipeline.steps.length + 1,
      type: newStepType,
      name: newStepName.trim(),
      configSummary: `Étape ${newStepType} ajoutée par l’utilisateur`,
      enabled: true,
      params: {},
    };
    onUpdatePipelines(
      project.pipelines.map((p) => (p.id === pipeline.id ? { ...p, steps: [...p.steps, nextStep] } : p)),
    );
    setNewStepName('');
  };

  const handleRunPipeline = () => {
    if (!pipeline) return;
    const targetDs = project.datasets.find((d) => d.id === pipeline.targetDatasetId) ?? project.datasets[0];
    if (!targetDs) return;

    const runStart = performance.now();
    let workingRows = [...targetDs.rows];
    let totalIssues = 0;
    const stepReports: PipelineStepReport[] = [];

    for (const step of pipeline.steps) {
      const sStart = performance.now();
      const inputCount = workingRows.length;

      if (!step.enabled) {
        stepReports.push({
          stepId: step.id,
          name: step.name,
          type: step.type,
          status: 'skipped',
          inputRows: inputCount,
          outputRows: inputCount,
          durationMs: 0,
          message: 'Étape désactivée.',
        });
        continue;
      }

      if (step.type === 'validate') {
        const prof = profileDataset(targetDs.id, targetDs.name, workingRows);
        const invalids = prof.columns.reduce((acc, c) => acc + c.invalidExamples.length + c.nullCount, 0);
        totalIssues += invalids;
        stepReports.push({
          stepId: step.id,
          name: step.name,
          type: step.type,
          status: invalids > 0 ? 'warning' : 'success',
          inputRows: inputCount,
          outputRows: workingRows.length,
          durationMs: Number((performance.now() - sStart).toFixed(2)),
          message: `${invalids} anomalie(s) détectée(s) (${prof.duplicateRowCount} doublon(s)).`,
        });
      } else if (step.type === 'clean') {
        const trimmed = previewCleaningAction(workingRows, 'trim_whitespace');
        const dedup = previewCleaningAction(trimmed.rows, 'deduplicate');
        workingRows = dedup.rows;
        stepReports.push({
          stepId: step.id,
          name: step.name,
          type: step.type,
          status: 'success',
          inputRows: inputCount,
          outputRows: workingRows.length,
          durationMs: Number((performance.now() - sStart).toFixed(2)),
          message: `${trimmed.affectedCells} espace(s) nettoyé(s), ${dedup.removedRows} doublon(s) retiré(s).`,
        });
      } else if (step.type === 'transform') {
        const dated = previewCleaningAction(workingRows, 'standardize_dates');
        workingRows = dated.rows;
        stepReports.push({
          stepId: step.id,
          name: step.name,
          type: step.type,
          status: 'success',
          inputRows: inputCount,
          outputRows: workingRows.length,
          durationMs: Number((performance.now() - sStart).toFixed(2)),
          message: `${dated.affectedCells} date(s) standardisée(s) au format ISO.`,
        });
      } else if (step.type === 'normalize') {
        const firstNum = profileDataset(targetDs.id, targetDs.name, workingRows).columns.find(
          (c) => c.detectedKind === 'numeric',
        )?.name;
        const scaled = firstNum ? computeStatisticalScaling(workingRows, firstNum, 'minmax') : null;
        stepReports.push({
          stepId: step.id,
          name: step.name,
          type: step.type,
          status: 'success',
          inputRows: inputCount,
          outputRows: workingRows.length,
          durationMs: Number((performance.now() - sStart).toFixed(2)),
          message: scaled
            ? `Scaling Min-Max vérifié sur "${firstNum}" [${scaled.summary.afterMin}, ${scaled.summary.afterMax}].`
            : 'Aucune colonne numérique détectée.',
        });
      } else if (step.type === 'quality_gate') {
        const prof = profileDataset(targetDs.id, targetDs.name, workingRows);
        const threshold = Number(step.params.threshold ?? 90);
        const pass = prof.quality.completeness >= threshold;
        stepReports.push({
          stepId: step.id,
          name: step.name,
          type: step.type,
          status: pass ? 'success' : 'warning',
          inputRows: inputCount,
          outputRows: workingRows.length,
          durationMs: Number((performance.now() - sStart).toFixed(2)),
          message: `Complétude ${prof.quality.completeness}% (seuil : ${threshold}%).`,
        });
      } else {
        stepReports.push({
          stepId: step.id,
          name: step.name,
          type: step.type,
          status: 'success',
          inputRows: inputCount,
          outputRows: workingRows.length,
          durationMs: Number((performance.now() - sStart).toFixed(2)),
          message: `Étape exécutée (${workingRows.length} lignes).`,
        });
      }
    }

    const overallStatus = stepReports.some((r) => r.status === 'failed')
      ? 'failed'
      : stepReports.some((r) => r.status === 'warning')
        ? 'warning'
        : 'success';

    const run: PipelineRunRecord = {
      id: safeId('run'),
      pipelineId: pipeline.id,
      status: overallStatus,
      rowsProcessed: targetDs.rows.length,
      issuesDetected: totalIssues,
      durationMs: Math.max(1, Math.round(performance.now() - runStart)),
      executedAt: new Date().toISOString(),
      stepReports,
    };

    onUpdatePipelines(
      project.pipelines.map((p) => (p.id === pipeline.id ? { ...p, runs: [run, ...p.runs] } : p)),
    );
    setNotice(`Pipeline exécuté (${run.status}) : ${run.rowsProcessed} lignes traitées en ${run.durationMs} ms.`);
  };

  if (!pipeline) {
    return (
      <div className="space-y-4">
        <SectionTitle title="Pipelines de données" />
        <Surface className="p-10 text-center text-sm text-slate-500">Aucun pipeline configuré.</Surface>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Pipelines & automatisation"
        description="Orchestrez vos étapes de validation, nettoyage, transformation et contrôle qualité. Architecture extensible vers dbt pour les modèles analytiques."
        actions={
          <>
            <Select
              value={pipeline.id}
              onChange={(e) => setSelectedPipeId(e.target.value)}
              className="w-56 py-2 text-xs"
              aria-label="Choisir un pipeline"
            >
              {project.pipelines.map((p) => (
                <option key={p.id} value={p.id}>{p.name}</option>
              ))}
            </Select>
            <Button variant="primary" onClick={handleRunPipeline}>
              <Play className="h-4 w-4" />
              Exécuter
            </Button>
          </>
        }
      />

      {notice && (
        <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-2.5 text-xs text-emerald-800 dark:border-emerald-900 dark:bg-emerald-950/40 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {notice}
        </div>
      )}

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <Surface className="xl:col-span-7 p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Étapes du pipeline ({pipeline.steps.length})
          </h3>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {pipeline.steps.map((step, idx) => (
              <div key={step.id} className="py-3 flex items-center justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <input
                    type="checkbox"
                    checked={step.enabled}
                    onChange={() => handleToggleStep(step.id)}
                    className="mt-1"
                    aria-label={`Activer l’étape ${step.name}`}
                  />
                  <div className="min-w-0">
                    <p className={`text-sm font-medium ${step.enabled ? 'text-slate-900 dark:text-slate-100' : 'text-slate-400 line-through'}`}>
                      {idx + 1}. {step.name}
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
                      {step.type} · {step.configSummary}
                    </p>
                  </div>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <Button size="sm" variant="ghost" onClick={() => handleMoveStep(idx, -1)} disabled={idx === 0} aria-label="Monter l’étape">
                    <ArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => handleMoveStep(idx, 1)} disabled={idx === pipeline.steps.length - 1} aria-label="Descendre l’étape">
                    <ArrowDown className="h-3.5 w-3.5" />
                  </Button>
                </div>
              </div>
            ))}
          </div>

          <form onSubmit={handleAddStep} className="pt-3 border-t border-slate-100 dark:border-slate-800 flex flex-wrap items-center gap-2">
            <Input
              value={newStepName}
              onChange={(e) => setNewStepName(e.target.value)}
              placeholder="Nom de la nouvelle étape"
              className="flex-1 min-w-[180px] py-1.5 text-xs"
            />
            <Select value={newStepType} onChange={(e) => setNewStepType(e.target.value as PipelineStageType)} className="w-36 py-1.5 text-xs">
              <option value="extract">extract</option>
              <option value="validate">validate</option>
              <option value="clean">clean</option>
              <option value="transform">transform</option>
              <option value="normalize">normalize</option>
              <option value="quality_gate">quality_gate</option>
              <option value="load">load</option>
              <option value="report">report</option>
            </Select>
            <Button type="submit" size="sm" variant="secondary">
              <Plus className="h-3.5 w-3.5" />
              Ajouter
            </Button>
          </form>
        </Surface>

        <Surface className="xl:col-span-5 p-5 space-y-4">
          <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
            Historique d’exécutions ({pipeline.runs.length})
          </h3>
          <div className="space-y-4 max-h-[520px] overflow-y-auto">
            {pipeline.runs.map((run) => (
              <div key={run.id} className="rounded-md border border-slate-200 dark:border-slate-800 p-3.5 space-y-2">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-mono font-semibold text-slate-900 dark:text-slate-100">
                    {run.status === 'success' ? 'Succès' : run.status === 'warning' ? 'Avertissements' : 'Échec'}
                  </span>
                  <span className="font-mono text-slate-500 tabular-nums">
                    {run.rowsProcessed} lignes · {run.durationMs} ms
                  </span>
                </div>
                <div className="divide-y divide-slate-100 dark:divide-slate-800/80 text-xs">
                  {run.stepReports.map((sr) => (
                    <div key={sr.stepId} className="py-1.5 flex items-start justify-between gap-2">
                      <span className="text-slate-700 dark:text-slate-300 truncate">{sr.name}</span>
                      <span className="text-slate-500 dark:text-slate-400 text-right shrink-0 max-w-[55%] truncate">
                        {sr.message}
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </div>
        </Surface>
      </div>
    </div>
  );
}
