#!/usr/bin/env python3
"""usage: i18n-apply.py <lang> fragment.json  — يدمج {عربي: ترجمة} في parts/<lang>.json (خريطة كاملة) ويبني القواميس. بيتجاهل المفاتيح اللي مش في الكتالوج."""
import json, os, subprocess, sys
C = 'lib/i18n-catalog/'
lang, frag = sys.argv[1], sys.argv[2]
ar = set(json.load(open(C+'ar.json'))) | set(json.load(open(C+'parts/ar.new.json')))
new = json.load(open(frag))
p = C+f'parts/{lang}.json'
cur = json.load(open(p)) if os.path.exists(p) else {}
add = {k: v for k, v in new.items() if k in ar and isinstance(v, str) and v.strip() and k not in cur}
unk = [k for k in new if k not in ar]
cur.update(add)
json.dump(cur, open(p, 'w'), ensure_ascii=False, indent=0)
print(lang, 'added', len(add), 'unknown keys', len(unk), 'already had', len(new)-len(add)-len(unk))
