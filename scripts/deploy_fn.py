#!/usr/bin/env python3
"""Deploy one edge function via the Management API. Usage: python3 scripts/deploy_fn.py <slug>  (token read from the vault file, never printed)"""
import sys,json,uuid,urllib.request,os
slug=sys.argv[1]
tok=open("/home/sandbox/.vault/supabase-access-token-c30c6f/password").read().strip()
src=open(os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","supabase","functions",slug,"index.ts"),"rb").read()
b=uuid.uuid4().hex
meta=json.dumps({"entrypoint_path":"index.ts","name":slug,"verify_jwt":False})
body=(f'--{b}\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n{meta}\r\n--{b}\r\nContent-Disposition: form-data; name="file"; filename="index.ts"\r\nContent-Type: application/typescript\r\n\r\n').encode()+src+f'\r\n--{b}--\r\n'.encode()
r=urllib.request.Request(f"https://api.supabase.com/v1/projects/jsahypfghttityckdkpu/functions/deploy?slug={slug}",data=body,headers={"Authorization":f"Bearer {tok}","Content-Type":f"multipart/form-data; boundary={b}"},method="POST")
try:
    print(urllib.request.urlopen(r).read()[:200])
except urllib.error.HTTPError as e: print(e.code,e.read()[:300])
