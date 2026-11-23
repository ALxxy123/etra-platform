"""Private Cisco pilot worker. Bind loopback only; access through an SSH tunnel.

Requires python3-paramiko, Docker, Containerlab and the two locally built images.
Only a fixed three-node topology can be allocated; no user YAML or shell commands.
"""
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import subprocess
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from uuid import UUID
import paramiko
import catalog

ROOT = Path(os.environ.get('NETWORK_LIVE_ROOT', '/srv/cranl/iol/pilot'))
TOKEN = os.environ.get('NETWORK_LIVE_AGENT_TOKEN', '')
MAX_SESSIONS = int(os.environ.get('NETWORK_LIVE_MAX_SESSIONS', '2'))
MAX_NODES = int(os.environ.get('NETWORK_LIVE_MAX_NODES', '6'))
SESSIONS = {}
ALLOCATION = threading.RLock()
COMMAND = re.compile(r'^(show (version|ip interface brief|interfaces( status| Ethernet0/[0-3])?|vlan brief|mac address-table( dynamic)?|running-config|startup-config|spanning-tree( vlan \d+)?)|ping 10\.250\.10\.[12]( repeat [1-5])?|enable|configure terminal|interface Ethernet0/[12]|switchport mode access|switchport access vlan (10|20)|vlan (10|20)|name [a-zA-Z0-9_-]{1,32}|no shutdown|shutdown|end|exit|write memory)$', re.I)

def shell(args, timeout=100):
    # This is a process argument list, never a shell. Logs stay on the lab host.
    result = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    if result.returncode:
        raise RuntimeError('Lab operation failed')
    return result.stdout

def cli_read(channel, timeout=20):
    text = ''
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if channel.recv_ready():
            text += channel.recv(65536).decode(errors='replace')
            if text.rstrip().endswith('[confirm]'):
                channel.send('\n')
                text += '\n'
            if re.search(r'[>#]\s*$', text):
                return text[-32000:]
        if channel.closed:
            raise RuntimeError('CLI disconnected')
        time.sleep(.08)
    raise RuntimeError('CLI timed out')

def cli(session, node, command, fresh=False, bootstrap=False):
    channels = {} if fresh else session['channels']
    if node not in channels:
        client = paramiko.SSHClient()
        # Ephemeral IOL keys on a new, host-local internal subnet. Never used for host SSH.
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        index = next(i + 11 for i, item in enumerate(session['template']['nodes']) if item['id'] == node)
        client.connect(f"172.30.{session['slot']}.{index}", username='admin' if bootstrap else 'pilot', password='admin' if bootstrap else session['password'],
                       timeout=8, auth_timeout=8, allow_agent=False, look_for_keys=False)
        channel = client.invoke_shell(width=160, height=80)
        cli_read(channel)
        channel.send('terminal length 0\n')
        cli_read(channel)
        channels[node] = (client, channel)
    client, channel = channels[node]
    channel.send(command + '\n')
    try:
        return cli_read(channel)
    finally:
        if fresh:
            client.close()

def close_channels(session):
    for client, _ in session['channels'].values():
        client.close()
    session['channels'] = {}

def stop(session, release=True):
    close_channels(session)
    shell(['containerlab', 'destroy', '-t', str(session['path'] / 'lab.clab.yml')])
    # Only remove our own named internal management network, if still present.
    networks = shell(['docker', 'network', 'ls', '--format', '{{.Name}}']).splitlines()
    if session['network'] in networks:
        shell(['docker', 'network', 'rm', session['network']])
    session['running'] = False
    session['reserved'] = not release
    persist(session)

def deploy(session):
    path, slot, password = session['path'], session['slot'], session['password']
    path.mkdir(mode=0o700, parents=True, exist_ok=True)
    nodes = {}
    for i, item in enumerate(session['template']['nodes']):
        node, index = item['id'], i + 11
        (path / f'{node}.partial.cfg').write_text(item['startup'])
        nodes[node] = {'kind': 'cisco_iol', 'image': 'vrnetlab/cisco_iol:' + ('L2-local' if item['role'] == 'L2' else 'local'),
                       'mgmt-ipv4': f'172.30.{slot}.{index}', 'startup-config': f'{node}.partial.cfg', 'cpu': 1, 'memory': '1GiB'}
        if item['role'] == 'L2':
            nodes[node]['type'] = 'L2'
    topology = {'name': 'pilot-' + session['id'][:12], 'mgmt': {'network': session['network'],
                'ipv4-subnet': f'172.30.{slot}.0/24', 'external-access': False},
                'topology': {'nodes': nodes, 'links': [{'endpoints': link} for link in session['template']['links']]}}
    (path / 'lab.clab.yml').write_text(json.dumps(topology))
    shell(['docker', 'network', 'create', '--internal', '--subnet', f'172.30.{slot}.0/24',
           '--opt', 'com.docker.network.bridge.enable_ip_masquerade=false', session['network']])
    session['reserved'] = True
    session['running'] = True  # ensure partial deployments can be reclaimed
    persist(session)
    try:
        shell(['containerlab', 'deploy', '-t', str(path / 'lab.clab.yml')])
        deadline = time.monotonic() + 90
        pending = set(nodes)
        while pending and time.monotonic() < deadline:
            for node in list(pending):
                try:
                    try:
                        cli(session, node, 'show version', fresh=True)
                        pending.remove(node)
                        continue
                    except Exception:
                        pass
                    # Bootstrap locally on the internal bridge, then replace the
                    # image's default login before exposing the session to the API.
                    cli(session, node, 'configure terminal', bootstrap=True)
                    account_output = cli(session, node, f'username pilot privilege 15 secret {password}')
                    if '%' in account_output:
                        raise RuntimeError('Cisco rejected account: ' + ' '.join(line for line in account_output.splitlines() if line.startswith('%')))
                    cli(session, node, 'no username admin')
                    cli(session, node, 'end')
                    cli(session, node, 'write memory')
                    close_channels(session)
                    cli(session, node, 'show version', fresh=True)
                    pending.remove(node)
                except Exception as error:
                    close_channels(session)
                    print('Cisco readiness:', node, type(error).__name__, str(error).replace(password, '[redacted]')[:180], flush=True)
            if pending:
                time.sleep(1)
        if pending:
            raise RuntimeError('Cisco did not become ready')
    except Exception:
        stop(session)
        raise

def persist(session):
    temporary = session['path'] / 'state.tmp'
    temporary.write_text(json.dumps({k: session[k] for k in ('id','slot','password','expires','running','network','template')}))
    temporary.replace(session['path'] / 'state.json')

def handle(data):
    if data.get('action') == 'health':
        return {'state': 'ready', 'protocol': 2}
    if data.get('action') == 'catalog':
        return {'templates': catalog.listing()}
    id = str(UUID(data['id']))
    action = data['action']
    if action not in ('start', 'command', 'submit', 'reset', 'stop'):
        raise ValueError('Unknown operation')
    with ALLOCATION:
        session = SESSIONS.get(id)
        if action == 'start' and not session:
            template = catalog.load(data.get('templateId', 'vlan-connectivity'), data.get('templateVersion', '1.0.0'), data.get('templateDigest'))
            live = [s for s in SESSIONS.values() if s.get('reserved', s['running'])]
            if len(live) >= MAX_SESSIONS or sum(len(s['template']['nodes']) for s in live) + len(template['nodes']) > MAX_NODES:
                raise RuntimeError('Pilot capacity reached')
            used = {s['slot'] for s in live}
            slot = next(i for i in range(100, 200) if i not in used)
            session = {'id': id, 'slot': slot, 'password': secrets.token_hex(12), 'expires': time.time() + 45 * 60,
                       'running': False, 'reserved': True, 'network': 'pilot-' + id[:12] + '-mgmt', 'path': ROOT / id,
                       'channels': {}, 'lock': threading.RLock(), 'template': template}
            SESSIONS[id] = session
        if not session:
            if action == 'stop':
                return {'state': 'stopped'}
            raise RuntimeError('Session missing')
    with session['lock']:
        if action == 'stop':
            if session['running']:
                stop(session)
            return {'state': 'stopped'}
        if session['expires'] <= time.time():
            raise RuntimeError('Session expired')
        if action == 'start':
            if not session['running']:
                try:
                    deploy(session)
                except Exception:
                    session['reserved'] = False
                    raise
            return {'state': 'running'}
        if not session['running']:
            raise RuntimeError('Session stopped')
        if action == 'reset':
            stop(session, release=False)
            # Containerlab preserves NVRAM. Reset only this worker-owned UUID folder.
            lab_dir = session['path'] / ('clab-pilot-' + id[:12])
            if lab_dir.is_dir() and lab_dir.resolve().is_relative_to(ROOT.resolve()):
                import shutil
                shutil.rmtree(lab_dir)
            deploy(session)
            return {'state': 'running', 'output': 'أعيد اللاب إلى بداية التمرين'}
        if action == 'command':
            command, node = data.get('command', ''), data.get('node', '')
            if node not in [n['id'] for n in session['template']['nodes']] or not catalog.command_allowed(session['template'], command):
                raise ValueError('Unsupported pilot command')
            try:
                output = cli(session, node, command)
            except Exception:
                close_channels(session)
                raise
            # A device may echo hashed startup credentials in show run/start.
            output = re.sub(r'(?im)^.*(?:username|secret|password).*$', '[credentials hidden]', output)
            return {'output': output}
        # Grade using the private immutable catalog snapshot, never client output.
        results = []
        for check in session['template']['checks']:
            kind, node = check['kind'], check['node']
            if kind == 'ping':
                passed = 'Success rate is 100 percent' in cli(session, node, 'ping ' + check['address'] + ' repeat 5', fresh=True)
            elif kind == 'output-contains':
                output = cli(session, node, check['command'], fresh=True)
                passed = all(expected in output for expected in check['expected'])
            elif kind == 'interface-vlan':
                output = cli(session, node, 'show interfaces status', fresh=True)
                interface = check['interface'].replace('Ethernet', 'Et')
                passed = bool(re.search(rf'^{re.escape(interface)}\s+.*connected\s+{check["vlan"]}\s', output, re.M))
            else:
                output = cli(session, node, 'show startup-config', fresh=True)
                passed = bool(re.search(rf'interface {re.escape(check["interface"])}\s+[^!]*switchport access vlan {check["vlan"]}\b', output))
            results.append(passed)
        passed = all(results)
        return {'passed': bool(passed), 'score': 100 if passed else 0,
                'output': 'اجتازت إعداداتك جميع شروط التمرين' if passed else 'لم تكتمل شروط التمرين بعد؛ راجع الأهداف والإعدادات المحفوظة'}

class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def do_POST(self):
        if self.path != '/session' or not hmac.compare_digest(self.headers.get('Authorization', ''), 'Bearer ' + TOKEN):
            self.send_error(403)
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 2048:
                raise ValueError('Invalid body')
            result = handle(json.loads(self.rfile.read(length)))
            payload, status = json.dumps(result).encode(), 200
        except Exception:
            payload, status = b'{"error":"pilot operation unavailable"}', 503
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

def reap():
    while True:
        time.sleep(20)
        with ALLOCATION:
            sessions = list(SESSIONS.values())
        for session in sessions:
            with session['lock']:
                if session['running'] and session['expires'] <= time.time():
                    try:
                        stop(session)
                    except Exception:
                        pass  # retry cleanup on the next sweep

if __name__ == '__main__':
    if len(TOKEN) < 32:
        raise SystemExit('Set a private NETWORK_LIVE_AGENT_TOKEN of at least 32 characters')
    os.umask(0o077)
    ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
    for state_file in ROOT.glob('*/state.json'):
        state = json.loads(state_file.read_text())
        if 'template' not in state:
            state['template'] = catalog.load('vlan-connectivity', '1.0.0')
        state.update(path=state_file.parent, channels={}, lock=threading.RLock())
        SESSIONS[state['id']] = state
    threading.Thread(target=reap, daemon=True).start()
    ThreadingHTTPServer(('127.0.0.1', 5081), Handler).serve_forever()
