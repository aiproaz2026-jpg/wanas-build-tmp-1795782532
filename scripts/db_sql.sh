#!/usr/bin/env bash
# ينفّذ ملف SQL على مشروع ونس عبر Supabase Management API.
# الاستخدام: SUPABASE_ACCESS_TOKEN=... bash scripts/db_sql.sh path/to/file.sql
set -euo pipefail
: "${SUPABASE_ACCESS_TOKEN:?SUPABASE_ACCESS_TOKEN مش موجود في البيئة}"
REF="${SUPABASE_PROJECT_REF:-jsahypfghttityckdkpu}"
FILE="${1:?usage: db_sql.sh file.sql}"
Q=$(mktemp)
python3 - "$FILE" > "$Q" <<'PY'
import json, sys
print(json.dumps({"query": open(sys.argv[1], encoding="utf-8").read()}))
PY
curl -sS -X POST "https://api.supabase.com/v1/projects/${REF}/database/query" \
  -H "Authorization: Bearer ${SUPABASE_ACCESS_TOKEN}" \
  -H "Content-Type: application/json" \
  --data-binary @"$Q"
rm -f "$Q"
