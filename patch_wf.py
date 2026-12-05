import io
p = '.github/workflows/android-apk.yml'
s = open(p, encoding='utf-8').read()
needle = 'elif [ \\"$SWEEP_SET\\" = kbdeen ]; then'
alt = 'elif [ "$SWEEP_SET" = kbdeen ]; then'
if 'emu_sounds.py' not in s:
    if alt in s:
        s = s.replace(alt, 'elif [ "$SWEEP_SET" = sounds ]; then python3 scripts/emu_sounds.py; ' + alt, 1)
    else:
        raise SystemExit('needle not found')
open(p, 'w', encoding='utf-8').write(s)
print('sounds branch:', 'emu_sounds.py' in s)
