"""Seed repository catalog versions that the VPS does not have yet.

Existing files are never overwritten: a published version is immutable because
labs and attempts pin its digest.
"""
import json
from pathlib import Path
import os
import shutil
import catalog

def read(path):
    return catalog.digest(json.loads(path.read_text(encoding='utf-8-sig')))


os.umask(0o077)
catalog.CATALOG.mkdir(parents=True, exist_ok=True, mode=0o700)
added = []
for source in sorted((Path(__file__).parent / 'catalog').glob('*.json')):
    target = catalog.CATALOG / source.name
    if target.exists():
        if read(target) != read(source):
            print(f'KEPT {source.name}: the VPS copy differs; publish a new version instead of editing it')
        continue
    shutil.copyfile(source, target)
    target.chmod(0o600)
    added.append(source.name)
templates = catalog.listing()
print(f'Catalog validated: {len(templates)} version(s); added: {", ".join(added) or "none"}')
