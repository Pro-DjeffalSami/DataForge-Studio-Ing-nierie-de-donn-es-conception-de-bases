# Guide d'analyse de données

## Catégories de données

- **Structurées** : tables SQL, CSV réguliers (types fixes par colonne).
- **Semi-structurées** : JSON, documents MongoDB, colonnes JSONB.
- **Non structurées** : texte libre, journaux bruts, médias.

## Statistiques descriptives calculées

Pour toute colonne numérique détectée, DataForge Studio calcule :

- Minimum, Maximum, Moyenne, Médiane (`Q2`), Premier et Troisième quartiles (`Q1`, `Q3`).
- Écart interquartile (`IQR = Q3 - Q1`).
- Écart-type échantillonnal (`n - 1`).
- Histogramme de distribution et détection des valeurs aberrantes (`Tukey 1.5x`).
- Corrélation linéaire de **Pearson** (`r ∈ [-1, 1]`) entre paires numériques.

## Normalisation statistique

| Méthode | Formule | Usage typique |
| --- | --- | --- |
| Min-Max Scaling | `(x - min) / (max - min)` | Borner les valeurs dans `[0, 1]` |
| Standardisation Z-score | `(x - μ) / σ` | Centrer-réduire autour de 0 |
| Robust Scaling | `(x - médiane) / IQR` | Résister aux valeurs aberrantes extrêmes |
| Normalisation L2 | `x / ||X||₂` | Mise à l'échelle vectorielle |
