"""Seed the initial catalog once; preserve all owner-managed VPS definitions."""
from pathlib import Path
import os
import shutil
import catalog

os.umask(0o077)
catalog.CATALOG.mkdir(parents=True, exist_ok=True, mode=0o700)
source = Path(__file__).parent / 'catalog' / 'vlan-connectivity--1.0.0.json'
target = catalog.CATALOG / source.name
if not target.exists():
    shutil.copyfile(source, target)
    target.chmod(0o600)
templates = catalog.listing()
print(f'Catalog validated: {len(templates)} version(s); existing files preserved')
