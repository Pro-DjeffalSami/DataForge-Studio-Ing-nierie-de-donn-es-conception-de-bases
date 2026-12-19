# Architecture technique — DataForge Studio

## Vue d'ensemble

DataForge Studio repose sur une séparation nette entre :

1. **Interface utilisateur (`src/components/`)** : application React 19 découpée en modules métiers autonomes (Tableau de bord, Explorateur DB, Concepteur ERD, Studio SQL, Profilage, Nettoyage, Normalisation, Optimisation, Pipelines, Import/Export, Diagnostics, Documentation).
2. **Moteurs purs et testables (`src/lib/`)** : toute la logique métier déterministe est isolée sans dépendance DOM et couverte par des tests unitaires `node:test`.
   - `schemaGenerators.ts` : générateurs Prisma, Drizzle, SQL DDL, Markdown, validateur structurel et analyseur de normalisation relationnelle.
   - `profilingEngine.ts` : statistiques descriptives, quartiles, IQR, valeurs aberrantes, histogrammes et corrélation de Pearson.
   - `cleaningEngine.ts` : transformations réversibles avec diff cellule par cellule et normalisation statistique.
   - `sqlEngine.ts` : tokenizer SQL, audit d'anti-patterns, garde-fou lecture seule, exécuteur local sur jeux de données et plan d'exécution pédagogique.
3. **API backend (`server.ts`)** : serveur Express 4 avec validation Zod, limitation de débit en mémoire, en-têtes de sécurité HTTP, vérification Firebase ID Token (`requireAuth`) et couche d'accès aux données Drizzle ORM (`src/db/repository.ts`).
4. **Couche de persistance PostgreSQL (`src/db/schema.ts`)** : tables `users`, `projects`, `db_connections`, `schema_models`, `datasets`, `pipelines`, `pipeline_runs`, `diagnostics` et `audit_logs` avec clés étrangères et index.
5. **Service Python extensible (`apps/analytics/`)** : microservice FastAPI optionnel destiné aux traitements massifs (Polars, DuckDB, Pandera, XLSX, Parquet).

## Stratégie de sécurité

- Aucun mot de passe de base de données n'est envoyé au frontend ni écrit dans les journaux.
- Toutes les routes privées (`/api/projects/*`, `/api/postgres/introspect`) vérifient le jeton Firebase via `firebase-admin`.
- Toutes les requêtes SQL côté serveur utilisent des requêtes paramétrées ou l'API typée de Drizzle ORM.
- L'endpoint `/api/docs/:id` utilise une liste blanche stricte et vérifie la confinement de chemin (`path.resolve` + `startsWith(rootDir + path.sep)`).
- Le Studio SQL bloque par défaut toute instruction non `SELECT` (`INSERT`, `UPDATE`, `DELETE`, `DROP`, `ALTER`, `TRUNCATE`).

## Scalabilité et limites actuelles

- Les jeux de données importés dans le navigateur sont traités en mémoire client (adapté jusqu'à quelques milliers de lignes).
- Pour des fichiers volumineux (millions de lignes, Parquet, XLSX), le traitement doit être délégué au service Python (`apps/analytics`) avec traitement asynchrone (ex. file Redis / worker).
