"""Lifecycle, capacity and safety tests for the lab worker with a stubbed device layer."""
import json
import os
from pathlib import Path
import sys
import tempfile
import threading
import time
import types
import unittest
import urllib.error
import urllib.request
from http.server import ThreadingHTTPServer
from uuid import uuid4

sys.modules.setdefault('paramiko', types.SimpleNamespace(SSHClient=None, AutoAddPolicy=None))
os.environ['NETWORK_LIVE_CATALOG'] = str(Path(__file__).parent / 'catalog')
import agent  # noqa: E402

TEMPLATE = {'templateId': 'vlan-connectivity', 'templateVersion': '1.1.0'}


def wait_for(id, *states, timeout=5):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        value = agent.handle({'id': id, 'action': 'status'})
        if value['state'] in states:
            return value
        time.sleep(.02)
    raise AssertionError(f'{id} never reached {states}')


class FakeChannel:
    def __init__(self, replies):
        self.replies, self.sent, self.closed = list(replies), [], False

    def recv_ready(self):
        return bool(self.replies)

    def recv(self, _):
        return self.replies.pop(0).encode()

    def send(self, value):
        self.sent.append(value)


class AgentTests(unittest.TestCase):
    def setUp(self):
        self.directory = tempfile.TemporaryDirectory()
        agent.ROOT = Path(self.directory.name)
        agent.catalog.CATALOG = Path(__file__).parent / 'catalog'
        agent.SESSIONS.clear()
        agent.MAX_SESSIONS, agent.MAX_NODES = 2, 6
        self.calls = []
        self.original = (agent.shell, agent.deploy, agent.cli)
        agent.shell = lambda args, **_: self.calls.append(args) or ''

        def fake_deploy(session):
            session['path'].mkdir(parents=True, exist_ok=True)
            agent.persist(session)
        agent.deploy = fake_deploy
        agent.cli = lambda session, node, command, **_: f'{node}#{command}\n{node}#'

    def tearDown(self):
        # Deploy workers are asynchronous; finish them before removing temp state
        # and restoring the real device functions (especially on Windows).
        for thread in threading.enumerate():
            if thread.name.startswith('deploy-'):
                thread.join(timeout=3)
        agent.shell, agent.deploy, agent.cli = self.original
        agent.SESSIONS.clear()
        self.directory.cleanup()

    def start(self):
        id = str(uuid4())
        self.assertEqual(agent.handle({'id': id, 'action': 'start', **TEMPLATE})['state'], 'starting')
        return id

    def test_start_is_asynchronous_and_reaches_running(self):
        id = self.start()
        value = wait_for(id, 'running')
        self.assertGreater(value['expiresAt'], time.time())
        self.assertIn('sw1#show vlan brief', agent.handle({'id': id, 'action': 'command', 'node': 'sw1', 'command': 'show vlan brief'})['output'])

    def test_capacity_is_a_distinct_refusal(self):
        self.start(), self.start()
        with self.assertRaises(agent.AgentError) as caught:
            self.start()
        self.assertEqual((caught.exception.code, caught.exception.status), ('capacity', 429))

    def test_commands_wait_for_the_deployment(self):
        gate = threading.Event()
        agent.deploy = lambda session: gate.wait(2)
        id = self.start()
        with self.assertRaises(agent.AgentError) as caught:
            agent.handle({'id': id, 'action': 'command', 'node': 'sw1', 'command': 'show vlan brief'})
        self.assertEqual(caught.exception.code, 'busy')
        gate.set()
        wait_for(id, 'running')

    def test_abbreviated_and_management_commands_are_refused(self):
        id = self.start()
        wait_for(id, 'running')
        for command in ('show version', 'sh ver', 'show hardware', 'relo', 'int e0/0', 'show interfaces Et 0/0', 'write erase', 'enable secret x', 'show version; bash'):
            with self.assertRaises(agent.AgentError) as caught:
                agent.handle({'id': id, 'action': 'command', 'node': 'sw1', 'command': command})
            self.assertEqual(caught.exception.code, 'unsupported_command', command)

    def test_configuration_output_hides_version_and_secrets(self):
        id = self.start()
        wait_for(id, 'running')
        agent.cli = lambda *args, **kwargs: 'version 17.12\nusername pilot secret HASH\ninterface Ethernet0/1'
        output = agent.handle({'id': id, 'action': 'command', 'node': 'sw1', 'command': 'show running-config'})['output']
        self.assertNotIn('17.12', output)
        self.assertNotIn('HASH', output)
        self.assertIn('interface Ethernet0/1', output)

    def test_session_password_fits_router_limit(self):
        self.assertLessEqual(len(agent.new_session(str(uuid4()), {})['password']), 25)

    def test_stop_releases_capacity_and_deletes_private_state(self):
        id = self.start()
        wait_for(id, 'running')
        folder = agent.ROOT / id
        self.assertTrue((folder / 'state.json').exists())
        self.assertEqual(agent.handle({'id': id, 'action': 'stop'})['state'], 'stopped')
        self.assertFalse(folder.exists())
        self.assertNotIn(id, agent.SESSIONS)
        self.assertEqual(agent.handle({'id': id, 'action': 'status'})['state'], 'stopped')
        self.start(), self.start()  # both slots are free again

    def test_stop_during_deployment_cancels_it(self):
        gate = threading.Event()
        agent.deploy = lambda session: gate.wait(2)
        id = self.start()
        time.sleep(.05)
        self.assertEqual(agent.handle({'id': id, 'action': 'stop'})['state'], 'stopped')
        gate.set()
        deadline = time.monotonic() + 3
        while id in agent.SESSIONS and time.monotonic() < deadline:
            time.sleep(.02)
        self.assertNotIn(id, agent.SESSIONS)

    def test_failed_deployment_reports_error_then_is_purged(self):
        def broken(session):
            session['path'].mkdir(parents=True, exist_ok=True)
            raise RuntimeError('boom')
        agent.deploy = broken
        id = self.start()
        wait_for(id, 'error')
        self.assertFalse(agent.SESSIONS[id]['reserved'])
        agent.reap_once(time.time() + agent.ERROR_RETENTION + 1)
        self.assertNotIn(id, agent.SESSIONS)
        self.assertFalse((agent.ROOT / id).exists())

    def test_reset_is_asynchronous(self):
        id = self.start()
        wait_for(id, 'running')
        agent.reset_devices = agent.deploy
        self.assertEqual(agent.handle({'id': id, 'action': 'reset'})['state'], 'starting')
        wait_for(id, 'running')

    def test_expired_sessions_are_refused_and_reaped(self):
        id = self.start()
        wait_for(id, 'running')
        agent.SESSIONS[id]['expires'] = time.time() - 1
        with self.assertRaises(agent.AgentError) as caught:
            agent.handle({'id': id, 'action': 'submit'})
        self.assertEqual((caught.exception.code, caught.exception.status), ('expired', 410))
        agent.reap_once()
        self.assertNotIn(id, agent.SESSIONS)

    def test_interrupted_deployment_is_cleaned_after_restart(self):
        id = str(uuid4())
        folder = agent.ROOT / id
        folder.mkdir()
        (folder / 'state.json').write_text(json.dumps({'id': id, 'slot': 100, 'password': 'x', 'expires': time.time() + 60,
                                                       'state': 'starting', 'reserved': True, 'network': 'n',
                                                       'template': {'nodes': []}}))
        agent.restore()
        self.assertNotIn(id, agent.SESSIONS)
        self.assertFalse(folder.exists())

    def test_interactive_confirmation_is_never_answered_for_learners(self):
        channel = FakeChannel(['Destination filename [startup-config]? [confirm]'])
        with self.assertRaises(agent.AgentError):
            agent.cli_read(channel, timeout=1)
        self.assertEqual(channel.sent, ['\x03'])
        bootstrap = FakeChannel(['Do you want to continue? [confirm]', 'sw1(config)#'])
        self.assertTrue(agent.cli_read(bootstrap, timeout=1, confirm=True).endswith('#'))

    def test_http_contract(self):
        agent.TOKEN = 't' * 40
        server = ThreadingHTTPServer(('127.0.0.1', 0), agent.Handler)
        threading.Thread(target=server.serve_forever, daemon=True).start()
        url = f'http://127.0.0.1:{server.server_address[1]}/session'

        def post(body, token=agent.TOKEN):
            request = urllib.request.Request(url, json.dumps(body).encode(), {'Authorization': 'Bearer ' + token, 'Content-Type': 'application/json'})
            try:
                with urllib.request.urlopen(request) as response:
                    return response.status, json.loads(response.read())
            except urllib.error.HTTPError as error:
                return error.code, json.loads(error.read())
        try:
            self.assertEqual(post({'action': 'health'}, token='wrong')[0], 403)
            self.assertEqual(post({'action': 'health'}), (200, {'state': 'ready', 'protocol': 3}))
            self.assertEqual(post({'id': str(uuid4()), 'action': 'command', 'node': 'sw1', 'command': 'show version'}), (404, {'error': 'missing'}))
            self.assertEqual(post({'id': 'not-a-uuid', 'action': 'status'}), (400, {'error': 'invalid_request'}))
        finally:
            server.shutdown()
            server.server_close()


if __name__ == '__main__':
    unittest.main()
