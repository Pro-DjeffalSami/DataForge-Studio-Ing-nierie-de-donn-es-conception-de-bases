import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Background,
  ConnectionLineType,
  ConnectionMode,
  Controls,
  Handle,
  MarkerType,
  Position,
  ReactFlow,
  useNodesState,
  type Connection,
  type Edge,
  type Node,
  type NodeProps,
  type OnNodeDrag,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import {
  ArrowRight,
  BookOpen,
  Check,
  ChevronDown,
  ChevronUp,
  Copy,
  Database,
  Download,
  KeyRound,
  LayoutGrid,
  Link2,
  ListChecks,
  Plus,
  Redo2,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Undo2,
  Upload,
  Wand2,
} from 'lucide-react';
import {
  generateDrizzleSchema,
  generatePrismaSchema,
  generateSchemaMarkdownDoc,
  generateSqlDdl,
} from '../../lib/schemaGenerators';
import { parsePrismaToSchema, parseSqlDdlToSchema } from '../../lib/schemaParsers';
import {
  SCHEMA_TEMPLATES,
  applySchemaAuditFix,
  auditSchemaArchitecture,
  computeSmartErdLayout,
  toSnakeCase,
  type SchemaAuditRuleResult,
} from '../../lib/schemaToolkit';
import { safeId, triggerFileDownload } from '../../lib/utils';
import type {
  ColumnDataType,
  DatabaseEngine,
  RelationCardinality,
  SchemaColumn,
  SchemaIndex,
  SchemaRelation,
  SchemaTable,
  StudioProject,
} from '../../types/studio';
import { Button, Input, SectionTitle, Select, SeverityText, Surface } from '../ui/primitives';

type ErdNodeData = {
  table: SchemaTable;
  isSelected: boolean;
  connectionRole: 'selected' | 'connected' | 'neutral';
  fkTargets: Record<string, string>;
  onSelect: (id: string) => void;
};

type Snapshot = {
  tables: SchemaTable[];
  relations: SchemaRelation[];
};

const DATA_TYPES: ColumnDataType[] = [
  'int',
  'bigint',
  'decimal',
  'float',
  'string',
  'text',
  'boolean',
  'date',
  'datetime',
  'uuid',
  'json',
];

const ON_DELETE_OPTIONS: Array<'RESTRICT' | 'CASCADE' | 'SET NULL'> = [
  'RESTRICT',
  'CASCADE',
  'SET NULL',
];

const CARDINALITY_OPTIONS: RelationCardinality[] = ['1:1', '1:N', 'N:N'];

function getCardinalityColor(cardinality: RelationCardinality, isActive: boolean): string {
  if (isActive) return '#dc2626';
  if (cardinality === '1:1') return '#0d9488';
  if (cardinality === 'N:N') return '#6366f1';
  return '#2563eb';
}

function getGradeBadgeStyle(grade: 'A' | 'B' | 'C' | 'D'): string {
  if (grade === 'A') return 'bg-emerald-50 text-emerald-800 border-emerald-200 dark:bg-emerald-950/60 dark:text-emerald-300 dark:border-emerald-800';
  if (grade === 'B') return 'bg-blue-50 text-blue-800 border-blue-200 dark:bg-blue-950/60 dark:text-blue-300 dark:border-blue-800';
  if (grade === 'C') return 'bg-amber-50 text-amber-800 border-amber-200 dark:bg-amber-950/60 dark:text-amber-300 dark:border-amber-800';
  return 'bg-red-50 text-red-800 border-red-200 dark:bg-red-950/60 dark:text-red-300 dark:border-red-800';
}

const TableNode = React.memo(function TableNode({ data }: NodeProps<Node<ErdNodeData>>) {
  const { table, connectionRole, fkTargets, onSelect } = data;
  const indexedColumns = new Set(table.indexes.flatMap((idx) => idx.columns));

  const ringClass =
    connectionRole === 'selected'
      ? 'border-blue-600 ring-2 ring-blue-600/25 shadow-md'
      : connectionRole === 'connected'
        ? 'border-teal-500 ring-1 ring-teal-500/25 shadow-sm'
        : 'border-slate-300 dark:border-slate-700 hover:border-blue-400';

  return (
    <div
      onClick={() => onSelect(table.id)}
      className={`min-w-[252px] max-w-[330px] rounded-lg border bg-white dark:bg-slate-900 transition-all cursor-grab active:cursor-grabbing ${ringClass}`}
    >
      <Handle
        id="left"
        type="source"
        position={Position.Left}
        className="!bg-blue-600 !border-2 !border-white dark:!border-slate-900 !w-3 !h-3 hover:!scale-125 transition-transform"
      />
      <Handle
        id="right"
        type="source"
        position={Position.Right}
        className="!bg-blue-600 !border-2 !border-white dark:!border-slate-900 !w-3 !h-3 hover:!scale-125 transition-transform"
      />
      <Handle
        id="top"
        type="source"
        position={Position.Top}
        className="!bg-blue-600 !border-2 !border-white dark:!border-slate-900 !w-3 !h-3 hover:!scale-125 transition-transform"
      />
      <Handle
        id="bottom"
        type="source"
        position={Position.Bottom}
        className="!bg-blue-600 !border-2 !border-white dark:!border-slate-900 !w-3 !h-3 hover:!scale-125 transition-transform"
      />

      <div
        className={`px-3 py-2 border-b border-slate-200 dark:border-slate-800 rounded-t-lg select-none ${
          connectionRole === 'selected'
            ? 'bg-blue-50/90 dark:bg-blue-950/50'
            : connectionRole === 'connected'
              ? 'bg-teal-50/70 dark:bg-teal-950/35'
              : 'bg-slate-50 dark:bg-slate-800/80'
        }`}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="font-mono text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
            {table.name}
          </span>
          <span className="text-[10px] font-mono text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
            {connectionRole === 'connected' ? 'Liée · ' : ''}
            {table.columns.length} cols
            {table.indexes.length > 0 ? ` · ${table.indexes.length} idx` : ''}
          </span>
        </div>
        {table.description && (
          <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
            {table.description}
          </p>
        )}
      </div>

      <div className="divide-y divide-slate-100 dark:divide-slate-800/70 select-none">
        {table.columns.map((col) => {
          const isIndexed = indexedColumns.has(col.name);
          const fkTarget = fkTargets[col.name];
          return (
            <div key={col.id} className="px-3 py-1.5 flex items-center justify-between gap-2 text-[11px] font-mono">
              <span className="inline-flex items-center gap-1.5 text-slate-800 dark:text-slate-200 min-w-0">
                {col.isPrimaryKey ? (
                  <KeyRound className="h-3 w-3 text-amber-600 shrink-0" aria-label="Clé primaire" />
                ) : col.isForeignKey || fkTarget ? (
                  <span className="text-[9px] font-bold text-blue-700 dark:text-blue-400 shrink-0">FK</span>
                ) : null}
                <span className="truncate">{col.name}</span>
                {col.isUnique && !col.isPrimaryKey && (
                  <span className="text-[9px] font-semibold text-slate-400 dark:text-slate-500 shrink-0">UQ</span>
                )}
                {isIndexed && !col.isPrimaryKey && (
                  <span className="text-[9px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">IDX</span>
                )}
              </span>
              <span className="inline-flex items-center gap-1.5 shrink-0 text-[10px]">
                {fkTarget && (
                  <span className="text-teal-700 dark:text-teal-400 font-medium">
                    → {fkTarget}
                  </span>
                )}
                <span className="text-slate-400 dark:text-slate-500">
                  {col.type}
                  {col.isNullable ? '?' : ''}
                </span>
              </span>
            </div>
          );
        })}
      </div>

      {typeof table.estimatedRows === 'number' && table.estimatedRows > 0 && (
        <div className="px-3 py-1 border-t border-slate-100 dark:border-slate-800/70 text-[10px] font-mono text-slate-400 dark:text-slate-500 select-none tabular-nums">
          ~{table.estimatedRows.toLocaleString('fr-FR')} lignes est.
        </div>
      )}
    </div>
  );
});

const nodeTypes = { tableNode: TableNode };

function explainOnDelete(policy?: 'CASCADE' | 'SET NULL' | 'RESTRICT'): string {
  if (policy === 'CASCADE') return 'supprimer le parent supprime automatiquement les lignes liées';
  if (policy === 'SET NULL') return 'supprimer le parent met la clé étrangère à NULL';
  return 'empêche la suppression du parent tant que des lignes dépendantes existent';
}

export function SchemaDesignerView({
  project,
  onUpdateSchema,
  onSaveSchemaToDb,
  onDeploySchemaToDb,
}: {
  project: StudioProject;
  onUpdateSchema: (tables: SchemaTable[], relations: SchemaRelation[]) => void;
  onSaveSchemaToDb?: () => void;
  onDeploySchemaToDb?: () => void;
}) {
  const [selectedTableId, setSelectedTableId] = useState<string>(project.tables[0]?.id ?? '');
  const [selectedRelationId, setSelectedRelationId] = useState<string | null>(null);
  const [inspectorTab, setInspectorTab] = useState<'columns' | 'relations' | 'indexes'>('columns');
  const [expandedColId, setExpandedColId] = useState<string | null>(null);
  const [codeTab, setCodeTab] = useState<'prisma' | 'drizzle' | 'sql' | 'docs' | 'guide'>('guide');
  const [sqlDialect, setSqlDialect] = useState<DatabaseEngine>('postgresql');
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  // Bidirectional code editor state (Prisma / SQL DDL <-> Visual ERD)
  const [draftCode, setDraftCode] = useState('');
  const [autoSyncCode, setAutoSyncCode] = useState(true);
  const [codeSyncStatus, setCodeSyncStatus] = useState<{ kind: 'idle' | 'ok' | 'error'; message: string }>({
    kind: 'idle',
    message: '',
  });
  const isEditingCodeRef = useRef(false);
  const codeSyncTimerRef = useRef<number | null>(null);

  // Undo / Redo stacks
  const [historyPast, setHistoryPast] = useState<Snapshot[]>([]);
  const [historyFuture, setHistoryFuture] = useState<Snapshot[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Add Table state
  const [newTableName, setNewTableName] = useState('');

  // Add Column state
  const [newColName, setNewColName] = useState('');
  const [newColType, setNewColType] = useState<ColumnDataType>('string');
  const [newColPk, setNewColPk] = useState(false);
  const [newColNullable, setNewColNullable] = useState(false);
  const [newColUnique, setNewColUnique] = useState(false);
  const [newColDefault, setNewColDefault] = useState('');

  // Add Relation state
  const [relSource, setRelSource] = useState(project.tables[0]?.id ?? '');
  const [relSourceCol, setRelSourceCol] = useState('');
  const [relTarget, setRelTarget] = useState(project.tables[1]?.id ?? project.tables[0]?.id ?? '');
  const [relTargetCol, setRelTargetCol] = useState('');
  const [relCard, setRelCard] = useState<RelationCardinality>('1:N');
  const [relOnDelete, setRelOnDelete] = useState<'RESTRICT' | 'CASCADE' | 'SET NULL'>('RESTRICT');

  // Add Index state
  const [newIdxName, setNewIdxName] = useState('');
  const [newIdxCols, setNewIdxCols] = useState<string[]>([]);
  const [newIdxMethod, setNewIdxMethod] = useState<'btree' | 'hash' | 'gin'>('btree');
  const [newIdxUnique, setNewIdxUnique] = useState(false);

  const selectedTable = project.tables.find((t) => t.id === selectedTableId) ?? project.tables[0];
  const selectedRelation = selectedRelationId
    ? project.relations.find((r) => r.id === selectedRelationId) ?? null
    : null;

  useEffect(() => {
    if (project.tables.length === 0) {
      setSelectedTableId('');
      return;
    }
    if (!project.tables.some((t) => t.id === selectedTableId)) {
      setSelectedTableId(project.tables[0].id);
    }
    if (!project.tables.some((t) => t.id === relSource)) {
      setRelSource(project.tables[0].id);
    }
    if (!project.tables.some((t) => t.id === relTarget)) {
      setRelTarget(project.tables[1]?.id ?? project.tables[0].id);
    }
  }, [project.tables, selectedTableId, relSource, relTarget]);

  useEffect(() => {
    setNewIdxCols([]);
    setNewIdxName('');
  }, [selectedTable?.id]);

  const showTransientNotice = useCallback((message: string) => {
    setNotice(message);
    window.setTimeout(() => {
      setNotice((prev) => (prev === message ? null : prev));
    }, 3200);
  }, []);

  const commitSchema = useCallback(
    (nextTables: SchemaTable[], nextRelations: SchemaRelation[], recordHistory = true) => {
      if (recordHistory) {
        setHistoryPast((prev) => [
          ...prev.slice(-24),
          { tables: project.tables, relations: project.relations },
        ]);
        setHistoryFuture([]);
      }
      onUpdateSchema(nextTables, nextRelations);
    },
    [onUpdateSchema, project.tables, project.relations],
  );

  const handleSelectTable = useCallback((id: string) => {
    setSelectedTableId(id);
    setSelectedRelationId(null);
  }, []);

  const connectedTableIds = useMemo(() => {
    const activeId = selectedTable?.id;
    const ids = new Set<string>();
    if (!activeId) return ids;
    for (const r of project.relations) {
      if (r.sourceTableId === activeId) ids.add(r.targetTableId);
      if (r.targetTableId === activeId) ids.add(r.sourceTableId);
    }
    return ids;
  }, [selectedTable?.id, project.relations]);

  const fkTargetsByTable = useMemo(() => {
    const tableNameById = new Map(project.tables.map((t) => [t.id, t.name]));
    const map = new Map<string, Record<string, string>>();
    for (const r of project.relations) {
      const targetName = tableNameById.get(r.targetTableId);
      if (!targetName) continue;
      const existing = map.get(r.sourceTableId) ?? {};
      existing[r.sourceColumn] = `${targetName}.${r.targetColumn}`;
      map.set(r.sourceTableId, existing);
    }
    return map;
  }, [project.tables, project.relations]);

  const buildNodes = useCallback(
    (tables: SchemaTable[], activeId: string): Node<ErdNodeData>[] =>
      tables.map((t) => {
        const isSel = t.id === activeId;
        const role: ErdNodeData['connectionRole'] = isSel
          ? 'selected'
          : connectedTableIds.has(t.id)
            ? 'connected'
            : 'neutral';
        return {
          id: t.id,
          type: 'tableNode',
          position: { x: t.position.x, y: t.position.y },
          data: {
            table: t,
            isSelected: isSel,
            connectionRole: role,
            fkTargets: fkTargetsByTable.get(t.id) ?? {},
            onSelect: handleSelectTable,
          },
        };
      }),
    [handleSelectTable, connectedTableIds, fkTargetsByTable],
  );

  const [nodes, setNodes, onNodesChange] = useNodesState<Node<ErdNodeData>>(
    buildNodes(project.tables, selectedTable?.id ?? ''),
  );

  useEffect(() => {
    setNodes((prevNodes) => {
      const prevMap = new Map(prevNodes.map((n) => [n.id, n]));
      const activeId = selectedTable?.id ?? '';
      return project.tables.map((t) => {
        const existing = prevMap.get(t.id);
        const isSel = t.id === activeId;
        const role: ErdNodeData['connectionRole'] = isSel
          ? 'selected'
          : connectedTableIds.has(t.id)
            ? 'connected'
            : 'neutral';
        return {
          id: t.id,
          type: 'tableNode',
          position: existing ? existing.position : { x: t.position.x, y: t.position.y },
          data: {
            table: t,
            isSelected: isSel,
            connectionRole: role,
            fkTargets: fkTargetsByTable.get(t.id) ?? {},
            onSelect: handleSelectTable,
          },
        };
      });
    });
  }, [project.tables, selectedTable?.id, connectedTableIds, fkTargetsByTable, handleSelectTable, setNodes]);

  const edges = useMemo<Edge[]>(
    () =>
      project.relations.map((r) => {
        const isActive = r.id === selectedRelationId;
        const touchesSelected =
          Boolean(selectedTable?.id) &&
          (r.sourceTableId === selectedTable?.id || r.targetTableId === selectedTable?.id);
        const strokeColor = getCardinalityColor(r.cardinality, isActive);
        return {
          id: r.id,
          source: r.sourceTableId,
          target: r.targetTableId,
          sourceHandle: 'right',
          targetHandle: 'left',
          label: `${r.cardinality} · ${r.sourceColumn}`,
          type: 'smoothstep',
          selected: isActive,
          animated: isActive,
          labelShowBg: true,
          labelBgPadding: [5, 2],
          labelBgBorderRadius: 4,
          labelBgStyle: {
            fill: isActive ? '#fef2f2' : '#ffffff',
            fillOpacity: touchesSelected || isActive ? 0.96 : 0.86,
          },
          markerEnd: {
            type: MarkerType.ArrowClosed,
            width: 16,
            height: 16,
            color: strokeColor,
          },
          style: {
            stroke: strokeColor,
            strokeWidth: isActive ? 2.6 : touchesSelected ? 2.2 : 1.4,
            opacity: isActive || touchesSelected ? 1 : 0.45,
          },
          labelStyle: {
            fontSize: 10,
            fill: isActive ? '#991b1b' : '#1e293b',
            fontFamily: 'JetBrains Mono, monospace',
            fontWeight: isActive || touchesSelected ? 600 : 500,
          },
        };
      }),
    [project.relations, selectedRelationId, selectedTable?.id],
  );

  const handleNodeDragStop: OnNodeDrag<Node<ErdNodeData>> = useCallback(
    (_event, draggedNode) => {
      const nextPos = {
        x: Math.round(draggedNode.position.x),
        y: Math.round(draggedNode.position.y),
      };
      const prev = project.tables.find((t) => t.id === draggedNode.id);
      if (prev && prev.position.x === nextPos.x && prev.position.y === nextPos.y) return;
      const nextTables = project.tables.map((t) =>
        t.id === draggedNode.id ? { ...t, position: nextPos } : t,
      );
      commitSchema(nextTables, project.relations, false);
    },
    [project.tables, project.relations, commitSchema],
  );

  const handleUndo = useCallback(() => {
    if (historyPast.length === 0) return;
    const previous = historyPast[historyPast.length - 1];
    setHistoryPast((prev) => prev.slice(0, -1));
    setHistoryFuture((prev) => [{ tables: project.tables, relations: project.relations }, ...prev.slice(0, 24)]);
    setNodes(buildNodes(previous.tables, previous.tables[0]?.id ?? ''));
    onUpdateSchema(previous.tables, previous.relations);
    showTransientNotice('Dernière modification annulée.');
  }, [historyPast, project.tables, project.relations, setNodes, buildNodes, onUpdateSchema, showTransientNotice]);

  const handleRedo = useCallback(() => {
    if (historyFuture.length === 0) return;
    const next = historyFuture[0];
    setHistoryFuture((prev) => prev.slice(1));
    setHistoryPast((prev) => [...prev.slice(-24), { tables: project.tables, relations: project.relations }]);
    setNodes(buildNodes(next.tables, next.tables[0]?.id ?? ''));
    onUpdateSchema(next.tables, next.relations);
    showTransientNotice('Modification rétablie.');
  }, [historyFuture, project.tables, project.relations, setNodes, buildNodes, onUpdateSchema, showTransientNotice]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const tag = target?.tagName?.toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || target?.isContentEditable) return;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) handleRedo();
        else handleUndo();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        handleRedo();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleUndo, handleRedo]);

  const handleLoadTemplate = (templateId: string) => {
    if (!templateId) return;
    if (templateId === '__empty__') {
      commitSchema([], []);
      setNodes([]);
      setSelectedTableId('');
      setSelectedRelationId(null);
      showTransientNotice('Schéma vierge prêt. Ajoutez votre première table.');
      return;
    }
    const tpl = SCHEMA_TEMPLATES.find((t) => t.id === templateId);
    if (!tpl) return;
    const clonedTables: SchemaTable[] = JSON.parse(JSON.stringify(tpl.tables));
    const clonedRelations: SchemaRelation[] = JSON.parse(JSON.stringify(tpl.relations));
    commitSchema(clonedTables, clonedRelations);
    setNodes(buildNodes(clonedTables, clonedTables[0]?.id ?? ''));
    setSelectedTableId(clonedTables[0]?.id ?? '');
    setSelectedRelationId(null);
    showTransientNotice(`Modèle « ${tpl.name} » chargé.`);
  };

  const handleSmartLayout = () => {
    const laidOut = computeSmartErdLayout(project.tables, project.relations);
    commitSchema(laidOut, project.relations);
    setNodes(buildNodes(laidOut, selectedTable?.id ?? ''));
    showTransientNotice('Tables réorganisées selon la hiérarchie des dépendances.');
  };

  const handleExportJson = () => {
    const payload = JSON.stringify(
      {
        name: project.name,
        exportedAt: new Date().toISOString(),
        tables: project.tables,
        relations: project.relations,
      },
      null,
      2,
    );
    triggerFileDownload(payload, `${toSnakeCase(project.name) || 'schema'}_erd.json`, 'application/json');
    showTransientNotice('Architecture exportée en JSON.');
  };

  const handleImportJson = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result));
        if (!Array.isArray(parsed.tables) || !Array.isArray(parsed.relations)) {
          showTransientNotice('Fichier JSON invalide : champs tables et relations requis.');
          return;
        }
        commitSchema(parsed.tables, parsed.relations);
        setNodes(buildNodes(parsed.tables, parsed.tables[0]?.id ?? ''));
        setSelectedTableId(parsed.tables[0]?.id ?? '');
        setSelectedRelationId(null);
        showTransientNotice(`Schéma importé (${parsed.tables.length} tables).`);
      } catch {
        showTransientNotice('Impossible de lire ce fichier JSON.');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const createRelationBetween = useCallback(
    (
      sourceId: string,
      targetId: string,
      explicitSourceCol?: string,
      explicitTargetCol?: string,
      cardinality: RelationCardinality = '1:N',
      onDelete: 'RESTRICT' | 'CASCADE' | 'SET NULL' = 'RESTRICT',
    ) => {
      if (!sourceId || !targetId || sourceId === targetId) return;
      const srcTbl = project.tables.find((t) => t.id === sourceId);
      const tgtTbl = project.tables.find((t) => t.id === targetId);
      if (!srcTbl || !tgtTbl) return;

      const targetPkCol =
        tgtTbl.columns.find((c) => c.name === explicitTargetCol) ??
        tgtTbl.columns.find((c) => c.isPrimaryKey) ??
        tgtTbl.columns[0];
      const targetPk = targetPkCol?.name ?? 'id';
      const targetType: ColumnDataType = targetPkCol?.type ?? 'int';
      const fkCol =
        toSnakeCase(explicitSourceCol ?? '') || `${tgtTbl.name.replace(/s$/, '')}_id`;

      if (
        project.relations.some(
          (r) => r.sourceTableId === sourceId && r.targetTableId === targetId && r.sourceColumn === fkCol,
        )
      ) {
        showTransientNotice('Cette relation existe déjà.');
        return;
      }

      const newRel: SchemaRelation = {
        id: safeId('rel'),
        name: `fk_${srcTbl.name}_${fkCol}`,
        sourceTableId: sourceId,
        sourceColumn: fkCol,
        targetTableId: targetId,
        targetColumn: targetPk,
        cardinality,
        onDelete,
      };

      const nextTables = project.tables.map((t) => {
        if (t.id !== sourceId) return t;
        const existingCol = t.columns.find((c) => c.name === fkCol);
        const updatedCols = existingCol
          ? t.columns.map((c) =>
              c.name === fkCol
                ? { ...c, isForeignKey: true, referencesTable: tgtTbl.name, referencesColumn: targetPk }
                : c,
            )
          : [
              ...t.columns,
              {
                id: safeId('col'),
                name: fkCol,
                type: targetType,
                isPrimaryKey: false,
                isNullable: onDelete === 'SET NULL',
                isUnique: cardinality === '1:1',
                isForeignKey: true,
                referencesTable: tgtTbl.name,
                referencesColumn: targetPk,
              },
            ];
        return { ...t, columns: updatedCols };
      });

      commitSchema(nextTables, [...project.relations, newRel]);
      setSelectedRelationId(newRel.id);
      setInspectorTab('relations');
      showTransientNotice(`Relation ${srcTbl.name}.${fkCol} → ${tgtTbl.name}.${targetPk} créée.`);
    },
    [project.tables, project.relations, commitSchema, showTransientNotice],
  );

  const handleConnect = useCallback(
    (connection: Connection) => {
      if (connection.source && connection.target) {
        createRelationBetween(connection.source, connection.target);
      }
    },
    [createRelationBetween],
  );

  const handleUpdateRelation = (
    relId: string,
    patch: Partial<Pick<SchemaRelation, 'cardinality' | 'onDelete'>>,
  ) => {
    const nextRels = project.relations.map((r) => (r.id === relId ? { ...r, ...patch } : r));
    commitSchema(project.tables, nextRels);
  };

  const handleDeleteRelation = (relId: string) => {
    commitSchema(
      project.tables,
      project.relations.filter((r) => r.id !== relId),
    );
    setSelectedRelationId(null);
    showTransientNotice('Relation supprimée.');
  };

  const handleAddTable = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = toSnakeCase(newTableName);
    if (!cleaned) return;
    if (project.tables.some((t) => t.name === cleaned)) {
      showTransientNotice(`Une table « ${cleaned} » existe déjà.`);
      return;
    }
    const tbl: SchemaTable = {
      id: safeId('tbl'),
      name: cleaned,
      description: '',
      position: {
        x: 60 + (project.tables.length % 3) * 320,
        y: 60 + Math.floor(project.tables.length / 3) * 290,
      },
      columns: [
        {
          id: safeId('col'),
          name: 'id',
          type: 'int',
          isPrimaryKey: true,
          isNullable: false,
          isUnique: true,
          isAutoIncrement: true,
          description: 'Identifiant unique',
        },
        {
          id: safeId('col'),
          name: 'created_at',
          type: 'datetime',
          isPrimaryKey: false,
          isNullable: false,
          isUnique: false,
          defaultValue: 'NOW()',
          description: 'Date de création',
        },
      ],
      indexes: [],
    };
    commitSchema([...project.tables, tbl], project.relations);
    setSelectedTableId(tbl.id);
    setInspectorTab('columns');
    setNewTableName('');
  };

  const handleUpdateTableMeta = (
    tableId: string,
    patch: Partial<Pick<SchemaTable, 'name' | 'description' | 'estimatedRows'>>,
  ) => {
    const nextTables = project.tables.map((t) => (t.id === tableId ? { ...t, ...patch } : t));
    commitSchema(nextTables, project.relations);
  };

  const handleDeleteTable = (id: string) => {
    const nextTables = project.tables.filter((t) => t.id !== id);
    const nextRels = project.relations.filter((r) => r.sourceTableId !== id && r.targetTableId !== id);
    commitSchema(nextTables, nextRels);
    setSelectedTableId(nextTables[0]?.id ?? '');
    setSelectedRelationId(null);
  };

  const handleAddColumn = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTable) return;
    const cleaned = toSnakeCase(newColName);
    if (!cleaned) return;
    if (selectedTable.columns.some((c) => c.name === cleaned)) {
      showTransientNotice(`La colonne « ${cleaned} » existe déjà dans ${selectedTable.name}.`);
      return;
    }
    const col: SchemaColumn = {
      id: safeId('col'),
      name: cleaned,
      type: newColType,
      isPrimaryKey: newColPk,
      isNullable: newColPk ? false : newColNullable,
      isUnique: newColPk ? true : newColUnique,
      isAutoIncrement: newColPk && (newColType === 'int' || newColType === 'bigint'),
      defaultValue: newColDefault.trim() || undefined,
    };
    const nextTables = project.tables.map((t) =>
      t.id === selectedTable.id ? { ...t, columns: [...t.columns, col] } : t,
    );
    commitSchema(nextTables, project.relations);
    setNewColName('');
    setNewColPk(false);
    setNewColNullable(false);
    setNewColUnique(false);
    setNewColDefault('');
  };

  const handleUpdateColumn = (
    tableId: string,
    colId: string,
    patch: Partial<SchemaColumn>,
  ) => {
    const targetTable = project.tables.find((t) => t.id === tableId);
    const prevCol = targetTable?.columns.find((c) => c.id === colId);
    const nextTables = project.tables.map((t) =>
      t.id === tableId
        ? {
            ...t,
            columns: t.columns.map((c) => (c.id === colId ? { ...c, ...patch } : c)),
          }
        : t,
    );

    // Keep relation column references synchronized if a column was renamed
    let nextRelations = project.relations;
    if (prevCol && patch.name && patch.name !== prevCol.name) {
      nextRelations = project.relations.map((r) => {
        if (r.sourceTableId === tableId && r.sourceColumn === prevCol.name) {
          return { ...r, sourceColumn: patch.name! };
        }
        if (r.targetTableId === tableId && r.targetColumn === prevCol.name) {
          return { ...r, targetColumn: patch.name! };
        }
        return r;
      });
    }

    commitSchema(nextTables, nextRelations);
  };

  const handleRemoveColumn = (tableId: string, colId: string) => {
    const tbl = project.tables.find((t) => t.id === tableId);
    const col = tbl?.columns.find((c) => c.id === colId);
    const nextTables = project.tables.map((t) =>
      t.id === tableId
        ? {
            ...t,
            columns: t.columns.filter((c) => c.id !== colId),
            indexes: col
              ? t.indexes
                  .map((idx) => ({
                    ...idx,
                    columns: idx.columns.filter((cname) => cname !== col.name),
                  }))
                  .filter((idx) => idx.columns.length > 0)
              : t.indexes,
          }
        : t,
    );
    const nextRels = col
      ? project.relations.filter(
          (r) =>
            !(
              (r.sourceTableId === tableId && r.sourceColumn === col.name) ||
              (r.targetTableId === tableId && r.targetColumn === col.name)
            ),
        )
      : project.relations;
    commitSchema(nextTables, nextRels);
  };

  const handleAddIndex = (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedTable || newIdxCols.length === 0) return;
    const autoName = `${newIdxUnique ? 'uq' : 'idx'}_${selectedTable.name}_${newIdxCols.join('_')}`;
    const finalName = toSnakeCase(newIdxName) || autoName;
    if (selectedTable.indexes.some((i) => i.name === finalName)) {
      showTransientNotice(`Un index « ${finalName} » existe déjà.`);
      return;
    }
    const idx: SchemaIndex = {
      id: safeId('idx'),
      name: finalName,
      columns: [...newIdxCols],
      isUnique: newIdxUnique,
      method: newIdxMethod,
    };
    const nextTables = project.tables.map((t) =>
      t.id === selectedTable.id ? { ...t, indexes: [...t.indexes, idx] } : t,
    );
    commitSchema(nextTables, project.relations);
    setNewIdxName('');
    setNewIdxCols([]);
    setNewIdxUnique(false);
    showTransientNotice(`Index « ${finalName} » ajouté.`);
  };

  const handleRemoveIndex = (tableId: string, idxId: string) => {
    const nextTables = project.tables.map((t) =>
      t.id === tableId ? { ...t, indexes: t.indexes.filter((i) => i.id !== idxId) } : t,
    );
    commitSchema(nextTables, project.relations);
  };

  const handleAddRelation = (e: React.FormEvent) => {
    e.preventDefault();
    createRelationBetween(relSource, relTarget, relSourceCol, relTargetCol, relCard, relOnDelete);
    setRelSourceCol('');
    setRelTargetCol('');
  };

  const healthReport = useMemo(
    () => auditSchemaArchitecture(project.tables, project.relations),
    [project.tables, project.relations],
  );

  const fixableIssues = useMemo(
    () => healthReport.issues.filter((i) => Boolean(i.fixKind)),
    [healthReport.issues],
  );

  const handleApplyFix = (issue: SchemaAuditRuleResult) => {
    const result = applySchemaAuditFix(project.tables, project.relations, issue);
    commitSchema(result.tables, result.relations);
    showTransientNotice(`Correction appliquée : ${issue.fixLabel}.`);
  };

  const handleApplyAllFixes = () => {
    if (fixableIssues.length === 0) return;
    let nextTables = project.tables;
    let nextRelations = project.relations;
    for (const issue of fixableIssues) {
      const updated = applySchemaAuditFix(nextTables, nextRelations, issue);
      nextTables = updated.tables;
      nextRelations = updated.relations;
    }
    commitSchema(nextTables, nextRelations);
    showTransientNotice(`${fixableIssues.length} améliorations automatiques appliquées.`);
  };

  const generatedCode = useMemo(() => {
    if (codeTab === 'prisma') return generatePrismaSchema(project.tables, project.relations, 'postgresql');
    if (codeTab === 'drizzle') return generateDrizzleSchema(project.tables, project.relations);
    if (codeTab === 'sql') return generateSqlDdl(project.tables, project.relations, sqlDialect);
    return generateSchemaMarkdownDoc(project.tables, project.relations);
  }, [codeTab, project.tables, project.relations, sqlDialect]);

  const isEditableCodeTab = codeTab === 'prisma' || codeTab === 'sql';

  // Keep draftCode synchronized when visual schema or active tab changes (without clobbering active typing)
  useEffect(() => {
    if (isEditingCodeRef.current) {
      isEditingCodeRef.current = false;
      return;
    }
    setDraftCode(generatedCode);
    setCodeSyncStatus({ kind: 'idle', message: '' });
  }, [generatedCode, codeTab, sqlDialect]);

  useEffect(() => {
    return () => {
      if (codeSyncTimerRef.current !== null) window.clearTimeout(codeSyncTimerRef.current);
    };
  }, []);

  const applyCodeToDiagram = useCallback(
    (source: string, mode: 'prisma' | 'sql') => {
      const parsed =
        mode === 'prisma'
          ? parsePrismaToSchema(source, project.tables)
          : parseSqlDdlToSchema(source, project.tables);

      if (!parsed.ok) {
        setCodeSyncStatus({
          kind: 'error',
          message: parsed.error ?? 'Syntaxe incomplète — diagramme conservé.',
        });
        return;
      }

      isEditingCodeRef.current = true;
      commitSchema(parsed.tables, parsed.relations);
      setNodes(buildNodes(parsed.tables, parsed.tables[0]?.id ?? ''));
      const warnSuffix = parsed.warnings.length > 0 ? ` (${parsed.warnings[0]})` : '';
      setCodeSyncStatus({
        kind: 'ok',
        message: `Diagramme synchronisé : ${parsed.tables.length} table(s), ${parsed.relations.length} relation(s)${warnSuffix}.`,
      });
    },
    [project.tables, commitSchema, setNodes, buildNodes],
  );

  const handleCodeChange = (nextValue: string) => {
    setDraftCode(nextValue);
    if (!isEditableCodeTab || !autoSyncCode) return;
    if (codeSyncTimerRef.current !== null) window.clearTimeout(codeSyncTimerRef.current);
    const mode = codeTab;
    codeSyncTimerRef.current = window.setTimeout(() => {
      applyCodeToDiagram(nextValue, mode);
    }, 600);
  };

  const handleCopy = async () => {
    await navigator.clipboard.writeText(isEditableCodeTab ? draftCode : generatedCode);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1800);
  };

  const handleDownloadCode = () => {
    const filename =
      codeTab === 'prisma'
        ? 'schema.prisma'
        : codeTab === 'drizzle'
          ? 'schema.ts'
          : codeTab === 'sql'
            ? `schema_${sqlDialect}.sql`
            : 'DATA_MODEL.md';
    triggerFileDownload(isEditableCodeTab ? draftCode : generatedCode, filename);
  };

  const relSourceTable = project.tables.find((t) => t.id === relSource);
  const relTargetTable = project.tables.find((t) => t.id === relTarget);

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3">
        <SectionTitle
          title="Concepteur de schéma ERD"
          description="Modélisez manuellement vos tables, colonnes, index et relations avec audit d’architecture en temps réel, modèles 3NF et déploiement PostgreSQL."
        />

        {/* Dedicated full-width action toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center rounded-md border border-slate-200 dark:border-slate-700 overflow-hidden bg-white dark:bg-slate-900">
              <button
                type="button"
                onClick={handleUndo}
                disabled={historyPast.length === 0}
                title="Annuler (Undo)"
                aria-label="Annuler la dernière modification"
                className="p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer disabled:cursor-not-allowed border-r border-slate-200 dark:border-slate-700"
              >
                <Undo2 className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={handleRedo}
                disabled={historyFuture.length === 0}
                title="Rétablir (Redo)"
                aria-label="Rétablir la modification annulée"
                className="p-2 text-slate-600 hover:bg-slate-100 disabled:opacity-35 dark:text-slate-300 dark:hover:bg-slate-800 cursor-pointer disabled:cursor-not-allowed"
              >
                <Redo2 className="h-4 w-4" />
              </button>
            </div>

            <Select
              aria-label="Charger un modèle de schéma"
              value=""
              onChange={(e) => handleLoadTemplate(e.target.value)}
              className="w-52 py-1.5 text-xs"
            >
              <option value="">Modèles de départ...</option>
              {SCHEMA_TEMPLATES.map((tpl) => (
                <option key={tpl.id} value={tpl.id}>
                  {tpl.name}
                </option>
              ))}
              <option value="__empty__">Schéma vierge</option>
            </Select>

            <Button variant="secondary" size="sm" onClick={handleSmartLayout}>
              <LayoutGrid className="h-3.5 w-3.5" />
              Réorganiser
            </Button>

            <Button variant="secondary" size="sm" onClick={handleExportJson} title="Exporter l’architecture JSON">
              <Download className="h-3.5 w-3.5" />
              JSON
            </Button>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              title="Importer une architecture JSON"
            >
              <Upload className="h-3.5 w-3.5" />
              Importer
            </Button>
            <input
              ref={fileInputRef}
              type="file"
              accept="application/json,.json"
              onChange={handleImportJson}
              className="hidden"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {onSaveSchemaToDb && (
              <Button variant="secondary" size="sm" onClick={onSaveSchemaToDb}>
                Sauvegarder
              </Button>
            )}
            {onDeploySchemaToDb && (
              <Button variant="primary" size="sm" onClick={onDeploySchemaToDb}>
                <Database className="h-3.5 w-3.5" />
                Déployer PostgreSQL
              </Button>
            )}
          </div>
        </div>
      </div>

      {/* Compact guidance & live health strip */}
      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-4 py-2.5 flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3 text-slate-600 dark:text-slate-400">
          <span
            className={`inline-flex items-center gap-1.5 rounded border px-2 py-0.5 font-mono font-semibold tabular-nums ${getGradeBadgeStyle(healthReport.grade)}`}
          >
            <ShieldCheck className="h-3.5 w-3.5" />
            Score {healthReport.score}/100 · {healthReport.grade}
          </span>
          <span className="font-mono tabular-nums text-slate-500 dark:text-slate-400">
            {healthReport.metrics.tablesCount} tables · {healthReport.metrics.relationsCount} relations · {healthReport.metrics.indexesCount} index
          </span>
          <span className="hidden lg:inline text-slate-500 dark:text-slate-400">
            PK {healthReport.metrics.pkCoveragePercent}% · FK indexées {healthReport.metrics.fkIndexedPercent}%
          </span>
          {notice && (
            <span className="text-emerald-700 dark:text-emerald-400 font-medium">
              {notice}
            </span>
          )}
        </div>

        <div className="flex items-center gap-3">
          <span className="hidden sm:inline-flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-teal-600" />1:1</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-blue-600" />1:N</span>
            <span className="inline-flex items-center gap-1"><span className="h-2 w-2 rounded-full bg-indigo-500" />N:N</span>
          </span>
          {selectedRelation && (
            <Button size="sm" variant="danger" onClick={() => handleDeleteRelation(selectedRelation.id)}>
              <Trash2 className="h-3.5 w-3.5" />
              Supprimer {selectedRelation.sourceColumn}
            </Button>
          )}
        </div>
      </div>

      {/* Main ERD Canvas + Full DBA Side Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <Surface className="xl:col-span-7 h-[560px] overflow-hidden relative" data-testid="erd-canvas">
          {project.tables.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center p-8 text-center space-y-4">
              <Database className="h-10 w-10 text-slate-300 dark:text-slate-700" />
              <div className="space-y-1 max-w-sm">
                <p className="font-display font-semibold text-slate-900 dark:text-white">
                  Votre canevas est vide
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Créez une table à droite ou chargez un modèle 3NF prêt à l’emploi (E-commerce, SaaS Multi-tenant ou Réservation).
                </p>
              </div>
              <div className="flex flex-wrap justify-center gap-2">
                {SCHEMA_TEMPLATES.map((tpl) => (
                  <Button key={tpl.id} size="sm" variant="secondary" onClick={() => handleLoadTemplate(tpl.id)}>
                    {tpl.name}
                  </Button>
                ))}
              </div>
            </div>
          ) : (
            <ReactFlow
              nodes={nodes}
              edges={edges}
              nodeTypes={nodeTypes}
              onNodesChange={onNodesChange}
              onNodeDragStop={handleNodeDragStop}
              onConnect={handleConnect}
              onEdgeClick={(_event, edge) => {
                setSelectedRelationId(edge.id);
                setInspectorTab('relations');
              }}
              onPaneClick={() => setSelectedRelationId(null)}
              connectionMode={ConnectionMode.Loose}
              connectionLineType={ConnectionLineType.SmoothStep}
              connectionLineStyle={{ stroke: '#2563eb', strokeWidth: 2 }}
              fitView
              fitViewOptions={{ padding: 0.2 }}
              minZoom={0.35}
              maxZoom={1.7}
              nodesDraggable
              nodesConnectable
              elementsSelectable
            >
              <Background color="#cbd5e1" gap={18} />
              <Controls />
            </ReactFlow>
          )}
        </Surface>

        {/* Side Inspector: Tables, Columns, Relations, Indexes */}
        <Surface className="xl:col-span-5 p-4 flex flex-col gap-3 max-h-[560px] overflow-y-auto">
          <form onSubmit={handleAddTable} className="flex items-center gap-2">
            <Input
              value={newTableName}
              onChange={(e) => setNewTableName(e.target.value)}
              placeholder="Nouvelle table (ex: invoices)"
              aria-label="Nom de la nouvelle table"
              className="py-1.5 text-xs font-mono"
            />
            <Button type="submit" size="sm" variant="primary" className="shrink-0">
              <Plus className="h-3.5 w-3.5" />
              Table
            </Button>
          </form>

          {/* Segmented inspector tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
            {(
              [
                { id: 'columns', label: `Colonnes${selectedTable ? ` (${selectedTable.columns.length})` : ''}`, icon: ListChecks },
                { id: 'relations', label: `Relations (${project.relations.length})`, icon: Link2 },
                { id: 'indexes', label: `Index${selectedTable ? ` (${selectedTable.indexes.length})` : ''}`, icon: KeyRound },
              ] as const
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setInspectorTab(tab.id)}
                className={`px-2 py-1.5 text-[11px] font-medium rounded-md transition-colors cursor-pointer flex items-center justify-center gap-1 whitespace-nowrap ${
                  inspectorTab === tab.id
                    ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                    : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                }`}
              >
                <tab.icon className="h-3 w-3 shrink-0" />
                {tab.label}
              </button>
            ))}
          </div>

          {/* TAB: COLUMNS & TABLE META */}
          {inspectorTab === 'columns' && (
            selectedTable ? (
              <div className="space-y-3">
                <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex-1">
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                        Nom de la table
                      </label>
                      <Input
                        value={selectedTable.name}
                        onChange={(e) => handleUpdateTableMeta(selectedTable.id, { name: e.target.value })}
                        className="py-1 text-xs font-mono font-semibold"
                      />
                    </div>
                    <div className="w-28">
                      <label className="block text-[10px] font-medium text-slate-500 dark:text-slate-400 mb-0.5">
                        Lignes est.
                      </label>
                      <Input
                        type="number"
                        min={0}
                        value={selectedTable.estimatedRows ?? ''}
                        onChange={(e) =>
                          handleUpdateTableMeta(selectedTable.id, {
                            estimatedRows: e.target.value ? Number(e.target.value) : undefined,
                          })
                        }
                        placeholder="ex: 10000"
                        className="py-1 text-xs font-mono tabular-nums"
                      />
                    </div>
                    <button
                      type="button"
                      onClick={() => handleDeleteTable(selectedTable.id)}
                      aria-label={`Supprimer la table ${selectedTable.name}`}
                      className="mt-4 p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-950/40 cursor-pointer"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <Input
                    value={selectedTable.description ?? ''}
                    onChange={(e) => handleUpdateTableMeta(selectedTable.id, { description: e.target.value })}
                    placeholder="Description métier de cette table (ex : Commandes clients facturées)"
                    className="py-1 text-xs"
                  />
                </div>

                {/* Inline-editable columns */}
                <div className="space-y-1.5">
                  {selectedTable.columns.map((col) => {
                    const isExpanded = expandedColId === col.id;
                    return (
                      <div
                        key={col.id}
                        className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900"
                      >
                        <div className="px-2 py-1.5 flex items-center gap-1.5">
                          <Input
                            value={col.name}
                            onChange={(e) =>
                              handleUpdateColumn(selectedTable.id, col.id, { name: e.target.value })
                            }
                            aria-label={`Nom de la colonne ${col.name}`}
                            className="py-1 px-2 text-xs font-mono flex-1 min-w-0"
                          />
                          <Select
                            value={col.type}
                            onChange={(e) =>
                              handleUpdateColumn(selectedTable.id, col.id, {
                                type: e.target.value as ColumnDataType,
                              })
                            }
                            aria-label={`Type de ${col.name}`}
                            className="w-24 py-1 px-1.5 text-[11px] font-mono shrink-0"
                          >
                            {DATA_TYPES.map((dt) => (
                              <option key={dt} value={dt}>{dt}</option>
                            ))}
                          </Select>
                          <button
                            type="button"
                            onClick={() => setExpandedColId(isExpanded ? null : col.id)}
                            title="Options avancées de la colonne"
                            aria-label={`Options de ${col.name}`}
                            className="p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer shrink-0"
                          >
                            {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRemoveColumn(selectedTable.id, col.id)}
                            aria-label={`Retirer la colonne ${col.name}`}
                            className="p-1 text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>

                        {isExpanded && (
                          <div className="px-2.5 py-2 border-t border-slate-100 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/30 space-y-2 text-[11px]">
                            <div className="flex flex-wrap gap-3 text-slate-700 dark:text-slate-300">
                              <label className="inline-flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={col.isPrimaryKey}
                                  onChange={(e) =>
                                    handleUpdateColumn(selectedTable.id, col.id, {
                                      isPrimaryKey: e.target.checked,
                                      isNullable: e.target.checked ? false : col.isNullable,
                                    })
                                  }
                                />
                                PK
                              </label>
                              <label className="inline-flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(col.isForeignKey)}
                                  onChange={(e) =>
                                    handleUpdateColumn(selectedTable.id, col.id, {
                                      isForeignKey: e.target.checked,
                                    })
                                  }
                                />
                                FK
                              </label>
                              <label className="inline-flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={col.isNullable}
                                  disabled={col.isPrimaryKey}
                                  onChange={(e) =>
                                    handleUpdateColumn(selectedTable.id, col.id, {
                                      isNullable: e.target.checked,
                                    })
                                  }
                                />
                                Nullable
                              </label>
                              <label className="inline-flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={col.isUnique}
                                  onChange={(e) =>
                                    handleUpdateColumn(selectedTable.id, col.id, {
                                      isUnique: e.target.checked,
                                    })
                                  }
                                />
                                Unique
                              </label>
                              <label className="inline-flex items-center gap-1 cursor-pointer">
                                <input
                                  type="checkbox"
                                  checked={Boolean(col.isAutoIncrement)}
                                  onChange={(e) =>
                                    handleUpdateColumn(selectedTable.id, col.id, {
                                      isAutoIncrement: e.target.checked,
                                    })
                                  }
                                />
                                Auto-Inc
                              </label>
                            </div>
                            <div className="grid grid-cols-2 gap-2">
                              <Input
                                value={col.defaultValue ?? ''}
                                onChange={(e) =>
                                  handleUpdateColumn(selectedTable.id, col.id, {
                                    defaultValue: e.target.value || undefined,
                                  })
                                }
                                placeholder="Valeur par défaut (ex: NOW())"
                                className="py-1 text-[11px] font-mono"
                              />
                              <Input
                                value={col.description ?? ''}
                                onChange={(e) =>
                                  handleUpdateColumn(selectedTable.id, col.id, {
                                    description: e.target.value || undefined,
                                  })
                                }
                                placeholder="Note / rôle de la colonne"
                                className="py-1 text-[11px]"
                              />
                            </div>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>

                {/* Add new column form */}
                <form onSubmit={handleAddColumn} className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Ajouter une colonne à <span className="font-mono">{selectedTable.name}</span>
                  </p>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={newColName}
                      onChange={(e) => setNewColName(e.target.value)}
                      placeholder="nom_colonne"
                      className="py-1.5 text-xs font-mono"
                    />
                    <Select
                      value={newColType}
                      onChange={(e) => setNewColType(e.target.value as ColumnDataType)}
                      className="py-1.5 text-xs font-mono"
                    >
                      {DATA_TYPES.map((dt) => (
                        <option key={dt} value={dt}>{dt}</option>
                      ))}
                    </Select>
                  </div>
                  <Input
                    value={newColDefault}
                    onChange={(e) => setNewColDefault(e.target.value)}
                    placeholder="Valeur par défaut optionnelle (ex: pending, 0, NOW())"
                    className="py-1 text-xs font-mono"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-600 dark:text-slate-400">
                    <div className="flex items-center gap-3">
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input type="checkbox" checked={newColPk} onChange={(e) => setNewColPk(e.target.checked)} />
                        PK
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newColNullable}
                          disabled={newColPk}
                          onChange={(e) => setNewColNullable(e.target.checked)}
                        />
                        Nullable
                      </label>
                      <label className="inline-flex items-center gap-1 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={newColUnique}
                          disabled={newColPk}
                          onChange={(e) => setNewColUnique(e.target.checked)}
                        />
                        Unique
                      </label>
                    </div>
                    <Button type="submit" size="sm" variant="secondary">
                      <Plus className="h-3.5 w-3.5" />
                      Ajouter
                    </Button>
                  </div>
                </form>
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-6 text-center">
                Sélectionnez ou créez une table pour éditer ses colonnes.
              </p>
            )
          )}

          {/* TAB: RELATIONS */}
          {inspectorTab === 'relations' && (
            <div className="space-y-3">
              <div className="space-y-2">
                {project.relations.length === 0 ? (
                  <p className="text-xs text-slate-500 dark:text-slate-400 py-3">
                    Aucune relation définie. Tirez un trait entre deux points bleus sur le canevas ou utilisez le formulaire ci-dessous.
                  </p>
                ) : (
                  project.relations.map((rel) => {
                    const src = project.tables.find((t) => t.id === rel.sourceTableId)?.name ?? rel.sourceTableId;
                    const tgt = project.tables.find((t) => t.id === rel.targetTableId)?.name ?? rel.targetTableId;
                    const active = rel.id === selectedRelationId;
                    return (
                      <div
                        key={rel.id}
                        onClick={() => setSelectedRelationId(rel.id)}
                        className={`rounded-md border p-2.5 space-y-2 cursor-pointer transition-colors ${
                          active
                            ? 'border-blue-500 bg-blue-50/40 dark:bg-blue-950/30'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-mono text-[11px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {src}.{rel.sourceColumn} → {tgt}.{rel.targetColumn}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              handleDeleteRelation(rel.id);
                            }}
                            aria-label={`Supprimer la relation ${rel.name}`}
                            className="text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                        <div className="grid grid-cols-2 gap-2">
                          <Select
                            value={rel.cardinality}
                            onChange={(e) =>
                              handleUpdateRelation(rel.id, {
                                cardinality: e.target.value as RelationCardinality,
                              })
                            }
                            aria-label="Cardinalité"
                            className="py-1 text-[11px] font-mono"
                          >
                            {CARDINALITY_OPTIONS.map((c) => (
                              <option key={c} value={c}>{c}</option>
                            ))}
                          </Select>
                          <Select
                            value={rel.onDelete ?? 'RESTRICT'}
                            onChange={(e) =>
                              handleUpdateRelation(rel.id, {
                                onDelete: e.target.value as 'RESTRICT' | 'CASCADE' | 'SET NULL',
                              })
                            }
                            aria-label="Action ON DELETE"
                            className="py-1 text-[11px] font-mono"
                          >
                            {ON_DELETE_OPTIONS.map((opt) => (
                              <option key={opt} value={opt}>ON DELETE {opt}</option>
                            ))}
                          </Select>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={handleAddRelation} className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                  Créer une relation
                </p>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">Table enfant (FK)</label>
                    <Select value={relSource} onChange={(e) => setRelSource(e.target.value)} className="py-1.5 text-xs font-mono">
                      {project.tables.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </Select>
                  </div>
                  <div>
                    <label className="block text-[10px] text-slate-500 mb-0.5">Table parente (PK)</label>
                    <Select value={relTarget} onChange={(e) => setRelTarget(e.target.value)} className="py-1.5 text-xs font-mono">
                      {project.tables.map((t) => (
                        <option key={t.id} value={t.id}>{t.name}</option>
                      ))}
                    </Select>
                  </div>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Input
                    value={relSourceCol}
                    onChange={(e) => setRelSourceCol(e.target.value)}
                    placeholder={`col FK (auto: ${relTargetTable ? `${relTargetTable.name.replace(/s$/, '')}_id` : 'parent_id'})`}
                    list="source-cols-list"
                    className="py-1.5 text-xs font-mono"
                  />
                  <datalist id="source-cols-list">
                    {relSourceTable?.columns.map((c) => (
                      <option key={c.id} value={c.name} />
                    ))}
                  </datalist>
                  <Select
                    value={relTargetCol || (relTargetTable?.columns.find((c) => c.isPrimaryKey)?.name ?? '')}
                    onChange={(e) => setRelTargetCol(e.target.value)}
                    className="py-1.5 text-xs font-mono"
                    aria-label="Colonne cible"
                  >
                    {relTargetTable?.columns.map((c) => (
                      <option key={c.id} value={c.name}>
                        → {c.name}{c.isPrimaryKey ? ' (PK)' : ''}
                      </option>
                    ))}
                  </Select>
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <Select value={relCard} onChange={(e) => setRelCard(e.target.value as RelationCardinality)} className="py-1.5 text-xs font-mono">
                    {CARDINALITY_OPTIONS.map((c) => (
                      <option key={c} value={c}>Cardinalité {c}</option>
                    ))}
                  </Select>
                  <Select
                    value={relOnDelete}
                    onChange={(e) => setRelOnDelete(e.target.value as 'RESTRICT' | 'CASCADE' | 'SET NULL')}
                    className="py-1.5 text-xs font-mono"
                  >
                    {ON_DELETE_OPTIONS.map((opt) => (
                      <option key={opt} value={opt}>DELETE: {opt}</option>
                    ))}
                  </Select>
                </div>
                <Button type="submit" size="sm" variant="primary" className="w-full" disabled={project.tables.length < 2}>
                  <Link2 className="h-3.5 w-3.5" />
                  Relier les tables
                </Button>
              </form>
            </div>
          )}

          {/* TAB: INDEXES */}
          {inspectorTab === 'indexes' && (
            selectedTable ? (
              <div className="space-y-3">
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Index définis sur <strong className="font-mono text-slate-900 dark:text-slate-100">{selectedTable.name}</strong>. Un index accélère les jointures, filtres <code className="font-mono">WHERE</code> et suppressions en cascade.
                </p>

                <div className="space-y-2">
                  {selectedTable.indexes.length === 0 ? (
                    <p className="text-xs text-slate-500 py-2">
                      Aucun index secondaire sur cette table.
                    </p>
                  ) : (
                    selectedTable.indexes.map((idx) => (
                      <div
                        key={idx.id}
                        className="rounded-md border border-slate-200 dark:border-slate-800 px-3 py-2 flex items-center justify-between gap-2 text-xs font-mono"
                      >
                        <div className="min-w-0">
                          <p className="font-semibold text-slate-900 dark:text-slate-100 truncate">
                            {idx.name}
                          </p>
                          <p className="text-[11px] text-slate-500 dark:text-slate-400">
                            ({idx.columns.join(', ')}) · {idx.method ?? 'btree'}
                            {idx.isUnique ? ' · UNIQUE' : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleRemoveIndex(selectedTable.id, idx.id)}
                          aria-label={`Supprimer l’index ${idx.name}`}
                          className="text-slate-400 hover:text-red-600 cursor-pointer shrink-0"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))
                  )}
                </div>

                <form onSubmit={handleAddIndex} className="space-y-2.5 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <p className="text-xs font-semibold text-slate-800 dark:text-slate-200">
                    Créer un index (simple ou composite)
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {selectedTable.columns.map((col) => {
                      const active = newIdxCols.includes(col.name);
                      return (
                        <button
                          key={col.id}
                          type="button"
                          onClick={() =>
                            setNewIdxCols((prev) =>
                              prev.includes(col.name)
                                ? prev.filter((c) => c !== col.name)
                                : [...prev, col.name],
                            )
                          }
                          className={`px-2 py-1 rounded border text-[11px] font-mono cursor-pointer transition-colors ${
                            active
                              ? 'bg-blue-600 text-white border-blue-600'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:border-blue-400 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700'
                          }`}
                        >
                          {col.name}
                        </button>
                      );
                    })}
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <Input
                      value={newIdxName}
                      onChange={(e) => setNewIdxName(e.target.value)}
                      placeholder="Nom auto si vide"
                      className="py-1.5 text-xs font-mono"
                    />
                    <Select
                      value={newIdxMethod}
                      onChange={(e) => setNewIdxMethod(e.target.value as 'btree' | 'hash' | 'gin')}
                      className="py-1.5 text-xs font-mono"
                    >
                      <option value="btree">btree (standard)</option>
                      <option value="hash">hash (égalité stricte)</option>
                      <option value="gin">gin (JSON / recherche)</option>
                    </Select>
                  </div>
                  <div className="flex items-center justify-between text-xs">
                    <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={newIdxUnique}
                        onChange={(e) => setNewIdxUnique(e.target.checked)}
                      />
                      Index UNIQUE
                    </label>
                    <Button type="submit" size="sm" variant="primary" disabled={newIdxCols.length === 0}>
                      <Plus className="h-3.5 w-3.5" />
                      Créer l’index
                    </Button>
                  </div>
                </form>
              </div>
            ) : (
              <p className="text-xs text-slate-500 py-6 text-center">
                Sélectionnez une table pour gérer ses index.
              </p>
            )
          )}
        </Surface>
      </div>

      {/* Bottom Studio: Code / Guide & Health Audit */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
        <Surface className="xl:col-span-8 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 dark:bg-slate-800 rounded-lg">
              {(
                [
                  { id: 'guide', label: 'Guide & Explications' },
                  { id: 'prisma', label: 'Prisma' },
                  { id: 'drizzle', label: 'Drizzle' },
                  { id: 'sql', label: 'SQL DDL' },
                  { id: 'docs', label: 'Documentation' },
                ] as const
              ).map((tab) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setCodeTab(tab.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                    codeTab === tab.id
                      ? 'bg-white text-slate-900 shadow-sm dark:bg-slate-900 dark:text-white'
                      : 'text-slate-600 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>

            {codeTab !== 'guide' && (
              <div className="flex items-center gap-2">
                {codeTab === 'sql' && (
                  <Select
                    value={sqlDialect}
                    onChange={(e) => setSqlDialect(e.target.value as DatabaseEngine)}
                    className="w-36 py-1.5 text-xs"
                    aria-label="Dialecte SQL"
                  >
                    <option value="postgresql">PostgreSQL</option>
                    <option value="mysql">MySQL</option>
                    <option value="mariadb">MariaDB</option>
                    <option value="sqlite">SQLite</option>
                    <option value="sqlserver">SQL Server</option>
                  </Select>
                )}
                <Button size="sm" variant="secondary" onClick={handleCopy}>
                  {copied ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : <Copy className="h-3.5 w-3.5" />}
                  {copied ? 'Copié' : 'Copier'}
                </Button>
                <Button size="sm" variant="primary" onClick={handleDownloadCode}>
                  <Download className="h-3.5 w-3.5" />
                  {codeTab.toUpperCase()}
                </Button>
              </div>
            )}
          </div>

          {codeTab === 'guide' ? (
            <div className="space-y-4 max-h-[380px] overflow-y-auto pr-1">
              {/* Clear Who-links-to-Whom map */}
              <div className="rounded-md border border-blue-200 dark:border-blue-900 bg-blue-50/50 dark:bg-blue-950/30 p-3.5 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                  <Link2 className="h-4 w-4 text-blue-600 shrink-0" />
                  Qui est lié à qui ? ({project.relations.length} liaison{project.relations.length > 1 ? 's' : ''})
                </div>
                {project.relations.length === 0 ? (
                  <p className="text-xs text-slate-600 dark:text-slate-400">
                    Aucune liaison active pour l’instant. Reliez deux tables sur le diagramme, utilisez l’onglet Relations ou écrivez un `@relation` / `FOREIGN KEY` dans Prisma ou SQL DDL.
                  </p>
                ) : (
                  <div className="space-y-1.5">
                    {project.relations.map((r) => {
                      const src = project.tables.find((t) => t.id === r.sourceTableId)?.name ?? r.sourceTableId;
                      const tgt = project.tables.find((t) => t.id === r.targetTableId)?.name ?? r.targetTableId;
                      const active = r.id === selectedRelationId;
                      return (
                        <button
                          key={r.id}
                          type="button"
                          onClick={() => {
                            setSelectedTableId(r.sourceTableId);
                            setSelectedRelationId(r.id);
                            setInspectorTab('relations');
                          }}
                          className={`w-full text-left px-2.5 py-1.5 rounded border text-xs font-mono flex flex-wrap items-center gap-2 transition-colors cursor-pointer ${
                            active
                              ? 'border-blue-500 bg-white dark:bg-slate-900 text-slate-900 dark:text-white'
                              : 'border-slate-200/80 dark:border-slate-800 bg-white/80 dark:bg-slate-900/70 hover:border-blue-400 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <span className="font-semibold text-slate-900 dark:text-white">
                            {src}.{r.sourceColumn}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[10px] text-blue-700 dark:text-blue-400 font-semibold">
                            {r.cardinality}
                            <ArrowRight className="h-3 w-3" />
                          </span>
                          <span className="font-semibold text-teal-700 dark:text-teal-400">
                            {tgt}.{r.targetColumn}
                          </span>
                          <span className="ml-auto text-[10px] text-slate-500 dark:text-slate-400">
                            ON DELETE {r.onDelete ?? 'RESTRICT'}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>

              <div className="flex items-start gap-2.5 text-xs text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 rounded-md p-3">
                <BookOpen className="h-4 w-4 text-blue-600 shrink-0 mt-0.5" />
                <p>
                  Cliquez sur une table ci-dessous ou sur le diagramme : elle s’entoure en <strong>bleu</strong>, les tables qui lui sont reliées passent en <strong>vert-bleu (« Liée »)</strong> et ses liens directs s’illuminent. Les onglets <strong>Prisma</strong> et <strong>SQL DDL</strong> sont aussi modifiables en direct pour mettre à jour le diagramme.
                </p>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                {project.tables.map((tbl) => {
                  const pks = tbl.columns.filter((c) => c.isPrimaryKey).map((c) => c.name);
                  const outRels = project.relations.filter((r) => r.sourceTableId === tbl.id);
                  return (
                    <div
                      key={tbl.id}
                      onClick={() => {
                        setSelectedTableId(tbl.id);
                        setInspectorTab('columns');
                      }}
                      className="rounded-md border border-slate-200 dark:border-slate-800 p-3 space-y-2 hover:border-blue-400 cursor-pointer transition-colors"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-mono text-xs font-bold text-slate-900 dark:text-white">
                          {tbl.name}
                        </span>
                        <span className="text-[10px] font-mono text-slate-500">
                          PK : {pks.length > 0 ? pks.join(', ') : 'Aucune'}
                        </span>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-400">
                        {tbl.description || 'Entité métier sans description renseignée (éditable dans Colonnes).'}
                      </p>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 space-y-1">
                        {outRels.length > 0 ? (
                          outRels.map((r) => {
                            const tgt = project.tables.find((t) => t.id === r.targetTableId)?.name ?? r.targetTableId;
                            return (
                              <p key={r.id}>
                                • Liée à <strong className="font-mono text-slate-700 dark:text-slate-200">{tgt}</strong> ({r.cardinality}) via <code className="font-mono">{r.sourceColumn}</code> — {explainOnDelete(r.onDelete)}.
                              </p>
                            );
                          })
                        ) : (
                          <p>• Table racine ou autonome (aucune clé étrangère sortante).</p>
                        )}
                        <p>
                          • {tbl.indexes.length > 0 ? `${tbl.indexes.length} index actif(s) : ${tbl.indexes.map((i) => i.columns.join('+')).join(', ')}.` : 'Aucun index secondaire configuré.'}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          ) : isEditableCodeTab ? (
            <div className="space-y-2.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-600 dark:text-slate-400">
                  Édition bidirectionnelle : modifiez le code <strong>{codeTab === 'prisma' ? 'Prisma' : 'SQL DDL'}</strong> ci-dessous pour mettre à jour le diagramme et les liaisons automatiquement.
                </span>
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoSyncCode}
                      onChange={(e) => setAutoSyncCode(e.target.checked)}
                    />
                    Auto-sync
                  </label>
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => applyCodeToDiagram(draftCode, codeTab)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Appliquer au diagramme
                  </Button>
                </div>
              </div>

              <textarea
                value={draftCode}
                onChange={(e) => handleCodeChange(e.target.value)}
                spellCheck={false}
                aria-label={codeTab === 'prisma' ? 'Éditeur de schéma Prisma' : 'Éditeur SQL DDL'}
                className="w-full h-[320px] rounded-md bg-slate-950 text-slate-100 p-4 text-xs font-mono leading-relaxed border border-slate-800 focus:outline-none focus:ring-2 focus:ring-blue-500/60 resize-y"
              />

              {codeSyncStatus.kind !== 'idle' && (
                <p
                  className={`text-xs font-medium ${
                    codeSyncStatus.kind === 'ok'
                      ? 'text-emerald-700 dark:text-emerald-400'
                      : 'text-amber-700 dark:text-amber-400'
                  }`}
                >
                  {codeSyncStatus.message}
                </p>
              )}
            </div>
          ) : (
            <pre className="rounded-md bg-slate-950 text-slate-100 p-4 text-xs font-mono leading-relaxed overflow-x-auto max-h-[380px]">
              <code>{generatedCode}</code>
            </pre>
          )}
        </Surface>

        {/* Architecture Health Coach */}
        <Surface className="xl:col-span-4 p-5 space-y-4 max-h-[470px] overflow-y-auto">
          <div className="flex items-start justify-between gap-2">
            <div>
              <h3 className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                Audit d’architecture ({healthReport.issues.length})
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {healthReport.passedChecks}/{healthReport.totalChecks} critères validés
              </p>
            </div>
            {fixableIssues.length > 0 && (
              <Button size="sm" variant="primary" onClick={handleApplyAllFixes} className="shrink-0">
                <Wand2 className="h-3.5 w-3.5" />
                Corriger tout ({fixableIssues.length})
              </Button>
            )}
          </div>

          <div className="h-2 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                healthReport.score >= 90
                  ? 'bg-emerald-600'
                  : healthReport.score >= 75
                    ? 'bg-blue-600'
                    : healthReport.score >= 55
                      ? 'bg-amber-500'
                      : 'bg-red-600'
              }`}
              style={{ width: `${healthReport.score}%` }}
            />
          </div>

          {healthReport.issues.length === 0 ? (
            <div className="rounded-md border border-emerald-200 dark:border-emerald-800 bg-emerald-50/60 dark:bg-emerald-950/30 p-3 space-y-1">
              <p className="text-xs font-semibold text-emerald-800 dark:text-emerald-300">
                Modèle exemplaire (Note A)
              </p>
              <p className="text-xs text-emerald-700 dark:text-emerald-400">
                Toutes vos tables ont une clé primaire, vos clés étrangères sont indexées et aucun anti-pattern critique n’a été détecté.
              </p>
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {healthReport.issues.map((issue) => (
                <div key={issue.id} className="py-3 space-y-1.5">
                  <div className="flex items-start justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-900 dark:text-slate-100 leading-snug">
                      {issue.title}
                    </span>
                    <SeverityText severity={issue.severity} />
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    {issue.explanation}
                  </p>
                  <p className="text-[11px] text-slate-500 dark:text-slate-500">
                    Impact : {issue.impact}
                  </p>
                  {issue.fixKind && issue.fixLabel && (
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => handleApplyFix(issue)}
                      className="mt-1"
                    >
                      <Wand2 className="h-3 w-3" />
                      {issue.fixLabel}
                    </Button>
                  )}
                </div>
              ))}
            </div>
          )}
        </Surface>
      </div>
    </div>
  );
}
