# Feuille de route — DataForge Studio

## Terminé et fonctionnel

- Interface complète modulaire React 19 + Tailwind CSS v4 (mode clair et mode sombre).
- Persistance PostgreSQL (Cloud SQL) via Drizzle ORM et authentification Firebase Auth (Google).
- Introspection réelle PostgreSQL (`information_schema` & `pg_indexes`) en lecture seule.
- Concepteur ERD interactif React Flow avec générateurs dynamiques **Prisma**, **Drizzle**, **SQL DDL** (multi-dialectes) et **Documentation Markdown**.
- Moteur de profilage statistique complet (nulls, doublons, IQR, histogrammes, corrélations de Pearson, scores explicites).
- Laboratoire de nettoyage réversible avec prévisualisation cellule par cellule avant/après et export CSV/JSON/SQL.
- Double module de normalisation : relationnelle (1NF/2NF/3NF/BCNF) et statistique (Min-Max, Z-score, Robust, L2).
- Studio SQL sécurisé avec analyse syntaxique, garde-fou lecture seule, audit d'anti-patterns, suggestions d'index et plan estimé.
- Pipelines exécutables avec historique d'exécutions et rapport étape par étape.
- Import CSV/JSON avec rapport de parsing, Export CSV/JSON/SQL/DDL.
- Suite de tests unitaires `node:test` sur l'ensemble des moteurs purs.
- Documentation GitHub complète consultable directement dans l'interface.

## Extensible / Squelette fourni

- Service d'analyse Python FastAPI (`apps/analytics/main.py`) pour traitements massifs Pandas / Polars / DuckDB / Pandera.
- Connecteurs externes distants MySQL, MariaDB, SQLite, SQL Server et MongoDB (interfaces prêtes, non simulées).
- Lecture/écriture directe XLSX et Parquet via le service Python.
- Intégration Docker Compose et workflow GitHub Actions CI.

## Améliorations futures prévues

- File asynchrone Redis/BullMQ pour l'import de fichiers dépassant 100 Mo.
- Intégration directe dbt (`models/`, `schema.yml`) depuis les pipelines.
- Tests end-to-end Playwright automatisés dans la CI GitHub.
- Support natif du diff de migrations SQL entre deux versions du schéma ERD.
