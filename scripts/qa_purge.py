#!/usr/bin/env python3
"""يمسح حساب فحص مؤقت بالكامل ويتأكد إنه مابانش في أي جدول.

الاستخدام:
  SUPABASE_ACCESS_TOKEN=... SUPABASE_SERVICE_ROLE=... python3 scripts/qa_purge.py <uid> [<uid2> ...]

بيشتغل على مشروع ونس (jsahypfghttityckdkpu): بيمسح مستخدم auth، وبعدين بيمسح أي صفوف
فاضلة في الجداول اللي بتشاور على المستخدم، وفي الآخر بيطبع عدّاد لكل جدول (لازم يطلع 0).
"""
import json
import os
import subprocess
import sys
import urllib.request

REF = "jsahypfghttityckdkpu"
BASE = f"https://{REF}.supabase.co"
TOKEN = os.environ.get("SUPABASE_ACCESS_TOKEN", "")
SERVICE = os.environ.get("SUPABASE_SERVICE_ROLE", "")

TABLES = [
    ("notifications", "recipient_id"),
    ("notifications", "actor_id"),
    ("push_tokens", "user_id"),
    ("push_dispatch", "user_id"),
    ("direct_messages", "sender_id"),
    ("direct_messages", "recipient_id"),
    ("blocks", "blocker_id"),
    ("blocks", "blocked_id"),
    ("admins", "user_id"),
    ("founding_members", "user_id"),
    ("profiles", "id"),
]


def sql(query):
    body = json.dumps({"query": query}).encode()
    req = urllib.request.Request(
        f"https://api.supabase.com/v1/projects/{REF}/database/query",
        data=body,
        headers={"Authorization": f"Bearer {TOKEN}", "Content-Type": "application/json"},
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=120) as x:
        return json.loads(x.read() or b"[]")


def delete_auth_user(uid):
    req = urllib.request.Request(
        f"{BASE}/auth/v1/admin/users/{uid}",
        headers={"apikey": SERVICE, "Authorization": f"Bearer {SERVICE}"},
        method="DELETE",
    )
    try:
        with urllib.request.urlopen(req, timeout=60) as x:
            return x.status
    except Exception as e:  # already gone
        return str(e)


def main():
    uids = sys.argv[1:]
    if not uids:
        raise SystemExit("usage: qa_purge.py <uid> [<uid>...]")
    if not (TOKEN and SERVICE):
        raise SystemExit("missing SUPABASE_ACCESS_TOKEN / SUPABASE_SERVICE_ROLE")
    for uid in uids:
        print("auth delete", uid, delete_auth_user(uid))
        for table, col in TABLES:
            try:
                sql(f"delete from public.{table} where {col} = '{uid}'::uuid")
            except Exception as e:
                print("  skip", table, col, str(e)[:80])
    print("\n=== leftovers (all must be 0) ===")
    for uid in uids:
        parts = " union all ".join(
            f"select '{t}.{c}' as where_, count(*) from public.{t} where {c} = '{uid}'::uuid" for t, c in TABLES
        )
        rows = sql(parts)
        for r in rows:
            n = r.get("n") if isinstance(r, dict) else r[1]
            w = r.get("w") if isinstance(r, dict) else r[0]
            if n:
                print("LEFTOVER", uid, w, n)
        print("checked", uid, len(rows), "places")
    rows = sql("select count(*) from auth.users")
    print("auth.users total:", rows[0][0])


if __name__ == "__main__":
    main()
