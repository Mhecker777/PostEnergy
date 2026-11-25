#!/bin/sh
set -e

mkdir -p "${UPLOADS_DIR:-/app/uploads}"

if [ -f "/app/alembic.ini" ]; then
    alembic upgrade head
fi

exec uvicorn app.main:app --host 0.0.0.0 --port 8000
