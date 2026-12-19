import React, { useMemo, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { validateSchema } from '../../lib/schemaGenerators';
import { formatNumber } from '../../lib/utils';
import type { StudioProject } from '../../types/studio';
import { Button, SectionTitle, SeverityText, Surface } from '../ui/primitives';

export function OptimizationView({
  project,
  onApproveIndex,
}: {
  project: StudioProject;
  onApproveIndex: (tableName: string, columnName: string) => void;
}) {
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const schemaIssues = useMemo(
    () => validateSchema(project.tables, project.relations),
    [project.tables, project.relations],
  );

  const recommendations = useMemo(() => {
    const items: Array<{
      id: string;
      severity: 'critical' | 'warning' | 'info';
      title: string;
      category: string;
      target: string;
      justification: string;
      sql: string;
      tableName?: string;
      columnName?: string;
    }> = [];

    for (const issue of schemaIssues) {
      if (issue.id.startsWith('unindexed_fk_') && issue.fixSql) {
        items.push({
          id: issue.id,
          severity: issue.severity,
          title: `Index manquant sur clé étrangère ${issue.tableName}.${issue.columnName}`,
          category: 'Indexation FK',
          target: `${issue.tableName}.${issue.columnName}`,
          justification:
            'Sans index sur la clé étrangère, chaque JOIN ou suppression en cascade force un balayage séquentiel complet de la table enfant.',
          sql: issue.fixSql,
          tableName: issue.tableName,
          columnName: issue.columnName,
        });
      }
    }

    for (const tbl of project.tables) {
      const seenCols = new Map<string, string>();
      for (const idx of tbl.indexes) {
        const key = idx.columns.join(',');
        if (seenCols.has(key)) {
          items.push({
            id: `redundant_${idx.id}`,
            severity: 'warning',
            title: `Index potentiellement redondant : ${idx.name}`,
            category: 'Redondance',
            target: `${tbl.name} (${key})`,
            justification: `Les mêmes colonnes sont déjà couvertes par "${seenCols.get(key)}". Un index dupliqué ralentit les INSERT/UPDATE.`,
            sql: `DROP INDEX IF EXISTS "${idx.name}";`,
          });
        } else {
          seenCols.set(key, idx.name);
        }
      }

      if ((tbl.estimatedRows ?? 0) >= 100000) {
        items.push({
          id: `partition_${tbl.id}`,
          severity: 'info',
          title: `Stratégie de partitionnement / pagination sur ${tbl.name}`,
          category: 'Volumétrie',
          target: `${tbl.name} (~${formatNumber(tbl.estimatedRows ?? 0)} lignes)`,
          justification:
            'Sur une table dépassant 100 000 lignes, privilégiez la pagination par curseur (keyset) plutôt que OFFSET et évaluez un partitionnement RANGE mensuel si une colonne date est présente.',
          sql: `SELECT id, created_at FROM "${tbl.name}" WHERE id > :last_id ORDER BY id ASC LIMIT 50;`,
        });
      }
    }

    items.push({
      id: 'n_plus_one_check',
      severity: 'info',
      title: 'Prévention des requêtes N+1 sur les relations ORM',
      category: 'ORM / Requêtes',
      target: 'orders → users / order_items',
      justification:
        'Évitez de charger les relations dans une boucle applicative. Utilisez `include` (Prisma) ou une jointure explicite / `with` (Drizzle) afin de limiter les allers-retours réseau.',
      sql: 'SELECT o.id, o.total, u.email FROM orders o INNER JOIN users u ON o.user_id = u.id LIMIT 100;',
    });

    return items;
  }, [project.tables, schemaIssues]);

  const handleCopy = async (id: string, sql: string) => {
    await navigator.clipboard.writeText(sql);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1600);
  };

  return (
    <div className="space-y-6">
      <SectionTitle
        title="Optimisation de bases de données"
        description="Analyse des index existants, clés étrangères non indexées, redondances, volumétries et stratégies de pagination. Aucun index n’est créé automatiquement sans approbation."
      />

      {/* Index inventory */}
      <Surface className="p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Inventaire des index déclarés
        </h3>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
              <tr>
                <th className="py-2 pr-4 font-semibold">Table</th>
                <th className="py-2 pr-4 font-semibold">Index</th>
                <th className="py-2 pr-4 font-semibold">Colonnes</th>
                <th className="py-2 pr-4 font-semibold">Type</th>
                <th className="py-2 font-semibold text-right">Lignes est.</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800 font-mono">
              {project.tables.flatMap((t) =>
                t.indexes.map((idx) => (
                  <tr key={idx.id} className="h-9">
                    <td className="py-2 pr-4 font-semibold text-slate-900 dark:text-slate-100">{t.name}</td>
                    <td className="py-2 pr-4 text-slate-700 dark:text-slate-300">{idx.name}</td>
                    <td className="py-2 pr-4 text-slate-600 dark:text-slate-400">{idx.columns.join(', ')}</td>
                    <td className="py-2 pr-4 text-slate-500">{idx.isUnique ? 'UNIQUE ' : ''}{(idx.method ?? 'btree').toUpperCase()}</td>
                    <td className="py-2 text-right tabular-nums text-slate-600 dark:text-slate-400">
                      {formatNumber(t.estimatedRows ?? 0)}
                    </td>
                  </tr>
                )),
              )}
            </tbody>
          </table>
        </div>
      </Surface>

      {/* Recommendations */}
      <div className="space-y-4">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
          Recommandations argumentées ({recommendations.length})
        </h3>
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {recommendations.map((rec) => (
            <Surface key={rec.id} className="p-5 space-y-3">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {rec.category} · <span className="font-mono">{rec.target}</span>
                  </p>
                  <h4 className="mt-1 text-sm font-semibold text-slate-900 dark:text-slate-100">{rec.title}</h4>
                </div>
                <SeverityText severity={rec.severity} />
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">{rec.justification}</p>
              <pre className="rounded bg-slate-950 text-slate-100 p-3 text-xs font-mono overflow-x-auto">
                {rec.sql}
              </pre>
              <div className="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="secondary" onClick={() => handleCopy(rec.id, rec.sql)}>
                  {copiedId === rec.id ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedId === rec.id ? 'Copié' : 'Copier SQL'}
                </Button>
                {rec.tableName && rec.columnName && (
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => onApproveIndex(rec.tableName!, rec.columnName!)}
                  >
                    Ajouter au modèle ERD
                  </Button>
                )}
              </div>
            </Surface>
          ))}
        </div>
      </div>
    </div>
  );
}
