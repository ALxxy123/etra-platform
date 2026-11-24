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
COMMAND_TEXT = re.compile(r'[a-zA-Z0-9 ,./_-]+')
# IOS accepts any unambiguous abbreviation ("relo" runs reload), so every token
# of three or more characters is compared as a prefix of these verbs/keywords.
# Keep this list identical to RISKY_KEYWORDS in apps/api/.../network-live.policy.ts.
RISKY_KEYWORDS = (
    'aaa', 'alias', 'archive', 'bash', 'boot', 'config-register', 'connect', 'copy', 'crypto',
    'debug', 'delete', 'erase', 'event', 'format', 'fsck', 'ftp', 'guestshell', 'http',
    'kron', 'license', 'line', 'macro', 'mkdir', 'more', 'password', 'privilege', 'reload',
    'rename', 'rlogin', 'rmdir', 'scp', 'secret', 'service', 'shell', 'snmp-server', 'squeeze',
    'ssh', 'tclsh', 'telnet', 'tftp', 'transport', 'username', 'vty',
)
# Any spelling of the management port (e0/0, Et 0/0, ethernet0/0 ...).
MANAGEMENT_PORT = re.compile(r'(?i)(?<![a-z0-9])e[a-z]*\s*0/0(?![0-9])')
STARTUP_FORBIDDEN = re.compile(
    r'(?i)Ethernet0/0|\b(username|aaa|tclsh|shell|guestshell|alias|kron|crypto|transport|archive)\b'
    r'|\bline\s+vty\b|\bip\s+(ssh|http)\b|\benable\s+(secret|password)\b|\bevent\s+manager\b|\bboot\s')
# Catalog command patterns must be explicit: alternation, character classes, \d+
# and bounded quantifiers only. Wildcards would silently allow abbreviated commands.
LOOSE_PATTERN = re.compile(r'(?<!\\)\.|(?<!\\)\*|\\[SsWwD]|\[\^')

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
        if not isinstance(config, str) or len(config) > 16000 or STARTUP_FORBIDDEN.search(config):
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
        if not isinstance(pattern, str) or not pattern or len(pattern) > 400:
            raise ValueError('Invalid command pattern')
        re.compile(pattern)
        if LOOSE_PATTERN.search(pattern) or '+' in pattern.replace('\\d+', '').replace('\\+', ''):
            raise ValueError('Command patterns must list explicit commands, not wildcards')
    hints = value.get('hints', [])
    if not isinstance(hints, list) or len(hints) > 12:
        raise ValueError('Invalid command hints')
    for hint in hints:
        if not isinstance(hint, str) or not command_allowed({'commands': patterns}, hint):
            raise ValueError('Every hint must be an allowed command')
    checks = value.get('checks', [])
    if not isinstance(checks, list) or not 1 <= len(checks) <= 32:
        raise ValueError('Missing grading checks')
    if not isinstance(value.get('requireLearnerPing', False), bool):
        raise ValueError('Invalid learner ping policy')
    if value.get('requireLearnerPing') and not any(check.get('kind') == 'ping' for check in checks):
        raise ValueError('Learner ping policy requires a ping check')
    for check in checks:
        if check.get('node') not in ids:
            raise ValueError('Check references missing node')
        kind = check.get('kind')
        if kind == 'saved-ip-routing':
            pass
        elif kind == 'saved-interface-up':
            if not PORT.fullmatch(check.get('interface', '')) and not re.fullmatch(r'Vlan(10|20|30)', check.get('interface', '')):
                raise ValueError('Invalid saved interface check')
        elif kind == 'vlan-exists':
            if not isinstance(check.get('vlan'), int) or not 1 <= check['vlan'] <= 4094 or not re.fullmatch(r'[a-zA-Z0-9_-]{1,32}', check.get('name', '')):
                raise ValueError('Invalid VLAN identity check')
        elif kind in ('interface-vlan', 'saved-interface-vlan'):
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
    return {**{k: value.get(k, []) for k in ('id','version','title','description','objectives','links','hints')},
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
    # Bootcamp candidates are iterated through real-device acceptance tests.
    # Offer their newest revision while keeping pinned old versions loadable.
    newest = {}
    for item in result:
        if item['id'].startswith('bootcamp-'):
            current = newest.get(item['id'])
            if current is None or tuple(map(int, item['version'].split('.'))) > tuple(map(int, current['version'].split('.'))):
                newest[item['id']] = item
    result = [item for item in result if not item['id'].startswith('bootcamp-') or newest[item['id']] is item]
    return result

def command_risky(command):
    """True when a command touches management, credentials, files or the host."""
    tokens = command.lower().split()
    if len(tokens) >= 2 and 'show'.startswith(tokens[0]) and any(
            word.startswith(tokens[1]) for word in ('version', 'hardware', 'tech-support')):
        return True
    if MANAGEMENT_PORT.search(command):
        return True
    for token in command.lower().split():
        if len(token) >= 3 and any(keyword.startswith(token) for keyword in RISKY_KEYWORDS):
            return True
    return False


def learner_output(output):
    """Hide credentials and IOS identity even in otherwise allowed config output."""
    output = re.sub(r'(?im)^.*(?:username|secret|password).*$', '[credentials hidden]', output)
    return re.sub(r'(?im)^.*(?:\bversion\s+\d|Cisco IOS|IOS-XE|System image file|ROM:|BOOTLDR:).*$',
                  '[system information hidden]', output)

def command_allowed(template, command):
    return isinstance(command, str) and 0 < len(command) <= 180 and bool(COMMAND_TEXT.fullmatch(command)) and \
        not command_risky(command) and \
        any(re.fullmatch(pattern, command, re.I) for pattern in template['commands'])
