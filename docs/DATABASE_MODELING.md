# Modélisation relationnelle — DataForge Studio

## Concepts fondamentaux

- **Entité / Table** : représente un objet métier unique (`users`, `orders`, `products`).
- **Clé primaire (PK)** : identifie de façon unique et non nulle chaque enregistrement.
- **Clé étrangère (FK)** : assure l'intégrité référentielle entre deux tables.
- **Cardinalités** : `1:1`, `1:N` et `N:N` (matérialisée par une table de jointure telle que `order_items`).
- **Index** : accélère les filtres (`WHERE`), tris (`ORDER BY`) et jointures (`JOIN`).

## Formes normales vérifiées

| Forme normale | Règle principale | Anomalie évitée |
| --- | --- | --- |
| **1NF** | Valeurs atomiques, pas de groupes répétitifs | Difficulté d'indexation et cellules multi-valuées |
| **2NF** | Dépendance complète de toute la clé primaire composite | Redondance et anomalies de mise à jour |
| **3NF** | Aucune dépendance transitive entre attributs non-clés | Duplication d'entités tierces (ex. client dans commandes) |
| **BCNF** | Tout déterminant non trivial est une super-clé | Redondance résiduelle sur clés candidates |

## Politique de sécurité du concepteur

Le module d'analyse propose des décompositions relationnelles et des ajouts d'index **sans jamais modifier automatiquement** un schéma de base de données existant sans validation explicite de l'utilisateur.
