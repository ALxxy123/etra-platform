"""Operator CLI: validate or publish a new immutable catalog version."""
import argparse
import json
import os
from pathlib import Path
import catalog

parser = argparse.ArgumentParser()
parser.add_argument('action', choices=['list', 'validate', 'publish'])
parser.add_argument('file', nargs='?')
args = parser.parse_args()
if args.action == 'list':
    for item in catalog.listing():
        print(item['id'], item['version'], item['title'])
else:
    if not args.file:
        parser.error('A JSON file is required')
    path = Path(args.file)
    if path.stat().st_size > 262144:
        raise SystemExit('Catalog file too large')
    value = catalog.validate(json.loads(path.read_text(encoding='utf-8-sig')))
    if args.action == 'publish':
        catalog.CATALOG.mkdir(mode=0o700, parents=True, exist_ok=True)
        target = catalog.CATALOG / f"{value['id']}--{value['version']}.json"
        descriptor = os.open(target, os.O_CREAT | os.O_EXCL | os.O_WRONLY, 0o600)
        with os.fdopen(descriptor, 'w', encoding='utf-8') as stream:
            stream.write(json.dumps(value, ensure_ascii=False, indent=2))
    print('VALID', value['id'], value['version'], catalog.digest(value))
