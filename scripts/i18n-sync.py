#!/usr/bin/env python3
"""usage: node scripts/extract-ui-strings.mjs (I18N_DRY=/tmp/x.json) ثم python3 scripts/i18n-sync.py /tmp/x.json hand.json
hand.json = {"عربي": ["English","Français"], ...} للنصوص الجديدة. بيضيف الناقص بس ويبني القواميس."""
import json, subprocess, sys
C = 'lib/i18n-catalog/'
have = set(json.load(open(C+'ar.json'))) | set(json.load(open(C+'parts/ar.new.json')))
src = json.load(open(sys.argv[1])); hand = json.load(open(sys.argv[2]))
miss = [s for s in src if s not in have]
bad = [s for s in miss if s not in hand]
if bad: sys.exit('missing hand translations: ' + json.dumps(bad, ensure_ascii=False))
args = []
for s in miss: args += [s, hand[s][0], hand[s][1]]
if args: subprocess.check_call(['python3', 'scripts/i18n-append.py'] + args)
print('added', len(miss))
