#!/usr/bin/env python3
"""Deploy an edge function with all its local files (index.ts + siblings) via the Management API."""
import sys,json,uuid,urllib.request,urllib.error,os
slug=sys.argv[1]
root=os.path.join(os.path.dirname(os.path.abspath(__file__)),"..","supabase","functions",slug)
tok=open("/home/sandbox/.vault/supabase-access-token-c30c6f/password").read().strip()
b=uuid.uuid4().hex
meta=json.dumps({"entrypoint_path":"index.ts","name":slug,"verify_jwt":False})
parts=[]
parts.append(f'--{b}\r\nContent-Disposition: form-data; name="metadata"\r\n\r\n{meta}\r\n'.encode())
for fn in sorted(os.listdir(root)):
    p=os.path.join(root,fn)
    if not os.path.isfile(p) or not fn.endswith((".ts",".json")): continue
    parts.append((f'--{b}\r\nContent-Disposition: form-data; name="file"; filename="{fn}"\r\nContent-Type: application/typescript\r\n\r\n').encode()+open(p,"rb").read()+b"\r\n")
parts.append(f'--{b}--\r\n'.encode())
r=urllib.request.Request(f"https://api.supabase.com/v1/projects/jsahypfghttityckdkpu/functions/deploy?slug={slug}",data=b"".join(parts),headers={"Authorization":f"Bearer {tok}","Content-Type":f"multipart/form-data; boundary={b}"},method="POST")
try:
    print(slug,'OK',urllib.request.urlopen(r,timeout=120).read()[:160])
except urllib.error.HTTPError as e:
    print(slug,'ERR',e.code,e.read()[:400])
