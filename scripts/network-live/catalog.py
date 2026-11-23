"""Versioned, host-owned lab definitions. No code, host mounts or arbitrary images."""
import hashlib
import ipaddress
import json
import os
from pathlib import Path
import re

CATALOG = Path(os.environ.get('NETWORK_LIVE_CATALOG', '/srv/cranl/iol/catalog'))
ID = re.compile(r'^[a-z][a-z0-9-]{1,47}$')
VERSION = re.compile(r'^\d{1,3}\.\d{1,3}\.\d{1,3}$')
NODE = re.compile(r'^[a-z][a-z0-9_]{0,15}$')
PORT = re.compile(r'^Ethernet(?:0/[1-3]|[1-3]/[0-3])$')

def validate(value):
    if not isinstance(value, dict) or not ID.fullmatch(value.get('id', '')) or not VERSION.fullmatch(value.get('version', '')):
        raise ValueError('Invalid catalog identity')
    if not 3 <= len(value.get('title', '')) <= 120 or not 5 <= len(value.get('description', '')) <= 2000:
        raise ValueError('Invalid catalog text')
    objectives = value.get('objectives', [])
    if not isinstance(objectives, list) or len(objectives) > 12 or any(not isinstance(x, str) or len(x) > 400 for x in objectives):
        raise ValueError('Invalid objectives')
    nodes = value.get('nodes', [])
    if not isinstance(nodes, list) or not 1 <= len(nodes) <= 8:
        raise ValueError('Invalid nodes')
    ids = set()
    for node in nodes:
        if not NODE.fullmatch(node.get('id', '')) or node['id'] in ids or node.get('role') not in ('L2', 'L3'):
            raise ValueError('Invalid node identity')
        ids.add(node['id'])
        config = node.get('startup')
        if not isinstance(config, str) or len(config) > 16000 or re.search(r'Ethernet0/0|\b(username|aaa|tclsh|shell|guestshell)\b', config, re.I):
            raise ValueError('Startup changes reserved management or login policy')
    links, used = value.get('links', []), set()
    if not isinstance(links, list) or len(links) > 24:
        raise ValueError('Too many links')
    for link in links:
        if not isinstance(link, list) or len(link) != 2:
            raise ValueError('Invalid link')
        for endpoint in link:
            parts = endpoint.split(':')
            if len(parts) != 2 or parts[0] not in ids or not PORT.fullmatch(parts[1]) or endpoint in used:
                raise ValueError('Invalid or reused data port')
            used.add(endpoint)
    patterns = value.get('commands', [])
    if not isinstance(patterns, list) or not 1 <= len(patterns) <= 32:
        raise ValueError('Missing command policy')
    for pattern in patterns:
        if not isinstance(pattern, str) or len(pattern) > 400:
            raise ValueError('Invalid command pattern')
        re.compile(pattern)
    checks = value.get('checks', [])
    if not isinstance(checks, list) or not 1 <= len(checks) <= 32:
        raise ValueError('Missing grading checks')
    for check in checks:
        if check.get('node') not in ids:
            raise ValueError('Check references missing node')
        kind = check.get('kind')
        if kind in ('interface-vlan', 'saved-interface-vlan'):
            if not PORT.fullmatch(check.get('interface', '')) or not isinstance(check.get('vlan'), int) or not 1 <= check['vlan'] <= 4094:
                raise ValueError('Invalid VLAN check')
        elif kind == 'ping':
            if not ipaddress.ip_address(check.get('address', '')).is_private:
                raise ValueError('Ping must stay in private address space')
        elif kind == 'output-contains':
            if not re.fullmatch(r'show [a-zA-Z0-9 ./_-]{1,120}', check.get('command', '')):
                raise ValueError('Grading command must be read-only')
            expected = check.get('expected', [])
            if not isinstance(expected, list) or not 1 <= len(expected) <= 16 or any(not isinstance(x, str) or not x or len(x) > 200 for x in expected):
                raise ValueError('Invalid output checks')
        else:
            raise ValueError('Unsupported check type')
    return value

def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, separators=(',', ':'), ensure_ascii=False).encode()).hexdigest()

def public(value):
    return {**{k: value.get(k, []) for k in ('id','version','title','description','objectives','links')},
            'digest': digest(value), 'nodes': [{'id': n['id'], 'role': n['role']} for n in value['nodes']]}

def load(id, version, expected=None):
    if not isinstance(id, str) or not isinstance(version, str) or not ID.fullmatch(id) or not VERSION.fullmatch(version):
        raise ValueError('Invalid template reference')
    path = CATALOG / f'{id}--{version}.json'
    if path.stat().st_size > 262144:
        raise ValueError('Catalog file too large')
    value = validate(json.loads(path.read_text(encoding='utf-8-sig')))
    if value['id'] != id or value['version'] != version or (expected and digest(value) != expected):
        raise ValueError('Catalog version changed; publish a new version')
    return value

def listing():
    result = []
    for path in sorted(CATALOG.glob('*.json')):
        if path.stat().st_size > 262144:
            raise ValueError('Catalog file too large')
        value = validate(json.loads(path.read_text(encoding='utf-8-sig')))
        if path.name != f"{value['id']}--{value['version']}.json":
            raise ValueError('Catalog filename does not match identity')
        result.append(public(value))
    if len(result) > 100:
        raise ValueError('Catalog limit exceeded')
    return result

def command_allowed(template, command):
    return isinstance(command, str) and 0 < len(command) <= 180 and bool(re.fullmatch(r'[a-zA-Z0-9 ./_-]+', command)) and \
        not re.search(r'Ethernet0/0|\b(tclsh|shell|guestshell|bash|reload|copy|delete|erase|username|aaa)\b', command, re.I) and \
        any(re.fullmatch(pattern, command, re.I) for pattern in template['commands'])
