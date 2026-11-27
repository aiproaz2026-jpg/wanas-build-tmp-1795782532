#!/usr/bin/env python3
"""usage: i18n-append.py 'عربي' 'English' 'Français' [...triples]  — يضيف نصوص جديدة آخر الكتالوج (الفهارس القديمة ما بتتغيرش) ثم يبني القواميس."""
import json, subprocess, sys
C = 'lib/i18n-catalog/parts/'
a = sys.argv[1:]
assert len(a) % 3 == 0
for k, f in enumerate(('ar', 'en', 'fr')):
    arr = json.load(open(C + f + '.new.json'))
    arr += a[k::3]
    json.dump(arr, open(C + f + '.new.json', 'w'), ensure_ascii=False, indent=0)
subprocess.check_call(['node', 'scripts/build-i18n-dicts.mjs'], stdout=subprocess.DEVNULL)
