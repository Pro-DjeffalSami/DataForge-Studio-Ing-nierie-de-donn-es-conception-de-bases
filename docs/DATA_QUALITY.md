# Qualité des données — DataForge Studio

## Dimensions évaluées

Chaque jeu de données profilé reçoit quatre indicateurs mesurés de façon transparente :

1. **Complétude (30 %)** : proportion de cellules non nulles et non vides (`(total - nulls - vides) / total`).
2. **Unicité (25 %)** : proportion de lignes distinctes après empreinte exacte sur toutes les colonnes (`(lignes - doublons) / lignes`).
3. **Validité (30 %)** : moyenne du taux de conformité syntaxique par colonne (e-mail, date ISO, URL, UUID, valeur numérique).
4. **Cohérence (15 %)** : pénalisation des variantes de casse (ex. `paid` vs `PAID`) et des espaces de début/fin.

> **Limite explicite** : l'exactitude métier externe (vérité terrain) ne peut jamais être déduite automatiquement d'un seul fichier sans référentiel tiers vérifié.

## Détection des anomalies

- **Doublons** : empreinte déterministe des valeurs par ligne.
- **Valeurs aberrantes (Outliers)** : règle de Tukey basée sur l'écart interquartile (`Q1 - 1.5 * IQR` et `Q3 + 1.5 * IQR`).
- **Formats hétérogènes** : détection des dates `DD/MM/YYYY`, `YYYY/MM/DD`, `YYYY-MM-DD`.

## Nettoyage réversible

Toutes les transformations du laboratoire (`deduplicate`, `trim_whitespace`, `normalize_case`, `fill_missing`, `standardize_dates`, `clamp_outliers`, `cast_type`, `rename_column`, `merge_columns`, `split_column`, `filter_rows`, `custom_replace`) passent d'abord par un calcul de prévisualisation (`diff` cellule par cellule) avant d'être appliquées et empilées dans l'historique d'annulation.
