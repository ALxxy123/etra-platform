#!/usr/bin/env python3
"""Assemble src/index.html = index.template.html + shared library (lib.part.js) + icon/sparkle helpers."""
import os
R = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
lib = open(f'{R}/src/lib.part.js').read()
tpl = open(f'{R}/src/index.template.html').read()
addon = open(f'{R}/src/addon.part.js').read()
extra = '\n'.join(l for l in tpl.splitlines() if l.startswith('ICONS.'))
tpl = '\n'.join(l for l in tpl.splitlines() if not l.startswith('ICONS.'))
open(f'{R}/src/index.html', 'w').write(tpl.replace('/*__LIB__*/', lib + addon + '\n' + extra + '\n'))
print('built src/index.html')
