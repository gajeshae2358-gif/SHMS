#!/usr/bin/env bash
set -euo pipefail

echo "Running Alembic database migrations..."
alembic upgrade head

echo "Initializing idempotent reference catalogs..."
python -m src.scripts.init_db

echo "Starting FastAPI server..."
exec uvicorn src.main:app --host 0.0.0.0 --port "${PORT:-8000}"
