"""ETRA private Cisco lab worker. Binds loopback only; the platform reaches it
through a forwarding-only SSH account.

Requires python3-paramiko, Docker, Containerlab and the locally built IOL images.
Topologies come only from the host-owned catalog: no user YAML, images or shell.

Lifecycle: ``start`` and ``reset`` return immediately with ``starting`` and run
the deployment in a background thread; the platform polls ``status``. This keeps
every HTTP exchange far below reverse-proxy limits (Cloudflare closes at 100 s).
"""
import hmac
import json
import os
from pathlib import Path
import re
import secrets
import shutil
import subprocess
import threading
import time
import traceback
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from uuid import UUID
import paramiko
import catalog

ROOT = Path(os.environ.get('NETWORK_LIVE_ROOT', '/srv/cranl/iol/pilot'))
TOKEN = os.environ.get('NETWORK_LIVE_AGENT_TOKEN', '')
MAX_SESSIONS = int(os.environ.get('NETWORK_LIVE_MAX_SESSIONS', '10'))
MAX_NODES = int(os.environ.get('NETWORK_LIVE_MAX_NODES', '10'))
SESSION_SECONDS = int(os.environ.get('NETWORK_LIVE_SESSION_MINUTES', '45')) * 60
READY_SECONDS = 150          # device readiness budget after containerlab deploy
ERROR_RETENTION = 15 * 60    # failed sessions stay visible to status polling
LOCK_WAIT = 25               # a command waits this long for a previous command
SESSIONS = {}
ALLOCATION = threading.RLock()
PROMPT = re.compile(r'[>#]\s*$')
CONFIRM = re.compile(r'(\[confirm\]|\[yes/no\]|\[y/n\]|\?\s*\[[^\]]*\])\s*$', re.I)


class AgentError(Exception):
    """An expected refusal with a stable code the platform maps to a message."""

    def __init__(self, code, status=409):
        super().__init__(code)
        self.code, self.status = code, status


def log(*parts):
    print('etra-network-agent:', *parts, flush=True)


def shell(args, timeout=120, check=True):
    # A process argument list, never a shell string. Output stays on the lab host.
    result = subprocess.run(args, capture_output=True, text=True, timeout=timeout)
    if check and result.returncode:
        raise RuntimeError(f'{args[0]} {args[1] if len(args) > 1 else ""} failed')
    return result.stdout


def cli_read(channel, timeout=20, confirm=False):
    text = ''
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        if channel.recv_ready():
            text += channel.recv(65536).decode(errors='replace')
            if CONFIRM.search(text):
                if not confirm:
                    # Never answer interactive prompts on behalf of a learner.
                    channel.send('\x03')
                    raise AgentError('unsupported_command', 400)
                channel.send('\n')
                text += '\n'
                continue
            if PROMPT.search(text):
                return text[-32000:]
        if channel.closed:
            raise RuntimeError('CLI disconnected')
        time.sleep(.08)
    raise RuntimeError('CLI timed out')


def node_address(session, node):
    index = next(i + 11 for i, item in enumerate(session['template']['nodes']) if item['id'] == node)
    return f"172.30.{session['slot']}.{index}"


def cli(session, node, command, fresh=False, bootstrap=False, timeout=20):
    channels = {} if fresh else session['channels']
    if node not in channels:
        client = paramiko.SSHClient()
        # Ephemeral IOL keys on a per-session internal bridge; never used for host SSH.
        client.set_missing_host_key_policy(paramiko.AutoAddPolicy())
        client.connect(node_address(session, node), username='admin' if bootstrap else 'pilot',
                       password='admin' if bootstrap else session['password'],
                       timeout=8, auth_timeout=8, allow_agent=False, look_for_keys=False)
        channel = client.invoke_shell(width=160, height=80)
        cli_read(channel)
        channel.send('terminal length 0\n')
        cli_read(channel)
        channels[node] = (client, channel)
    client, channel = channels[node]
    channel.send(command + '\n')
    try:
        return cli_read(channel, timeout=timeout, confirm=bootstrap)
    finally:
        if fresh:
            client.close()


def close_channels(session):
    for client, _ in session['channels'].values():
        try:
            client.close()
        except Exception:
            pass
    session['channels'] = {}


def lab_name(session):
    return 'pilot-' + session['id'][:12]


def owned_path(path):
    resolved = path.resolve()
    return resolved != ROOT.resolve() and resolved.is_relative_to(ROOT.resolve())


def persist(session):
    if not session['path'].is_dir():
        return
    temporary = session['path'] / 'state.tmp'
    temporary.write_text(json.dumps({k: session[k] for k in
                                     ('id', 'slot', 'password', 'expires', 'state', 'reserved', 'network', 'template')}))
    temporary.replace(session['path'] / 'state.json')


def teardown(session):
    """Remove devices and the private bridge. Safe to repeat."""
    close_channels(session)
    topology = session['path'] / 'lab.clab.yml'
    if topology.exists():
        shell(['containerlab', 'destroy', '--cleanup', '-t', str(topology)], check=False)
    leftovers = shell(['docker', 'ps', '-aq', '--filter', f'label=containerlab={lab_name(session)}']).split()
    if leftovers:
        shell(['docker', 'rm', '-f', *leftovers])
    if session['network'] in shell(['docker', 'network', 'ls', '--format', '{{.Name}}']).splitlines():
        shell(['docker', 'network', 'rm', session['network']])


def purge(session):
    """Forget a finished session and delete its private folder (credentials included)."""
    with ALLOCATION:
        if SESSIONS.get(session['id']) is session:
            del SESSIONS[session['id']]
    if session['path'].is_dir() and owned_path(session['path']):
        shutil.rmtree(session['path'], ignore_errors=True)


def release(session):
    teardown(session)
    session.update(state='stopped', reserved=False)
    purge(session)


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
    topology = {'name': lab_name(session), 'mgmt': {'network': session['network'],
                'ipv4-subnet': f'172.30.{slot}.0/24', 'external-access': False},
                'topology': {'nodes': nodes, 'links': [{'endpoints': link} for link in session['template']['links']]}}
    (path / 'lab.clab.yml').write_text(json.dumps(topology))
    persist(session)
    shell(['docker', 'network', 'create', '--internal', '--subnet', f'172.30.{slot}.0/24',
           '--opt', 'com.docker.network.bridge.enable_ip_masquerade=false', session['network']])
    shell(['containerlab', 'deploy', '-t', str(path / 'lab.clab.yml')], timeout=240)
    deadline = time.monotonic() + READY_SECONDS
    pending = set(nodes)
    while pending and time.monotonic() < deadline:
        if session.get('cancel'):
            raise RuntimeError('Cancelled')
        for node in list(pending):
            try:
                try:
                    cli(session, node, 'show version', fresh=True)
                    pending.remove(node)
                    continue
                except Exception:
                    pass
                # Bootstrap on the internal bridge, then replace the image's
                # default login before the session is exposed to the platform.
                cli(session, node, 'configure terminal', bootstrap=True)
                account = cli(session, node, f'username pilot privilege 15 secret {password}', bootstrap=True)
                if '%' in account:
                    raise RuntimeError('Cisco rejected the session account')
                cli(session, node, 'no username admin', bootstrap=True)
                cli(session, node, 'end', bootstrap=True)
                cli(session, node, 'write memory', bootstrap=True)
                close_channels(session)
                cli(session, node, 'show version', fresh=True)
                pending.remove(node)
            except Exception as error:
                close_channels(session)
                log('readiness', node, type(error).__name__, str(error).replace(password, '[redacted]')[:160])
        if pending:
            time.sleep(2)
    if pending:
        raise RuntimeError('Cisco did not become ready')


def reset_devices(session):
    session['successful_pings'] = []
    teardown(session)
    # Containerlab keeps NVRAM per lab folder; remove only this session's folder.
    lab_dir = session['path'] / ('clab-' + lab_name(session))
    if lab_dir.is_dir() and owned_path(lab_dir):
        shutil.rmtree(lab_dir)
    deploy(session)


def launch(session, job):
    def run():
        with session['lock']:
            if session['state'] != 'starting' or session.get('cancel'):
                return  # stopped before the worker began
            try:
                job(session)
                if session.get('cancel'):
                    raise RuntimeError('Cancelled')
                session['state'] = 'running'
                persist(session)
                log('ready', session['id'][:8])
            except Exception as error:
                log('deploy failed', session['id'][:8], type(error).__name__)
                cleaned = True
                try:
                    teardown(session)
                except Exception:
                    cleaned = False
                    log('cleanup deferred', session['id'][:8])
                cancelled = session.get('cancel') and cleaned
                # Uncleaned devices still count against capacity until the reaper removes them.
                session.update(state='stopped' if cancelled else 'error', reserved=not cleaned,
                               failed_at=time.time())
                if cancelled:
                    purge(session)
                else:
                    persist(session)
    threading.Thread(target=run, daemon=True, name='deploy-' + session['id'][:8]).start()


def snapshot(session):
    return {'state': session['state'], 'expiresAt': int(session['expires'])}


def new_session(id, template):
    return {'id': id, 'slot': 0, 'password': secrets.token_hex(12), 'expires': time.time() + SESSION_SECONDS,
            'state': 'starting', 'reserved': True, 'network': 'pilot-' + id[:12] + '-mgmt',
            'path': ROOT / id, 'channels': {}, 'lock': threading.RLock(), 'template': template}


def allocate(id, data):
    try:
        template = catalog.load(data.get('templateId'), data.get('templateVersion'), data.get('templateDigest'))
    except (ValueError, OSError):
        raise AgentError('template_unavailable', 409)
    live = [s for s in SESSIONS.values() if s['reserved']]
    if len(live) >= MAX_SESSIONS or sum(len(s['template']['nodes']) for s in live) + len(template['nodes']) > MAX_NODES:
        raise AgentError('capacity', 429)
    used = {s['slot'] for s in live}
    session = new_session(id, template)
    session['slot'] = next(i for i in range(100, 200) if i not in used)
    SESSIONS[id] = session
    return session


def acquire(session, wait):
    if not session['lock'].acquire(timeout=wait):
        raise AgentError('busy', 409)


def grade(session):
    results = []
    for check in session['template']['checks']:
        kind, node = check['kind'], check['node']
        if kind == 'ping':
            passed = 'Success rate is 100 percent' in cli(session, node, 'ping ' + check['address'] + ' repeat 5', fresh=True, timeout=30)
            if session['template'].get('requireLearnerPing', False):
                passed = passed and [node, check['address']] in session.get('successful_pings', [])
        elif kind == 'saved-ip-routing':
            output = cli(session, node, 'show startup-config', fresh=True)
            passed = bool(re.search(r'(?m)^version\s+\d', output)) and not re.search(r'(?m)^no ip routing\s*$', output)
        elif kind == 'saved-interface-up':
            output = cli(session, node, 'show startup-config', fresh=True)
            section = re.search(rf'(?ms)^interface {re.escape(check["interface"])}\s*\n(.*?)(?=^!|^interface |^end\b|\Z)', output)
            passed = bool(section) and not re.search(r'(?m)^\s*shutdown\s*$', section.group(1))
        elif kind == 'vlan-exists':
            output = cli(session, node, 'show vlan brief', fresh=True)
            passed = bool(re.search(rf'^{check["vlan"]}\s+{re.escape(check["name"])}\s+active\b', output, re.M))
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
    return {'passed': passed, 'score': 100 if passed else 0,
            'output': 'Successful Machine — نجح الاتصال واجتازت إعداداتك جميع شروط التمرين' if passed else
            'لم تكتمل الشروط؛ راجع الأهداف واحفظ الإعدادات ونفّذ ping ناجحًا إلى الوجهات المطلوبة من الأجهزة المحددة'}


def handle(data):
    if not isinstance(data, dict):
        raise AgentError('invalid_request', 400)
    action = data.get('action')
    if action == 'health':
        return {'state': 'ready', 'protocol': 3}
    if action == 'catalog':
        return {'templates': catalog.listing()}
    if action not in ('start', 'status', 'command', 'submit', 'reset', 'stop'):
        raise AgentError('invalid_request', 400)
    try:
        id = str(UUID(str(data.get('id'))))
    except ValueError:
        raise AgentError('invalid_request', 400)
    with ALLOCATION:
        session = SESSIONS.get(id)
        if action == 'start' and not session:
            session = allocate(id, data)
            launch(session, deploy)
            return snapshot(session)
    if not session:
        if action in ('stop', 'status'):
            return {'state': 'stopped'}
        raise AgentError('missing', 404)
    if action == 'status':
        return snapshot(session)
    if action == 'stop':
        if not session['lock'].acquire(timeout=3):
            session['cancel'] = True  # the deploy thread releases devices when it yields
            return {'state': 'stopped'}
        try:
            release(session)
        finally:
            session['lock'].release()
        return {'state': 'stopped'}
    if session['expires'] <= time.time():
        raise AgentError('expired', 410)
    if action == 'start':
        return snapshot(session)
    if session['state'] == 'starting':
        raise AgentError('busy', 409)
    if session['state'] != 'running':
        raise AgentError('not_ready', 409)
    if action == 'reset':
        acquire(session, 3)
        try:
            session['state'] = 'starting'
            session['successful_pings'] = []
            persist(session)
        finally:
            session['lock'].release()
        launch(session, reset_devices)
        return snapshot(session)
    if action == 'command':
        command, node = data.get('command', ''), data.get('node', '')
        if node not in [n['id'] for n in session['template']['nodes']] or not catalog.command_allowed(session['template'], command):
            raise AgentError('unsupported_command', 400)
        acquire(session, LOCK_WAIT)
        try:
            if session['state'] != 'running':
                raise AgentError('busy', 409)
            output = cli(session, node, command)
            tokens = command.lower().split()
            probe = re.fullmatch(r'ping ([0-9.]+)(?: repeat [1-5])?', command, re.I)
            proofs = session.setdefault('successful_pings', [])
            if probe:
                proof = [node, probe.group(1)]
                if proof in proofs:
                    proofs.remove(proof)
                required = any(check.get('kind') == 'ping' and check['node'] == node and
                               check['address'] == probe.group(1) for check in session['template']['checks'])
                if required and 'Success rate is 100 percent' in output:
                    proofs.append(proof)
            elif tokens[0] not in ('show', 'enable', 'configure', 'end', 'exit', 'write'):
                # A later configuration change requires a fresh learner test.
                proofs.clear()
        except AgentError:
            close_channels(session)
            raise
        except Exception:
            close_channels(session)
            raise AgentError('device_unavailable', 503)
        finally:
            session['lock'].release()
        # Devices can echo hashed credentials in show run/start.
        return {'output': catalog.learner_output(output)}
    acquire(session, LOCK_WAIT)
    try:
        if session['state'] != 'running':
            raise AgentError('busy', 409)
        # Grade from the private immutable catalog snapshot, never from client output.
        return grade(session)
    except AgentError:
        raise
    except Exception:
        raise AgentError('device_unavailable', 503)
    finally:
        session['lock'].release()


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *_):
        pass

    def reply(self, status, value):
        payload = json.dumps(value).encode()
        self.send_response(status)
        self.send_header('Content-Type', 'application/json')
        self.send_header('Content-Length', str(len(payload)))
        self.end_headers()
        self.wfile.write(payload)

    def do_POST(self):
        if self.path != '/session' or not TOKEN or \
                not hmac.compare_digest(self.headers.get('Authorization', '').encode(), ('Bearer ' + TOKEN).encode()):
            self.reply(403, {'error': 'forbidden'})
            return
        try:
            length = int(self.headers.get('Content-Length', '0'))
            if not 0 < length <= 2048:
                raise AgentError('invalid_request', 400)
            try:
                data = json.loads(self.rfile.read(length))
            except ValueError:
                raise AgentError('invalid_request', 400)
            self.reply(200, handle(data))
        except AgentError as error:
            self.reply(error.status, {'error': error.code})
        except Exception:
            log('unexpected', traceback.format_exc(limit=2).splitlines()[-1][:200])
            self.reply(503, {'error': 'unavailable'})


def reap_once(now=None):
    now = now or time.time()
    with ALLOCATION:
        sessions = list(SESSIONS.values())
    for session in sessions:
        failed = session['state'] == 'error'
        if failed and not session['reserved'] and now - session.get('failed_at', now) > ERROR_RETENTION:
            purge(session)
            continue
        if session['expires'] > now and not (failed and session['reserved']):
            continue
        if not session['lock'].acquire(timeout=1):
            session['cancel'] = True
            continue
        try:
            release(session)
        except Exception:
            log('expiry cleanup will retry', session['id'][:8])
        finally:
            session['lock'].release()


def reap():
    while True:
        time.sleep(20)
        try:
            reap_once()
        except Exception:
            log('reaper error')


def restore():
    """Reload state after a restart. Interrupted deployments are torn down."""
    for state_file in ROOT.glob('*/state.json'):
        try:
            state = json.loads(state_file.read_text())
            if 'state' not in state:  # 1.91/1.92 format
                state['state'] = 'running' if state.get('running') else 'stopped'
                state['reserved'] = bool(state.get('running'))
            if 'template' not in state:
                state['template'] = catalog.load('vlan-connectivity', '1.0.0')
            session = {**{k: state[k] for k in ('id', 'slot', 'password', 'expires', 'state', 'reserved', 'network', 'template')},
                       'path': state_file.parent, 'channels': {}, 'lock': threading.RLock()}
        except Exception:
            log('unreadable state ignored', state_file.parent.name[:8])
            continue
        SESSIONS[session['id']] = session
        if session['state'] != 'running':
            try:
                release(session)
            except Exception:
                session.update(state='error', reserved=True, failed_at=time.time())
                log('interrupted session cleanup will retry', session['id'][:8])


if __name__ == '__main__':
    if len(TOKEN) < 32:
        raise SystemExit('Set a private NETWORK_LIVE_AGENT_TOKEN of at least 32 characters')
    os.umask(0o077)
    ROOT.mkdir(parents=True, exist_ok=True, mode=0o700)
    restore()
    threading.Thread(target=reap, daemon=True, name='reaper').start()
    ThreadingHTTPServer(('127.0.0.1', 5081), Handler).serve_forever()
