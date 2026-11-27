#!/usr/bin/env python3
"""يرفع حزم اللغات من lib/i18n-catalog/dict/*.json (+ parts/<lang>.json لو أحدث) إلى bucket عام i18n.
كل حزمة {v, d}; manifest.json = {lang: v}. النسخة = رقم بيزيد لما المحتوى يتغيّر. الأسرار من vault الجهاز فقط."""
import json, hashlib, urllib.request, glob, os, sys
P = "jsahypfghttityckdkpu"
PAT = open("/home/sandbox/.vault/supabase-access-token-c30c6f/password").read().strip()
def api(method, url, body=None, headers=None, raw=False):
    h = {"Authorization": "Bearer " + PAT, "content-type": "application/json", **(headers or {})}
    r = urllib.request.Request(url, data=(body if raw else (json.dumps(body).encode() if body is not None else None)), headers=h, method=method)
    try:
        with urllib.request.urlopen(r, timeout=60) as x: return x.status, x.read()
    except urllib.error.HTTPError as e: return e.code, e.read()
api("POST", f"https://api.supabase.com/v1/projects/{P}/database/query", {"query": "insert into storage.buckets (id,name,public,file_size_limit,allowed_mime_types) values ('i18n','i18n',true,2000000,array['application/json']) on conflict (id) do update set public=true"})
keys = api("GET", f"https://api.supabase.com/v1/projects/{P}/api-keys")[1]
SERVICE = next(k["api_key"] for k in json.loads(keys) if k.get("name") == "service_role")
SB = f"https://{P}.supabase.co/storage/v1/object/i18n/"
def put(name, obj):
    s, b = api("POST", SB + name, json.dumps(obj, ensure_ascii=False, separators=(",", ":")).encode(), {"Authorization": "Bearer " + SERVICE, "apikey": SERVICE, "x-upsert": "true", "cache-control": "max-age=300", "content-type": "application/json"}, raw=True)
    if s not in (200, 201): print("FAIL", name, s, b[:200]); sys.exit(1)
try:
    s, b = urllib.request.urlopen(f"https://{P}.supabase.co/storage/v1/object/public/i18n/manifest.json?t=1", timeout=20).status, None
    man = json.loads(urllib.request.urlopen(f"https://{P}.supabase.co/storage/v1/object/public/i18n/manifest.json?t=2", timeout=20).read())
except Exception: man = {}
old = {}
for f in sorted(glob.glob("lib/i18n-catalog/dict/*.json")):
    lang = os.path.basename(f)[:-5]
    d = json.load(open(f))
    h = hashlib.sha1(json.dumps(d, sort_keys=True, ensure_ascii=False).encode()).hexdigest()
    hf = f".i18n-hash-{lang}"
    # نسخة جديدة فقط لو المحتوى اتغيّر عن اللي اترفع قبل كده (hash متخزن في manifest.h)
    prev = man.get("_h", {}).get(lang)
    if prev == h: continue
    v = int(man.get(lang, 0)) + 1
    put(f"{lang}.json", {"v": v, "d": d}); man[lang] = v; man.setdefault("_h", {})[lang] = h
    print("uploaded", lang, v, len(d))
put("manifest.json", man)
print("manifest", {k: v for k, v in man.items() if k != "_h"})
