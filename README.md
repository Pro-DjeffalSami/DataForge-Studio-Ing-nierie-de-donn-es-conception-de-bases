# DataForge Studio

Plateforme web professionnelle dédiée à l'ingénierie de données, à la conception de bases de données relationnelles, au profilage statistique, au nettoyage traçable et à l'analyse de requêtes SQL.

## Objectifs

DataForge Studio réunit dans un environnement unique les outils essentiels des développeurs, DBA et data engineers :

- **Conception visuelle (ERD)** avec génération dynamique de schémas **Prisma**, **Drizzle**, **SQL DDL** et documentation Markdown.
- **Exploration multi-moteurs** : connecteur **PostgreSQL natif** (introspection réelle `information_schema` via Cloud SQL / Drizzle) et architecture extensible pour MySQL, MariaDB, SQLite, SQL Server et MongoDB.
- **Profilage statistique** : complétude, unicité, validité, cohérence, doublons, valeurs aberrantes (IQR 1.5x), distributions et corrélations de Pearson.
- **Laboratoire de nettoyage** : transformations réversibles avec prévisualisation cellule par cellule avant/après et export CSV/JSON/SQL.
- **Normalisation double** : analyse relationnelle (`1NF`, `2NF`, `3NF`, `BCNF`) et mise à l'échelle statistique (`Min-Max`, `Z-score`, `Robust`, `L2`).
- **Studio SQL sécurisé** : analyse lexicale et syntaxique, mode lecture seule par défaut, détection des anti-patterns, suggestions d'index et plan d'exécution pédagogique.
- **Optimisation & Diagnostics** : détection des clés étrangères non indexées, anomalies qualité et actions *Corriger / Ignorer / Examiner*.
- **Pipelines** : orchestration visuelle exécutable avec historique d'exécutions et rapport étape par étape.

## Architecture et technologies

### Implémentation active (runtime web & API)
- **Frontend** : React 19, Vite 8, TypeScript, Tailwind CSS v4, Lucide, grille de données typée triable/filtrable, Recharts, React Flow (`@xyflow/react`).
- **Backend** : Node.js, Express 4, Zod, Firebase Admin Auth (vérification cryptographique des jetons Bearer).
- **Base de données** : **PostgreSQL** (Cloud SQL Developer Edition) avec **Drizzle ORM** (`src/db/schema.ts`, `src/db/repository.ts`).
- **Note importante** : l'environnement runtime utilise Drizzle ORM avec PostgreSQL. Le générateur de schémas du Concepteur ERD produit dynamiquement à la fois du code **Prisma**, du code **Drizzle** et du **SQL DDL** multi-dialectes.

### Extensions fournies dans le dépôt
- **Service d'analyse Python (`apps/analytics/`)** : squelette FastAPI prêt à l'emploi utilisant Pandas, NumPy et conçu pour accueillir Polars, DuckDB, Pandera, XLSX et Parquet.
- **Conteneurisation** : `Dockerfile` et `docker-compose.yml` (profil optionnel `analytics`).
- **Intégration continue** : `.github/workflows/ci.yml`.

## Prérequis

- Node.js 22+
- Une instance PostgreSQL (ou exécution en mode démonstration sans base externe)
- Optionnel : Docker / Python 3.12+ pour le microservice analytique

## Installation et lancement local

```bash
npm install
npm test
npm run lint
npm run build
npm run dev
```

L'application démarre sur `http://localhost:3000`.

### Lancement avec Docker Compose

```bash
docker compose up --build
# Pour démarrer aussi le service Python d'analyse :
docker compose --profile analytics up --build
```

## Variables d'environnement

Consulter `.env.example`. Ne jamais commiter de secrets ou de mots de passe.

- `SQL_HOST` : hôte ou socket Unix PostgreSQL
- `SQL_USER` / `SQL_PASSWORD` : identifiants runtime lecture/écriture
- `SQL_ADMIN_USER` / `SQL_ADMIN_PASSWORD` : identifiants de migration Drizzle Kit (développement uniquement)
- `SQL_DB_NAME` : nom de la base PostgreSQL

## Commandes utiles

| Commande | Rôle |
| --- | --- |
| `npm run dev` | Démarre le serveur Express + Vite sur le port 3000 |
| `npm run lint` | Vérifie les types TypeScript (`tsc --noEmit`) |
| `npm test` | Exécute les tests unitaires des moteurs (`node:test` via `tsx`) |
| `npm run build` | Compile le frontend de production dans `dist/` |

## Licence

MIT
