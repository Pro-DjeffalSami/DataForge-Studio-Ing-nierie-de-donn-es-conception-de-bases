export type DatabaseEngine =
  | 'postgresql'
  | 'mysql'
  | 'mariadb'
  | 'sqlite'
  | 'sqlserver'
  | 'mongodb';

export type StudioModuleId =
  | 'dashboard'
  | 'explorer'
  | 'designer'
  | 'sql'
  | 'profiling'
  | 'cleaning'
  | 'normalization'
  | 'optimization'
  | 'pipelines'
  | 'import-export'
  | 'diagnostics'
  | 'docs';

export type ColumnDataType =
  | 'int'
  | 'bigint'
  | 'decimal'
  | 'float'
  | 'string'
  | 'text'
  | 'boolean'
  | 'date'
  | 'datetime'
  | 'uuid'
  | 'json';

export interface SchemaColumn {
  id: string;
  name: string;
  type: ColumnDataType;
  isPrimaryKey: boolean;
  isNullable: boolean;
  isUnique: boolean;
  isAutoIncrement?: boolean;
  defaultValue?: string;
  isForeignKey?: boolean;
  referencesTable?: string;
  referencesColumn?: string;
  description?: string;
}

export interface SchemaIndex {
  id: string;
  name: string;
  columns: string[];
  isUnique: boolean;
  method?: 'btree' | 'hash' | 'gin';
}

export interface SchemaTable {
  id: string;
  name: string;
  description?: string;
  position: { x: number; y: number };
  columns: SchemaColumn[];
  indexes: SchemaIndex[];
  estimatedRows?: number;
}

export type RelationCardinality = '1:1' | '1:N' | 'N:N';

export interface SchemaRelation {
  id: string;
  name: string;
  sourceTableId: string;
  sourceColumn: string;
  targetTableId: string;
  targetColumn: string;
  cardinality: RelationCardinality;
  onDelete?: 'CASCADE' | 'SET NULL' | 'RESTRICT';
}

export interface SchemaValidationIssue {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  tableName: string;
  columnName?: string;
  message: string;
  recommendation: string;
  fixSql?: string;
}

export interface RelationalNormalizationFinding {
  id: string;
  normalForm: '1NF' | '2NF' | '3NF' | 'BCNF';
  severity: 'critical' | 'warning' | 'info';
  tableName: string;
  title: string;
  dependencyType: 'functional' | 'partial' | 'transitive' | 'multivalued' | 'bcnf';
  description: string;
  anomalies: string[];
  proposedDecomposition: string[];
}

export interface ConnectionProfile {
  id: string;
  name: string;
  engine: DatabaseEngine;
  host: string;
  port: number;
  databaseName: string;
  username: string;
  readOnly: boolean;
  sslEnabled: boolean;
  connectorSupport: 'native' | 'extensible';
  status: 'connected' | 'configured' | 'unreachable';
  lastTestedAt?: string;
  tablesCount: number;
  totalRowsEstimate: number;
  isLiveManaged?: boolean;
}

export type DataRow = Record<string, string | number | boolean | null>;

export interface DatasetRecord {
  id: string;
  name: string;
  description: string;
  sourceFormat: 'csv' | 'json' | 'xlsx' | 'sql' | 'parquet';
  rows: DataRow[];
  updatedAt: string;
  cleaningHistory: CleaningStep[];
}

export type DetectedColumnKind = 'numeric' | 'date' | 'email' | 'boolean' | 'categorical' | 'text' | 'url' | 'uuid';

export interface HistogramBin {
  label: string;
  count: number;
  start: number;
  end: number;
}

export interface CategoryFrequency {
  value: string;
  count: number;
  percent: number;
}

export interface ColumnProfile {
  name: string;
  detectedKind: DetectedColumnKind;
  totalCount: number;
  nullCount: number;
  emptyCount: number;
  validCount: number;
  uniqueCount: number;
  cardinalityRatio: number;
  completenessPercent: number;
  validityPercent: number;
  invalidExamples: string[];
  outlierCount: number;
  outlierValues: number[];
  inconsistentCaseCount: number;
  leadingTrailingSpaceCount: number;
  stats?: {
    min: number;
    max: number;
    mean: number;
    median: number;
    stdDev: number;
    q1: number;
    q3: number;
    iqr: number;
  };
  histogram?: HistogramBin[];
  topCategories: CategoryFrequency[];
}

export interface CorrelationPair {
  x: string;
  y: string;
  r: number;
}

export interface DataQualityScores {
  overall: number;
  completeness: number;
  uniqueness: number;
  validity: number;
  consistency: number;
  accuracyNote: string;
}

export interface DatasetProfile {
  datasetId: string;
  datasetName: string;
  rowCount: number;
  columnCount: number;
  duplicateRowCount: number;
  duplicateRowIndices: number[];
  columns: ColumnProfile[];
  correlations: CorrelationPair[];
  quality: DataQualityScores;
  generatedAt: string;
}

export type CleaningActionType =
  | 'deduplicate'
  | 'trim_whitespace'
  | 'normalize_case'
  | 'fill_missing'
  | 'standardize_dates'
  | 'remove_invalid_chars'
  | 'cast_type'
  | 'rename_column'
  | 'merge_columns'
  | 'split_column'
  | 'filter_rows'
  | 'clamp_outliers'
  | 'custom_replace';

export interface CleaningStep {
  id: string;
  action: CleaningActionType;
  column?: string;
  params: Record<string, string | number | boolean>;
  label: string;
  appliedAt: string;
  affectedCells: number;
  affectedRows: number;
}

export interface CellDiff {
  rowIndex: number;
  column: string;
  before: string | number | boolean | null;
  after: string | number | boolean | null;
}

export interface CleaningPreviewResult {
  rows: DataRow[];
  diffs: CellDiff[];
  affectedRows: number;
  affectedCells: number;
  removedRows: number;
}

export type StatisticalScalingMethod = 'minmax' | 'zscore' | 'robust' | 'l2_vector';

export interface ScalingResult {
  column: string;
  method: StatisticalScalingMethod;
  formula: string;
  parameters: Record<string, number>;
  samples: Array<{
    rowIndex: number;
    original: number;
    normalized: number;
  }>;
  summary: {
    beforeMin: number;
    beforeMax: number;
    beforeMean: number;
    afterMin: number;
    afterMax: number;
    afterMean: number;
  };
}

export type SqlStatementType = 'SELECT' | 'INSERT' | 'UPDATE' | 'DELETE' | 'CREATE' | 'ALTER' | 'DROP' | 'TRUNCATE' | 'UNKNOWN';

export interface SqlAuditFinding {
  id: string;
  severity: 'critical' | 'warning' | 'info';
  title: string;
  explanation: string;
  suggestion: string;
}

export interface SqlPlanNode {
  operation: string;
  target: string;
  estimatedRows: number;
  estimatedCost: number;
  detail: string;
}

export interface SqlAnalysisResult {
  statementType: SqlStatementType;
  isReadOnly: boolean;
  requiresConfirmation: boolean;
  referencedTables: string[];
  referencedColumns: string[];
  warnings: SqlAuditFinding[];
  suggestedIndexes: string[];
  syntaxValid: boolean;
  syntaxError?: string;
  plan: SqlPlanNode[];
  formattedSql: string;
}

export interface SqlExecutionResult {
  columns: string[];
  rows: DataRow[];
  rowCount: number;
  durationMs: number;
  source: 'dataset_engine' | 'postgresql_live';
  analysis: SqlAnalysisResult;
  error?: string;
}

export type PipelineStageType =
  | 'source'
  | 'extract'
  | 'validate'
  | 'clean'
  | 'transform'
  | 'normalize'
  | 'quality_gate'
  | 'load'
  | 'report';

export interface PipelineStep {
  id: string;
  order: number;
  type: PipelineStageType;
  name: string;
  configSummary: string;
  enabled: boolean;
  params: Record<string, string | number | boolean>;
}

export interface PipelineStepReport {
  stepId: string;
  name: string;
  type: PipelineStageType;
  status: 'success' | 'warning' | 'failed' | 'skipped';
  inputRows: number;
  outputRows: number;
  durationMs: number;
  message: string;
}

export interface PipelineRunRecord {
  id: string;
  pipelineId: string;
  status: 'success' | 'warning' | 'failed';
  rowsProcessed: number;
  issuesDetected: number;
  durationMs: number;
  executedAt: string;
  stepReports: PipelineStepReport[];
}

export interface PipelineDefinition {
  id: string;
  name: string;
  description: string;
  targetDatasetId: string;
  steps: PipelineStep[];
  runs: PipelineRunRecord[];
}

export interface DiagnosticIssue {
  id: string;
  title: string;
  category: 'schema' | 'types' | 'integrity' | 'quality' | 'format' | 'statistics' | 'query';
  severity: 'critical' | 'warning' | 'info';
  location: string;
  probableCause: string;
  impact: string;
  suggestion: string;
  fixSql: string;
  autoFixAction?: CleaningActionType;
  autoFixColumn?: string;
  autoFixParams?: Record<string, string | number | boolean>;
  status: 'open' | 'fixed' | 'ignored' | 'reviewing';
}

export interface StudioProject {
  id: string;
  name: string;
  description: string;
  environment: 'development' | 'staging' | 'production';
  updatedAt: string;
  connections: ConnectionProfile[];
  tables: SchemaTable[];
  relations: SchemaRelation[];
  datasets: DatasetRecord[];
  pipelines: PipelineDefinition[];
  diagnostics: DiagnosticIssue[];
}

export interface DocumentationEntry {
  id: string;
  filename: string;
  title: string;
  summary: string;
}
