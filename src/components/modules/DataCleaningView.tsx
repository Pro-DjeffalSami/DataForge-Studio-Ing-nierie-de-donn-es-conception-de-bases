import React, { useMemo, useState } from 'react';
import { CheckCircle2, Download, RotateCcw, Sparkles } from 'lucide-react';
import { previewCleaningAction } from '../../lib/cleaningEngine';
import { rowsToCsv, rowsToSqlInserts, safeId, triggerFileDownload } from '../../lib/utils';
import type { CleaningActionType, CleaningStep, DataRow, StudioProject } from '../../types/studio';
import { Button, DataGridTable, Input, SectionTitle, Select, Surface } from '../ui/primitives';

const ACTION_LABELS: Record<CleaningActionType, string> = {
  deduplicate: 'Supprimer les doublons exacts',
  trim_whitespace: 'Supprimer les espaces superflus',
  normalize_case: 'Uniformiser la casse',
  fill_missing: 'Remplacer les valeurs manquantes',
  standardize_dates: 'Standardiser les dates (ISO)',
  remove_invalid_chars: 'Retirer les caractères invalides',
  cast_type: 'Convertir le type de données',
  clamp_outliers: 'Écrêter les valeurs aberrantes (IQR)',
  rename_column: 'Renommer une colonne',
  merge_columns: 'Fusionner deux colonnes',
  split_column: 'Diviser une colonne',
  filter_rows: 'Filtrer les lignes',
  custom_replace: 'Remplacement personnalisé',
};

export function DataCleaningView({
  project,
  onApplyCleaning,
  onUndoCleaning,
}: {
  project: StudioProject;
  onApplyCleaning: (datasetId: string, nextRows: DataRow[], step: CleaningStep) => void;
  onUndoCleaning: (datasetId: string) => void;
}) {
  const [selectedDsId, setSelectedDsId] = useState(project.datasets[0]?.id ?? '');
  const dataset = project.datasets.find((d) => d.id === selectedDsId) ?? project.datasets[0];
  const columns = useMemo(
    () => (dataset && dataset.rows.length > 0 ? Object.keys(dataset.rows[0]) : []),
    [dataset],
  );

  const [action, setAction] = useState<CleaningActionType>('trim_whitespace');
  const [column, setColumn] = useState('');
  const [caseMode, setCaseMode] = useState('lower');
  const [fillStrategy, setFillStrategy] = useState('median');
  const [customVal, setCustomVal] = useState('');
  const [newName, setNewName] = useState('');
  const [mergeColB, setMergeColB] = useState('');
  const [separator, setSeparator] = useState(' ');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterOp, setFilterOp] = useState('not_null');
  const [targetType, setTargetType] = useState('number');
  const [notice, setNotice] = useState<string | null>(null);

  const params = useMemo((): Record<string, string | number | boolean> => {
    if (action === 'normalize_case') return { mode: caseMode };
    if (action === 'fill_missing') return { strategy: fillStrategy, value: customVal };
    if (action === 'rename_column') return { newName };
    if (action === 'merge_columns') return { colA: column || columns[0] || '', colB: mergeColB || columns[1] || '', separator, targetName: newName || 'colonne_fusionnee' };
    if (action === 'split_column') return { separator, partA: `${column || 'col'}_1`, partB: `${column || 'col'}_2` };
    if (action === 'filter_rows') return { operator: filterOp, value: customVal };
    if (action === 'custom_replace') return { search: searchTerm, replace: customVal };
    if (action === 'cast_type') return { targetType };
    return {};
  }, [action, caseMode, column, columns, customVal, fillStrategy, filterOp, mergeColB, newName, searchTerm, separator, targetType]);

  const preview = useMemo(() => {
    if (!dataset) return null;
    const effectiveCol = column || (['deduplicate', 'trim_whitespace', 'standardize_dates'].includes(action) ? undefined : columns[0]);
    return previewCleaningAction(dataset.rows, action, effectiveCol, params);
  }, [dataset, action, column, columns, params]);

  const handleApply = () => {
    if (!dataset || !preview || preview.affectedCells === 0) return;
    const step: CleaningStep = {
      id: safeId('clean'),
      action,
      column: column || 'Toutes colonnes',
      params,
      label: ACTION_LABELS[action],
      appliedAt: new Date().toISOString(),
      affectedCells: preview.affectedCells,
      affectedRows: preview.affectedRows,
    };
    onApplyCleaning(dataset.id, preview.rows, step);
    setNotice(`Transformation appliquée : ${preview.affectedCells} cellule(s) / ${preview.removedRows} ligne(s) supprimée(s).`);
  };

  if (!dataset || !preview) {
    return (
      <div className="space-y-4">
        <SectionTitle title="Laboratoire de nettoyage" />
        <Surface className="p-10 text-center text-sm text-slate-500">Aucun jeu de données à nettoyer.</Surface>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Laboratoire de nettoyage des données"
        description="Prévisualisez chaque transformation cellule par cellule avant de l’appliquer. Toutes les opérations sont traçables et réversibles."
        actions={
          <>
            <Select
              value={dataset.id}
              onChange={(e) => {
                setSelectedDsId(e.target.value);
                setColumn('');
                setNotice(null);
              }}
              className="w-40 py-2 text-xs"
              aria-label="Sélectionner un dataset"
            >
              {project.datasets.map((ds) => (
                <option key={ds.id} value={ds.id}>{ds.name}</option>
              ))}
            </Select>
            <Button
              variant="secondary"
              onClick={() => triggerFileDownload(rowsToCsv(dataset.rows), `${dataset.name}_clean.csv`, 'text/csv;charset=utf-8')}
            >
              <Download className="h-4 w-4" />
              CSV
            </Button>
            <Button
              variant="secondary"
              onClick={() => triggerFileDownload(rowsToSqlInserts(dataset.name, dataset.rows), `${dataset.name}_clean.sql`)}
            >
              SQL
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
        {/* Controls */}
        <Surface className="xl:col-span-4 p-5 space-y-4 h-fit">
          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Transformation</label>
            <Select value={action} onChange={(e) => setAction(e.target.value as CleaningActionType)}>
              {(Object.entries(ACTION_LABELS) as Array<[CleaningActionType, string]>).map(([k, lbl]) => (
                <option key={k} value={k}>{lbl}</option>
              ))}
            </Select>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Colonne ciblée</label>
            <Select value={column} onChange={(e) => setColumn(e.target.value)}>
              {['deduplicate', 'trim_whitespace', 'standardize_dates'].includes(action) && (
                <option value="">Toutes les colonnes</option>
              )}
              {columns.map((c) => (
                <option key={c} value={c}>{c}</option>
              ))}
            </Select>
          </div>

          {action === 'normalize_case' && (
            <Select value={caseMode} onChange={(e) => setCaseMode(e.target.value)}>
              <option value="lower">minuscules</option>
              <option value="upper">MAJUSCULES</option>
              <option value="title">Casse De Titre</option>
            </Select>
          )}

          {action === 'fill_missing' && (
            <div className="space-y-2">
              <Select value={fillStrategy} onChange={(e) => setFillStrategy(e.target.value)}>
                <option value="median">Médiane (numérique)</option>
                <option value="mean">Moyenne (numérique)</option>
                <option value="custom">Valeur personnalisée</option>
              </Select>
              {fillStrategy === 'custom' && (
                <Input value={customVal} onChange={(e) => setCustomVal(e.target.value)} placeholder="Valeur de remplacement" />
              )}
            </div>
          )}

          {action === 'cast_type' && (
            <Select value={targetType} onChange={(e) => setTargetType(e.target.value)}>
              <option value="number">Nombre</option>
              <option value="string">Chaîne de caractères</option>
              <option value="boolean">Booléen</option>
            </Select>
          )}

          {action === 'rename_column' && (
            <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nouveau nom de colonne" />
          )}

          {action === 'merge_columns' && (
            <div className="space-y-2">
              <Select value={mergeColB} onChange={(e) => setMergeColB(e.target.value)}>
                {columns.map((c) => (
                  <option key={c} value={c}>Avec : {c}</option>
                ))}
              </Select>
              <Input value={separator} onChange={(e) => setSeparator(e.target.value)} placeholder="Séparateur" />
              <Input value={newName} onChange={(e) => setNewName(e.target.value)} placeholder="Nom colonne cible" />
            </div>
          )}

          {action === 'split_column' && (
            <Input value={separator} onChange={(e) => setSeparator(e.target.value)} placeholder="Séparateur (ex: @ ou espace)" />
          )}

          {action === 'filter_rows' && (
            <div className="space-y-2">
              <Select value={filterOp} onChange={(e) => setFilterOp(e.target.value)}>
                <option value="not_null">Conserver non vides</option>
                <option value="equals">Égal à</option>
                <option value="contains">Contient</option>
                <option value="gt">Supérieur à</option>
                <option value="lt">Inférieur à</option>
              </Select>
              {filterOp !== 'not_null' && (
                <Input value={customVal} onChange={(e) => setCustomVal(e.target.value)} placeholder="Valeur filtre" />
              )}
            </div>
          )}

          {action === 'custom_replace' && (
            <div className="space-y-2">
              <Input value={searchTerm} onChange={(e) => setSearchTerm(e.target.value)} placeholder="Rechercher" />
              <Input value={customVal} onChange={(e) => setCustomVal(e.target.value)} placeholder="Remplacer par" />
            </div>
          )}

          <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2">
            <div className="text-xs text-slate-600 dark:text-slate-400 tabular-nums">
              Impact prévisualisé : <strong className="text-slate-900 dark:text-white">{preview.affectedCells}</strong> modification(s)
              {preview.removedRows > 0 ? ` · ${preview.removedRows} ligne(s) supprimée(s)` : ''}
            </div>
            <div className="flex items-center gap-2">
              <Button
                variant="primary"
                className="flex-1"
                onClick={handleApply}
                disabled={preview.affectedCells === 0 && preview.removedRows === 0}
              >
                <Sparkles className="h-4 w-4" />
                Appliquer
              </Button>
              <Button
                variant="secondary"
                onClick={() => {
                  onUndoCleaning(dataset.id);
                  setNotice('Dernière transformation annulée.');
                }}
                disabled={dataset.cleaningHistory.length === 0}
                aria-label="Annuler la dernière transformation"
              >
                <RotateCcw className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* History */}
          {dataset.cleaningHistory.length > 0 && (
            <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-1.5">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Historique traçable ({dataset.cleaningHistory.length})
              </p>
              <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400">
                {dataset.cleaningHistory.slice(-5).reverse().map((h) => (
                  <li key={h.id} className="truncate font-mono">
                    {h.label} ({h.affectedCells})
                  </li>
                ))}
              </ul>
            </div>
          )}
        </Surface>

        {/* Diff preview + table */}
        <div className="xl:col-span-8 space-y-5">
          <Surface className="p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Prévisualisation avant / après ({preview.diffs.length})
            </h3>
            {preview.diffs.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Aucun changement détecté avec les paramètres sélectionnés.
              </p>
            ) : (
              <div className="overflow-x-auto max-h-60 overflow-y-auto border border-slate-200 dark:border-slate-800 rounded-md">
                <table className="w-full text-left border-collapse text-xs font-mono">
                  <thead className="bg-slate-50 dark:bg-slate-800/60 border-b border-slate-200 dark:border-slate-800 sticky top-0">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Ligne</th>
                      <th className="px-3 py-2 font-semibold">Colonne</th>
                      <th className="px-3 py-2 font-semibold">Avant</th>
                      <th className="px-3 py-2 font-semibold">Après</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {preview.diffs.slice(0, 30).map((d, i) => (
                      <tr key={`${d.rowIndex}_${d.column}_${i}`} className="h-8">
                        <td className="px-3 py-1 tabular-nums text-slate-500">{d.rowIndex + 1}</td>
                        <td className="px-3 py-1 text-slate-700 dark:text-slate-300">{d.column}</td>
                        <td className="px-3 py-1 text-red-700 dark:text-red-400 whitespace-pre">
                          {d.before === null ? 'NULL' : String(d.before)}
                        </td>
                        <td className="px-3 py-1 text-emerald-700 dark:text-emerald-400 whitespace-pre">
                          {d.after === null ? 'NULL' : String(d.after)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Surface>

          <Surface className="p-5 space-y-3">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Aperçu du jeu de données actif ({dataset.rows.length} lignes)
            </h3>
            <DataGridTable rows={dataset.rows} pageSize={8} />
          </Surface>
        </div>
      </div>
    </div>
  );
}
