import React, { useState } from 'react';
import Papa from 'papaparse';
import { CheckCircle2, Download, Upload } from 'lucide-react';
import { generateSqlDdl } from '../../lib/schemaGenerators';
import { rowsToCsv, rowsToSqlInserts, safeId, triggerFileDownload } from '../../lib/utils';
import type { DataRow, DatasetRecord, StudioProject } from '../../types/studio';
import { Button, DataGridTable, Input, SectionTitle, Surface } from '../ui/primitives';

export function ImportExportView({
  project,
  onImportDataset,
}: {
  project: StudioProject;
  onImportDataset: (ds: DatasetRecord) => void;
}) {
  const [previewRows, setPreviewRows] = useState<DataRow[]>([]);
  const [datasetName, setDatasetName] = useState('');
  const [sourceFormat, setSourceFormat] = useState<'csv' | 'json'>('csv');
  const [rejectedCount, setRejectedCount] = useState(0);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setStatusMessage(null);
    setRejectedCount(0);

    const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[^a-zA-Z0-9_]/g, '_').toLowerCase();
    setDatasetName(baseName || 'import_data');

    const reader = new FileReader();
    reader.onload = () => {
      const content = String(reader.result ?? '');
      if (file.name.toLowerCase().endsWith('.json')) {
        setSourceFormat('json');
        try {
          const parsed = JSON.parse(content);
          const arr = Array.isArray(parsed) ? parsed : [parsed];
          const validRows: DataRow[] = [];
          let rejected = 0;
          for (const item of arr) {
            if (item && typeof item === 'object' && !Array.isArray(item)) {
              validRows.push(item as DataRow);
            } else {
              rejected += 1;
            }
          }
          setPreviewRows(validRows);
          setRejectedCount(rejected);
          setStatusMessage(`${validRows.length} ligne(s) JSON prévisualisée(s), ${rejected} rejetée(s).`);
        } catch {
          setStatusMessage('Erreur de parsing JSON : vérifiez la syntaxe du fichier.');
        }
      } else if (file.name.toLowerCase().endsWith('.csv') || file.name.toLowerCase().endsWith('.tsv')) {
        setSourceFormat('csv');
        const parsed = Papa.parse<Record<string, unknown>>(content, {
          header: true,
          skipEmptyLines: true,
          dynamicTyping: true,
        });
        const validRows: DataRow[] = [];
        for (const row of parsed.data) {
          const normalized: DataRow = {};
          Object.entries(row).forEach(([k, v]) => {
            normalized[k.trim()] =
              v === undefined ? null : typeof v === 'object' && v !== null ? JSON.stringify(v) : (v as DataRow[string]);
          });
          validRows.push(normalized);
        }
        setPreviewRows(validRows);
        setRejectedCount(parsed.errors.length);
        setStatusMessage(
          `${validRows.length} ligne(s) CSV détectée(s), ${parsed.errors.length} erreur(s) de parsing.`,
        );
      } else {
        setStatusMessage(
          'Les formats XLSX et Parquet sont pris en charge côté service Python (apps/analytics) dans l’architecture Docker ; importez un CSV ou JSON ici.',
        );
      }
    };
    reader.readAsText(file, 'utf-8');
  };

  const handleConfirmImport = () => {
    if (previewRows.length === 0 || !datasetName.trim()) return;
    const ds: DatasetRecord = {
      id: safeId('ds'),
      name: datasetName.trim(),
      description: `Jeu de données importé (${sourceFormat.toUpperCase()}) avec ${rejectedCount} ligne(s) rejetée(s).`,
      sourceFormat,
      rows: previewRows,
      updatedAt: new Date().toISOString(),
      cleaningHistory: [],
    };
    onImportDataset(ds);
    setStatusMessage(`Jeu de données "${ds.name}" ajouté au projet (${ds.rows.length} lignes).`);
    setPreviewRows([]);
    setDatasetName('');
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Importation & exportation"
        description="Importez vos fichiers CSV ou JSON avec détection automatique des colonnes et rapport de rejet. Exportez vos datasets nettoyés et schémas SQL/JSON."
      />

      <Surface className="p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Importer un fichier dans le projet
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Formats natifs navigateur : CSV, TSV, JSON. XLSX &amp; Parquet : prévus dans le microservice Python (`apps/analytics`).
            </p>
          </div>
          <label className="inline-flex items-center gap-2 rounded-md bg-blue-700 hover:bg-blue-800 text-white px-4 py-2 text-xs font-medium cursor-pointer whitespace-nowrap shrink-0 transition-colors">
            <Upload className="h-4 w-4" />
            Choisir un fichier
            <input type="file" accept=".csv,.tsv,.json,.xlsx,.parquet" onChange={handleFileUpload} className="sr-only" />
          </label>
        </div>

        {statusMessage && (
          <div className="rounded-md bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs text-slate-700 dark:text-slate-300 flex items-center gap-2">
            <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" />
            {statusMessage}
          </div>
        )}

        {previewRows.length > 0 && (
          <div className="space-y-4 pt-3 border-t border-slate-100 dark:border-slate-800">
            <div className="flex flex-wrap items-end gap-3">
              <div className="w-64">
                <label className="block text-xs font-medium text-slate-700 dark:text-slate-300 mb-1">Nom de la table / dataset</label>
                <Input value={datasetName} onChange={(e) => setDatasetName(e.target.value)} />
              </div>
              <Button variant="primary" onClick={handleConfirmImport}>
                Ajouter au projet ({previewRows.length} lignes)
              </Button>
            </div>
            <DataGridTable rows={previewRows.slice(0, 50)} pageSize={6} />
          </div>
        )}
      </Surface>

      {/* Export catalog */}
      <Surface className="p-6 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
              Exporter les données et schémas
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Téléchargez les jeux de données nettoyés ou le DDL PostgreSQL complet du projet.
            </p>
          </div>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              triggerFileDownload(
                generateSqlDdl(project.tables, project.relations, 'postgresql'),
                `${project.name.toLowerCase().replace(/\s+/g, '_')}_schema.sql`,
              )
            }
          >
            <Download className="h-3.5 w-3.5" />
            Exporter DDL SQL
          </Button>
        </div>

        <div className="divide-y divide-slate-100 dark:divide-slate-800">
          {project.datasets.map((ds) => (
            <div key={ds.id} className="py-3 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <p className="font-mono text-sm font-semibold text-slate-900 dark:text-slate-100">{ds.name}</p>
                <p className="text-xs text-slate-500 tabular-nums">
                  {ds.rows.length} lignes · format source {ds.sourceFormat.toUpperCase()}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => triggerFileDownload(rowsToCsv(ds.rows), `${ds.name}.csv`, 'text/csv;charset=utf-8')}>
                  CSV
                </Button>
                <Button size="sm" variant="secondary" onClick={() => triggerFileDownload(JSON.stringify(ds.rows, null, 2), `${ds.name}.json`, 'application/json')}>
                  JSON
                </Button>
                <Button size="sm" variant="secondary" onClick={() => triggerFileDownload(rowsToSqlInserts(ds.name, ds.rows), `${ds.name}_inserts.sql`)}>
                  SQL INSERT
                </Button>
              </div>
            </div>
          ))}
        </div>
      </Surface>
    </div>
  );
}
