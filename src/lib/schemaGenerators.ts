import type {
  ColumnDataType,
  DatabaseEngine,
  RelationalNormalizationFinding,
  SchemaRelation,
  SchemaTable,
  SchemaValidationIssue,
} from '../types/studio';
import { toCamelCase, toPascalCase, toSnakeCase } from './utils';

const PRISMA_TYPE_MAP: Record<ColumnDataType, string> = {
  int: 'Int',
  bigint: 'BigInt',
  decimal: 'Decimal',
  float: 'Float',
  string: 'String',
  text: 'String',
  boolean: 'Boolean',
  date: 'DateTime',
  datetime: 'DateTime',
  uuid: 'String',
  json: 'Json',
};

function mapSqlType(type: ColumnDataType, dialect: DatabaseEngine): string {
  if (dialect === 'sqlite') {
    switch (type) {
      case 'int':
      case 'bigint':
      case 'boolean':
        return 'INTEGER';
      case 'decimal':
      case 'float':
        return 'REAL';
      default:
        return 'TEXT';
    }
  }
  if (dialect === 'mysql' || dialect === 'mariadb') {
    switch (type) {
      case 'int':
        return 'INT';
      case 'bigint':
        return 'BIGINT';
      case 'decimal':
        return 'DECIMAL(12, 2)';
      case 'float':
        return 'DOUBLE';
      case 'string':
        return 'VARCHAR(255)';
      case 'text':
        return 'TEXT';
      case 'boolean':
        return 'TINYINT(1)';
      case 'date':
        return 'DATE';
      case 'datetime':
        return 'DATETIME';
      case 'uuid':
        return 'CHAR(36)';
      case 'json':
        return 'JSON';
    }
  }
  if (dialect === 'sqlserver') {
    switch (type) {
      case 'int':
        return 'INT';
      case 'bigint':
        return 'BIGINT';
      case 'decimal':
        return 'DECIMAL(12, 2)';
      case 'float':
        return 'FLOAT';
      case 'string':
        return 'NVARCHAR(255)';
      case 'text':
        return 'NVARCHAR(MAX)';
      case 'boolean':
        return 'BIT';
      case 'date':
        return 'DATE';
      case 'datetime':
        return 'DATETIME2';
      case 'uuid':
        return 'UNIQUEIDENTIFIER';
      case 'json':
        return 'NVARCHAR(MAX)';
    }
  }
  // PostgreSQL default
  switch (type) {
    case 'int':
      return 'INTEGER';
    case 'bigint':
      return 'BIGINT';
    case 'decimal':
      return 'NUMERIC(12, 2)';
    case 'float':
      return 'DOUBLE PRECISION';
    case 'string':
      return 'VARCHAR(255)';
    case 'text':
      return 'TEXT';
    case 'boolean':
      return 'BOOLEAN';
    case 'date':
      return 'DATE';
    case 'datetime':
      return 'TIMESTAMPTZ';
    case 'uuid':
      return 'UUID';
    case 'json':
      return 'JSONB';
  }
}

function toPrismaModelName(tableName: string): string {
  const pascal = toPascalCase(tableName);
  if (pascal.length > 3 && pascal.endsWith('ies')) {
    return pascal.slice(0, -3) + 'y';
  }
  if (pascal.length > 3 && pascal.endsWith('s') && !/(ss|us|is)$/i.test(pascal)) {
    return pascal.slice(0, -1);
  }
  return pascal;
}

export function generatePrismaSchema(
  tables: SchemaTable[],
  relations: SchemaRelation[],
  provider: 'postgresql' | 'mysql' | 'sqlite' | 'sqlserver' = 'postgresql',
): string {
  const tableById = new Map(tables.map((t) => [t.id, t]));
  const lines: string[] = [
    '// Schéma généré dynamiquement par DataForge Studio',
    'generator client {',
    '  provider = "prisma-client-js"',
    '}',
    '',
    'datasource db {',
    `  provider = "${provider}"`,
    '  url      = env("DATABASE_URL")',
    '}',
    '',
  ];

  for (const table of tables) {
    const modelName = toPrismaModelName(table.name);
    const pkCols = table.columns.filter((c) => c.isPrimaryKey);
    const hasCompositePk = pkCols.length > 1;
    lines.push(`model ${modelName} {`);

    for (const col of table.columns) {
      const prismaType = PRISMA_TYPE_MAP[col.type] ?? 'String';
      const optional = col.isNullable && !col.isPrimaryKey ? '?' : '';
      const attrs: string[] = [];

      if (col.isPrimaryKey && !hasCompositePk) {
        attrs.push('@id');
        if (col.type === 'uuid') {
          attrs.push('@default(uuid())');
        } else if (col.isAutoIncrement !== false && (col.type === 'int' || col.type === 'bigint')) {
          attrs.push('@default(autoincrement())');
        }
      }
      if (col.isUnique && !col.isPrimaryKey) {
        attrs.push('@unique');
      }
      if (col.defaultValue && !col.isPrimaryKey) {
        if (col.defaultValue.toUpperCase() === 'NOW()') {
          attrs.push('@default(now())');
        } else if (col.type === 'boolean') {
          attrs.push(`@default(${col.defaultValue.toLowerCase() === 'true' ? 'true' : 'false'})`);
        } else if (col.type === 'int' || col.type === 'bigint' || col.type === 'float' || col.type === 'decimal') {
          attrs.push(`@default(${col.defaultValue})`);
        } else {
          attrs.push(`@default("${col.defaultValue}")`);
        }
      }
      if (col.type === 'text') {
        attrs.push('@db.Text');
      }

      const attrStr = attrs.length ? ` ${attrs.join(' ')}` : '';
      lines.push(`  ${toCamelCase(col.name).padEnd(14)} ${(prismaType + optional).padEnd(10)}${attrStr}`);
    }

    // Add relation fields
    const outgoing = relations.filter((r) => r.sourceTableId === table.id);
    const incoming = relations.filter((r) => r.targetTableId === table.id);

    for (const rel of outgoing) {
      const target = tableById.get(rel.targetTableId);
      if (!target) continue;
      const targetModel = toPrismaModelName(target.name);
      const fieldName = toCamelCase(targetModel);
      const onDelete = rel.onDelete === 'CASCADE' ? ', onDelete: Cascade' : rel.onDelete === 'SET NULL' ? ', onDelete: SetNull' : '';
      lines.push(
        `  ${fieldName.padEnd(14)} ${targetModel.padEnd(10)} @relation(fields: [${toCamelCase(rel.sourceColumn)}], references: [${toCamelCase(rel.targetColumn)}]${onDelete})`,
      );
    }

    for (const rel of incoming) {
      const source = tableById.get(rel.sourceTableId);
      if (!source) continue;
      const sourceModel = toPrismaModelName(source.name);
      const fieldName =
        rel.cardinality === '1:1'
          ? toCamelCase(sourceModel)
          : toCamelCase(source.name.endsWith('s') ? source.name : `${source.name}s`);
      const fieldType = rel.cardinality === '1:1' ? `${sourceModel}?` : `${sourceModel}[]`;
      lines.push(`  ${fieldName.padEnd(14)} ${fieldType}`);
    }

    // Composite PK & Indexes
    if (hasCompositePk || table.indexes.length > 0) {
      lines.push('');
      if (hasCompositePk) {
        lines.push(`  @@id([${pkCols.map((c) => toCamelCase(c.name)).join(', ')}])`);
      }
      for (const idx of table.indexes) {
        const cols = idx.columns.map((c) => toCamelCase(c)).join(', ');
        lines.push(`  @@${idx.isUnique ? 'unique' : 'index'}([${cols}])`);
      }
    }

    lines.push(`  @@map("${toSnakeCase(table.name)}")`);
    lines.push('}');
    lines.push('');
  }

  return lines.join('\n').trim();
}

export function generateDrizzleSchema(tables: SchemaTable[], relations: SchemaRelation[]): string {
  const imports = new Set<string>(['pgTable']);
  for (const table of tables) {
    for (const col of table.columns) {
      if (col.isPrimaryKey && col.type === 'int' && col.isAutoIncrement !== false) imports.add('serial');
      else if (col.type === 'int') imports.add('integer');
      else if (col.type === 'bigint') imports.add('bigint');
      else if (col.type === 'decimal') imports.add('numeric');
      else if (col.type === 'float') imports.add('doublePrecision');
      else if (col.type === 'string') imports.add('varchar');
      else if (col.type === 'text') imports.add('text');
      else if (col.type === 'boolean') imports.add('boolean');
      else if (col.type === 'date') imports.add('date');
      else if (col.type === 'datetime') imports.add('timestamp');
      else if (col.type === 'uuid') imports.add('uuid');
      else if (col.type === 'json') imports.add('jsonb');
    }
    if (table.indexes.some((i) => !i.isUnique)) imports.add('index');
    if (table.indexes.some((i) => i.isUnique)) imports.add('uniqueIndex');
  }

  const lines: string[] = [
    '// Schéma Drizzle ORM (PostgreSQL) généré par DataForge Studio',
    ...(relations.length > 0 ? ["import { relations } from 'drizzle-orm';"] : []),
    `import {\n  ${Array.from(imports).sort().join(',\n  ')},\n} from 'drizzle-orm/pg-core';`,
    '',
  ];

  const tableById = new Map(tables.map((t) => [t.id, t]));

  for (const table of tables) {
    const varName = toCamelCase(table.name);
    const sqlName = toSnakeCase(table.name);
    const hasIndexes = table.indexes.length > 0;

    lines.push(`export const ${varName} = pgTable(`);
    lines.push(`  '${sqlName}',`);
    lines.push('  {');

    for (const col of table.columns) {
      const prop = toCamelCase(col.name);
      const colName = toSnakeCase(col.name);
      let expr = `text('${colName}')`;

      if (col.isPrimaryKey && col.type === 'int' && col.isAutoIncrement !== false) {
        expr = `serial('${colName}')`;
      } else if (col.type === 'int') {
        expr = `integer('${colName}')`;
      } else if (col.type === 'bigint') {
        expr = `bigint('${colName}', { mode: 'number' })`;
      } else if (col.type === 'decimal') {
        expr = `numeric('${colName}', { precision: 12, scale: 2 })`;
      } else if (col.type === 'float') {
        expr = `doublePrecision('${colName}')`;
      } else if (col.type === 'string') {
        expr = `varchar('${colName}', { length: 255 })`;
      } else if (col.type === 'text') {
        expr = `text('${colName}')`;
      } else if (col.type === 'boolean') {
        expr = `boolean('${colName}')`;
      } else if (col.type === 'date') {
        expr = `date('${colName}')`;
      } else if (col.type === 'datetime') {
        expr = `timestamp('${colName}')`;
      } else if (col.type === 'uuid') {
        expr = `uuid('${colName}')`;
      } else if (col.type === 'json') {
        expr = `jsonb('${colName}')`;
      }

      if (col.isPrimaryKey) expr += '.primaryKey()';
      if (col.isPrimaryKey && col.type === 'uuid') expr += '.defaultRandom()';
      if (!col.isNullable && !col.isPrimaryKey) expr += '.notNull()';
      if (col.isUnique && !col.isPrimaryKey) expr += '.unique()';

      const fk = relations.find((r) => r.sourceTableId === table.id && r.sourceColumn === col.name);
      if (fk) {
        const target = tableById.get(fk.targetTableId);
        if (target) {
          const onDelete =
            fk.onDelete === 'CASCADE'
              ? ", { onDelete: 'cascade' }"
              : fk.onDelete === 'SET NULL'
                ? ", { onDelete: 'set null' }"
                : '';
          expr += `.references(() => ${toCamelCase(target.name)}.${toCamelCase(fk.targetColumn)}${onDelete})`;
        }
      }

      if (col.defaultValue && !col.isPrimaryKey) {
        if (col.defaultValue.toUpperCase() === 'NOW()') {
          expr += '.defaultNow()';
        } else if (col.type === 'boolean') {
          expr += `.default(${col.defaultValue.toLowerCase() === 'true'})`;
        } else if (col.type === 'int' || col.type === 'bigint' || col.type === 'float') {
          expr += `.default(${col.defaultValue})`;
        } else {
          expr += `.default('${col.defaultValue}')`;
        }
      }

      lines.push(`    ${prop}: ${expr},`);
    }

    lines.push(hasIndexes ? '  },' : '  }');
    if (hasIndexes) {
      lines.push('  (table) => [');
      for (const idx of table.indexes) {
        const fn = idx.isUnique ? 'uniqueIndex' : 'index';
        const cols = idx.columns.map((c) => `table.${toCamelCase(c)}`).join(', ');
        lines.push(`    ${fn}('${toSnakeCase(idx.name)}').on(${cols}),`);
      }
      lines.push('  ],');
    }
    lines.push(');');
    lines.push('');
  }

  for (const table of tables) {
    const outgoing = relations.filter((r) => r.sourceTableId === table.id);
    const incoming = relations.filter((r) => r.targetTableId === table.id);
    if (outgoing.length === 0 && incoming.length === 0) continue;

    const varName = toCamelCase(table.name);
    lines.push(`export const ${varName}Relations = relations(${varName}, ({ one, many }) => ({`);
    for (const rel of outgoing) {
      const target = tableById.get(rel.targetTableId);
      if (!target) continue;
      const targetVar = toCamelCase(target.name);
      lines.push(
        `  ${toCamelCase(target.name.replace(/s$/, ''))}: one(${targetVar}, {\n    fields: [${varName}.${toCamelCase(rel.sourceColumn)}],\n    references: [${targetVar}.${toCamelCase(rel.targetColumn)}],\n  }),`,
      );
    }
    for (const rel of incoming) {
      const source = tableById.get(rel.sourceTableId);
      if (!source) continue;
      const sourceVar = toCamelCase(source.name);
      if (rel.cardinality === '1:1') {
        lines.push(`  ${toCamelCase(source.name.replace(/s$/, ''))}: one(${sourceVar}),`);
      } else {
        lines.push(`  ${toCamelCase(source.name)}: many(${sourceVar}),`);
      }
    }
    lines.push('}));');
    lines.push('');
  }

  return lines.join('\n').trim();
}

export function generateSqlDdl(
  tables: SchemaTable[],
  relations: SchemaRelation[],
  dialect: DatabaseEngine = 'postgresql',
): string {
  const quote = (id: string) =>
    dialect === 'mysql' || dialect === 'mariadb' ? `\`${id}\`` : dialect === 'sqlserver' ? `[${id}]` : `"${id}"`;
  const tableById = new Map(tables.map((t) => [t.id, t]));
  const lines: string[] = [
    `-- DDL SQL (${dialect.toUpperCase()}) généré par DataForge Studio`,
    '-- Vérifier les contraintes et index avant toute exécution en production.',
    '',
  ];

  for (const table of tables) {
    const sqlTable = toSnakeCase(table.name);
    lines.push(`CREATE TABLE ${quote(sqlTable)} (`);
    const colLines: string[] = [];

    for (const col of table.columns) {
      const sqlCol = toSnakeCase(col.name);
      let sqlType = mapSqlType(col.type, dialect);
      if (col.isPrimaryKey && col.isAutoIncrement !== false && col.type === 'int') {
        if (dialect === 'postgresql') sqlType = 'SERIAL';
        if (dialect === 'mysql' || dialect === 'mariadb') sqlType = 'INT AUTO_INCREMENT';
        if (dialect === 'sqlserver') sqlType = 'INT IDENTITY(1,1)';
      }

      const parts = [quote(sqlCol), sqlType];
      if (!col.isNullable && !col.isPrimaryKey) parts.push('NOT NULL');
      if (col.isUnique && !col.isPrimaryKey) parts.push('UNIQUE');
      if (col.defaultValue && !col.isPrimaryKey) {
        if (col.defaultValue.toUpperCase() === 'NOW()') {
          parts.push('DEFAULT CURRENT_TIMESTAMP');
        } else if (col.type === 'boolean' || col.type === 'int' || col.type === 'float' || col.type === 'decimal') {
          parts.push(`DEFAULT ${col.defaultValue}`);
        } else {
          parts.push(`DEFAULT '${col.defaultValue.replace(/'/g, "''")}'`);
        }
      }
      if (col.isPrimaryKey) parts.push('PRIMARY KEY');
      colLines.push(`  ${parts.join(' ')}`);
    }

    lines.push(colLines.join(',\n'));
    lines.push(');');
    lines.push('');

    for (const idx of table.indexes) {
      const uniqueStr = idx.isUnique ? 'UNIQUE ' : '';
      const cols = idx.columns.map((c) => quote(toSnakeCase(c))).join(', ');
      lines.push(`CREATE ${uniqueStr}INDEX ${quote(toSnakeCase(idx.name))} ON ${quote(sqlTable)} (${cols});`);
    }
    if (table.indexes.length > 0) lines.push('');
  }

  if (relations.length > 0 && dialect !== 'sqlite') {
    lines.push('-- Contraintes de clés étrangères');
    for (const rel of relations) {
      const source = tableById.get(rel.sourceTableId);
      const target = tableById.get(rel.targetTableId);
      if (!source || !target) continue;
      const onDelete = rel.onDelete ? ` ON DELETE ${rel.onDelete}` : '';
      lines.push(
        `ALTER TABLE ${quote(toSnakeCase(source.name))} ADD CONSTRAINT ${quote(toSnakeCase(rel.name))} FOREIGN KEY (${quote(toSnakeCase(rel.sourceColumn))}) REFERENCES ${quote(toSnakeCase(target.name))} (${quote(toSnakeCase(rel.targetColumn))})${onDelete};`,
      );
    }
  }

  return lines.join('\n').trim();
}

export function generateSchemaMarkdownDoc(tables: SchemaTable[], relations: SchemaRelation[]): string {
  const tableById = new Map(tables.map((t) => [t.id, t]));
  const lines: string[] = [
    '# Documentation technique du modèle de données',
    '',
    `Modèle comportant **${tables.length} tables** et **${relations.length} relations**.`,
    '',
    '## Dictionnaire des tables',
    '',
  ];

  for (const table of tables) {
    lines.push(`### \`${toSnakeCase(table.name)}\``);
    if (table.description) lines.push(table.description);
    lines.push('');
    lines.push('| Colonne | Type | Clé | Nullable | Unique | Défaut |');
    lines.push('| --- | --- | --- | --- | --- | --- |');
    for (const col of table.columns) {
      const key = col.isPrimaryKey ? 'PK' : col.isForeignKey ? 'FK' : '-';
      lines.push(
        `| \`${toSnakeCase(col.name)}\` | \`${col.type}\` | ${key} | ${col.isNullable ? 'Oui' : 'Non'} | ${col.isUnique ? 'Oui' : 'Non'} | ${col.defaultValue ?? '-'} |`,
      );
    }
    if (table.indexes.length > 0) {
      lines.push('');
      lines.push('**Index :**');
      for (const idx of table.indexes) {
        lines.push(`- \`${idx.name}\` (${idx.isUnique ? 'UNIQUE' : 'BTREE'}) sur \`${idx.columns.join(', ')}\``);
      }
    }
    lines.push('');
  }

  if (relations.length > 0) {
    lines.push('## Relations');
    lines.push('');
    lines.push('| Nom | Source | Cible | Cardinalité | Suppression |');
    lines.push('| --- | --- | --- | --- | --- |');
    for (const rel of relations) {
      const src = tableById.get(rel.sourceTableId)?.name ?? rel.sourceTableId;
      const tgt = tableById.get(rel.targetTableId)?.name ?? rel.targetTableId;
      lines.push(`| \`${rel.name}\` | \`${src}.${rel.sourceColumn}\` | \`${tgt}.${rel.targetColumn}\` | ${rel.cardinality} | ${rel.onDelete ?? 'RESTRICT'} |`);
    }
  }

  return lines.join('\n').trim();
}

export function validateSchema(
  tables: SchemaTable[],
  relations: SchemaRelation[],
): SchemaValidationIssue[] {
  const issues: SchemaValidationIssue[] = [];
  const tableById = new Map(tables.map((t) => [t.id, t]));
  const seenTables = new Set<string>();

  for (const table of tables) {
    const normName = toSnakeCase(table.name);
    if (seenTables.has(normName)) {
      issues.push({
        id: `dup_tbl_${table.id}`,
        severity: 'critical',
        tableName: table.name,
        message: `Nom de table en double : "${table.name}".`,
        recommendation: 'Renommez cette table pour éviter tout conflit lors de la génération DDL ou ORM.',
      });
    }
    seenTables.add(normName);

    const pks = table.columns.filter((c) => c.isPrimaryKey);
    if (pks.length === 0) {
      issues.push({
        id: `no_pk_${table.id}`,
        severity: 'critical',
        tableName: table.name,
        message: 'Aucune clé primaire définie.',
        recommendation: 'Ajoutez une colonne identifiante (`id`) marquée comme clé primaire (PK).',
        fixSql: `ALTER TABLE "${normName}" ADD COLUMN "id" SERIAL PRIMARY KEY;`,
      });
    }

    const seenCols = new Set<string>();
    for (const col of table.columns) {
      const cn = toSnakeCase(col.name);
      if (seenCols.has(cn)) {
        issues.push({
          id: `dup_col_${table.id}_${col.id}`,
          severity: 'critical',
          tableName: table.name,
          columnName: col.name,
          message: `Colonne en double "${col.name}" dans la table "${table.name}".`,
          recommendation: 'Supprimez ou renommez la colonne dupliquée.',
        });
      }
      seenCols.add(cn);

      if (/email/i.test(col.name) && !col.isUnique) {
        issues.push({
          id: `uniq_email_${table.id}_${col.id}`,
          severity: 'info',
          tableName: table.name,
          columnName: col.name,
          message: `La colonne "${col.name}" ne possède pas de contrainte UNIQUE.`,
          recommendation: 'Vérifiez si les adresses e-mail doivent être uniques dans cette entité.',
          fixSql: `ALTER TABLE "${normName}" ADD CONSTRAINT "${normName}_${cn}_unique" UNIQUE ("${cn}");`,
        });
      }
    }
  }

  for (const rel of relations) {
    const src = tableById.get(rel.sourceTableId);
    const tgt = tableById.get(rel.targetTableId);
    if (!src || !tgt) {
      issues.push({
        id: `orphan_rel_${rel.id}`,
        severity: 'critical',
        tableName: src?.name ?? rel.sourceTableId,
        message: `Relation "${rel.name}" pointant vers une table inexistante.`,
        recommendation: 'Supprimez cette relation orpheline ou restaurez la table cible.',
      });
      continue;
    }
    const srcCol = src.columns.find((c) => c.name === rel.sourceColumn);
    const tgtCol = tgt.columns.find((c) => c.name === rel.targetColumn);
    if (!srcCol || !tgtCol) {
      issues.push({
        id: `bad_rel_col_${rel.id}`,
        severity: 'critical',
        tableName: src.name,
        columnName: rel.sourceColumn,
        message: `Colonne de jointure introuvable pour la relation "${rel.name}".`,
        recommendation: 'Vérifiez que les colonnes source et cible existent dans leurs tables respectives.',
      });
      continue;
    }
    if (srcCol.type !== tgtCol.type) {
      issues.push({
        id: `type_mismatch_${rel.id}`,
        severity: 'warning',
        tableName: src.name,
        columnName: srcCol.name,
        message: `Types incompatibles entre ${src.name}.${srcCol.name} (${srcCol.type}) et ${tgt.name}.${tgtCol.name} (${tgtCol.type}).`,
        recommendation: 'Harmonisez le type de données de la clé étrangère avec celui de la clé référencée.',
      });
    }
    const hasIndex = src.indexes.some((idx) => idx.columns[0] === srcCol.name) || srcCol.isPrimaryKey || srcCol.isUnique;
    if (!hasIndex) {
      issues.push({
        id: `unindexed_fk_${rel.id}`,
        severity: 'warning',
        tableName: src.name,
        columnName: srcCol.name,
        message: `Clé étrangère "${src.name}.${srcCol.name}" non indexée.`,
        recommendation: 'Créez un index B-Tree sur cette colonne pour accélérer les jointures et suppressions en cascade.',
        fixSql: `CREATE INDEX "idx_${toSnakeCase(src.name)}_${toSnakeCase(srcCol.name)}" ON "${toSnakeCase(src.name)}" ("${toSnakeCase(srcCol.name)}");`,
      });
    }
  }

  return issues;
}

export function analyzeRelationalNormalization(
  tables: SchemaTable[],
  relations: SchemaRelation[],
): RelationalNormalizationFinding[] {
  const findings: RelationalNormalizationFinding[] = [];

  for (const table of tables) {
    const colNames = table.columns.map((c) => c.name.toLowerCase());
    const hasJsonOrList = table.columns.some(
      (c) => c.type === 'json' || /(tags|items|list|ids|phones|categories)$/i.test(c.name),
    );
    if (hasJsonOrList) {
      findings.push({
        id: `nf1_${table.id}`,
        normalForm: '1NF',
        severity: 'warning',
        tableName: table.name,
        title: 'Attribut potentiellement non atomique',
        dependencyType: 'multivalued',
        description: `La table "${table.name}" contient des colonnes susceptibles d'héberger des listes ou des objets imbriqués.`,
        anomalies: [
          'Difficulté à indexer et filtrer des valeurs internes individuelles.',
          'Risque de doublons logiques au sein d’une même cellule.',
        ],
        proposedDecomposition: [
          `Extraire les valeurs répétées dans une table associative (ex: ${toSnakeCase(table.name)}_attributes).`,
          'Conserver JSON/JSONB uniquement pour des métadonnées véritablement schémaless.',
        ],
      });
    }

    const pks = table.columns.filter((c) => c.isPrimaryKey);
    if (pks.length > 1) {
      findings.push({
        id: `nf2_${table.id}`,
        normalForm: '2NF',
        severity: 'info',
        tableName: table.name,
        title: 'Clé primaire composite détectée : vérifier les dépendances partielles',
        dependencyType: 'partial',
        description: `Avec une clé composite (${pks.map((c) => c.name).join(', ')}), tout attribut non-clé doit dépendre de l’ensemble de la clé.`,
        anomalies: [
          'Redondance des données si un attribut ne dépend que d’une partie de la clé.',
          'Anomalie de mise à jour lors de la modification d’un libellé dupliqué.',
        ],
        proposedDecomposition: [
          'Séparer les attributs dépendant d’une seule composante de la clé dans la table parent correspondante.',
        ],
      });
    }

    // Heuristic check for transitive dependency (e.g., customer_email + customer_city inside orders, or city + postal_code + country)
    const hasAddressCluster =
      colNames.some((c) => c.includes('city') || c.includes('ville')) &&
      colNames.some((c) => c.includes('zip') || c.includes('postal') || c.includes('country') || c.includes('pays'));
    const hasDenormalizedPrefix = table.columns.filter(
      (c) => /(customer|user|client|supplier|category)_(name|email|phone|label|address)/i.test(c.name),
    );
    if (hasAddressCluster) {
      findings.push({
        id: `nf3_addr_${table.id}`,
        normalForm: '3NF',
        severity: 'warning',
        tableName: table.name,
        title: 'Dépendance transitive probable sur l’adresse',
        dependencyType: 'transitive',
        description: `Les champs géographiques (code postal -> ville / pays) peuvent introduire une dépendance transitive dans "${table.name}".`,
        anomalies: [
          'Anomalie de mise à jour si le nom d’une ville change.',
          'Incohérences d’orthographe entre plusieurs enregistrements.',
        ],
        proposedDecomposition: [
          'Créer une table référentielle `postal_codes` ou `locations` si la volumétrie et la gouvernance le justifient.',
        ],
      });
    }

    if (hasDenormalizedPrefix.length > 0 && !/user|customer|client/i.test(table.name)) {
      findings.push({
        id: `nf3_pref_${table.id}`,
        normalForm: '3NF',
        severity: 'warning',
        tableName: table.name,
        title: 'Attributs d’une entité tierce dupliqués',
        dependencyType: 'transitive',
        description: `Colonnes détectées dans "${table.name}" : ${hasDenormalizedPrefix.map((c) => c.name).join(', ')}. Elles dépendent probablement d’une clé étrangère plutôt que de la clé primaire.`,
        anomalies: [
          'Anomalie de suppression : supprimer la dernière ligne fait perdre l’information du client.',
          'Anomalie de mise à jour : un changement d’e-mail nécessite de modifier plusieurs lignes.',
        ],
        proposedDecomposition: [
          'Déplacer ces colonnes dans l’entité dédiée (ex: `customers`) et conserver uniquement la clé étrangère `customer_id`.',
        ],
      });
    }

    // BCNF check: non-PK unique columns with multiple non-key dependent columns
    const alternateKeys = table.columns.filter((c) => c.isUnique && !c.isPrimaryKey);
    if (alternateKeys.length > 0 && relations.some((r) => r.sourceTableId === table.id)) {
      findings.push({
        id: `bcnf_${table.id}`,
        normalForm: 'BCNF',
        severity: 'info',
        tableName: table.name,
        title: 'Vérification des déterminants candidats (BCNF)',
        dependencyType: 'bcnf',
        description: `La table "${table.name}" expose des clés candidates (${alternateKeys.map((c) => c.name).join(', ')}). Vérifiez qu’aucun attribut non-clé ne détermine un autre attribut.`,
        anomalies: [
          'Risque de redondance résiduelle si un déterminant n’est pas une super-clé.',
        ],
        proposedDecomposition: [
          'S’assurer que chaque dépendance fonctionnelle non triviale X → Y a une super-clé comme déterminant X.',
        ],
      });
    }
  }

  return findings;
}
