# Guide utilisateur — DataForge Studio

## 1. Mode démonstration et connexion

Au premier lancement, DataForge Studio ouvre automatiquement le projet de démonstration **Commerce Analytics** contenant des jeux de données réalistes (`orders` avec anomalies intentionnelles et `customers`). Cliquez sur **Connexion Google** pour créer et sauvegarder vos propres projets dans PostgreSQL.

## 2. Tableau de bord

Synthétise le nombre de connexions, de tables, l'indice qualité moyen, les anomalies ouvertes et la répartition des dimensions qualité (complétude, unicité, validité, cohérence).

## 3. Explorateur DB

Permet de configurer des profils multi-moteurs sans jamais exposer les mots de passe dans le frontend. Le connecteur PostgreSQL Cloud SQL supporte l'introspection réelle en direct (`information_schema`) lorsqu'un utilisateur est authentifié.

## 4. Concepteur ERD

Déplacez les tables sur le canevas React Flow, ajoutez des colonnes/relations, vérifiez les alertes du validateur (ex. clé étrangère non indexée) puis basculez entre les onglets **Prisma**, **Drizzle**, **SQL DDL** et **Documentation**.

## 5. Studio SQL

Exécutez des requêtes `SELECT` avec `WHERE`, `GROUP BY`, `COUNT/SUM/AVG/MIN/MAX`, `ORDER BY` et `LIMIT` sur les jeux de données du projet. Les requêtes destructives (`DROP`, `DELETE`, etc.) sont bloquées par défaut.

## 6. Profilage, Nettoyage et Normalisation

1. Lancez le **Profilage** pour repérer les nulls, doublons, espaces, dates mixtes et valeurs aberrantes.
2. Rendez-vous dans **Nettoyage** pour prévisualiser l'impact avant/après puis appliquer ou annuler les corrections.
3. Utilisez **Normalisation** pour auditer la conception relationnelle (1NF→BCNF) ou mettre à l'échelle une variable numérique.

## 7. Pipelines, Diagnostics & Import/Export

- Importez vos propres fichiers CSV/JSON depuis **Import / Export**.
- Ordonnez et exécutez des chaînes de contrôle depuis **Pipelines**.
- Traitez les alertes via **Corriger**, **Examiner** ou **Ignorer** dans **Diagnostics**.
