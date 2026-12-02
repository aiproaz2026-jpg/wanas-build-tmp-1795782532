#!/usr/bin/env python3
"""Deploy ai-gateway (index.ts + guard.ts, multi-file) via the Management API. The single-file scripts/deploy_fn.py would drop guard.ts.
Usage: SUPABASE_PROJECT_REF=<ref> SUPABASE_TOKEN_FILE=<path to the access-token file> python3 scripts/deploy_gateway.py"""
import os, json, uuid, urllib.request, urllib.error
ref = os.environ["SUPABASE_PROJECT_REF"]; tok = open(os.environ["SUPABASE_TOKEN_FILE"]).read().strip()
d = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "supabase", "functions", "ai-gateway")
b = uuid.uuid4().hex; parts = []
meta = json.dumps({"entrypoint_path": "index.ts", "name": "ai-gateway", "verify_jwt": False})
parts.append(f'--{b}\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n{meta}\r\n'.encode())
for f in ("index.ts", "guard.ts"):
    parts.append(f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{f}"\r\nContent-Type: application/typescript\r\n\r\n'.encode() + open(os.path.join(d, f), "rb").read() + b"\r\n")
parts.append(f"--{b}--\r\n".encode())
r = urllib.request.Request(f"https://api.supabase.com/v1/projects/{ref}/functions/deploy?slug=ai-gateway", data=b"".join(parts), headers={"Authorization": f"Bearer {tok}", "Content-Type": f"multipart/form-data; boundary={b}"}, method="POST")
try: print(urllib.request.urlopen(r).read()[:200])
except urllib.error.HTTPError as e: print(e.code, e.read()[:300])
