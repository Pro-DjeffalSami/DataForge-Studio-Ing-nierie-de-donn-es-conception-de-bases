"""
DataForge Studio — Service d'analyse Python (modèle extensible)
Fournit des points d'entrée FastAPI pour le profilage avancé (Pandas/Polars/DuckDB),
la validation (Pandera) et la lecture XLSX/Parquet hors runtime Node.js.
"""

from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
import pandas as pd
import numpy as np

app = FastAPI(title="DataForge Studio Analytics Service", version="0.1.0")


class RowsPayload(BaseModel):
    dataset_name: str
    rows: list[dict]


@app.get("/health")
def health():
    return {"status": "ok", "service": "dataforge-analytics"}


@app.post("/profile")
def profile_rows(payload: RowsPayload):
    if not payload.rows:
        raise HTTPException(status_code=400, detail="Le jeu de données est vide.")

    df = pd.DataFrame(payload.rows)
    numeric_cols = df.select_dtypes(include=[np.number])

    return {
        "dataset": payload.dataset_name,
        "row_count": int(len(df)),
        "column_count": int(len(df.columns)),
        "duplicate_rows": int(df.duplicated().sum()),
        "nulls_per_column": {k: int(v) for k, v in df.isna().sum().to_dict().items()},
        "numeric_summary": numeric_cols.describe().fillna(0).to_dict() if not numeric_cols.empty else {},
    }


@app.post("/normalize/zscore")
def zscore_normalize(payload: RowsPayload, column: str):
    df = pd.DataFrame(payload.rows)
    if column not in df.columns:
        raise HTTPException(status_code=404, detail=f"Colonne '{column}' introuvable.")
    series = pd.to_numeric(df[column], errors="coerce").dropna()
    std = float(series.std(ddof=1)) if len(series) > 1 else 0.0
    mean = float(series.mean()) if len(series) > 0 else 0.0
    scaled = ((series - mean) / std).round(4).tolist() if std != 0 else [0.0] * len(series)
    return {"column": column, "mean": round(mean, 4), "std": round(std, 4), "values": scaled}
