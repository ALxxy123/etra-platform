"""Bootcamp catalog, capacity, and learner ping requirements."""
import copy
import json
import ipaddress
from pathlib import Path
import tempfile
import unittest
import test_agent
import agent
import catalog
from verify_bootcamp import SOLUTIONS
from install_bootcamp_catalog import limits


class BootcampTests(unittest.TestCase):
    setUp = test_agent.AgentTests.setUp
    tearDown = test_agent.AgentTests.tearDown
    start = test_agent.AgentTests.start

    def challenge(self):
        id = self.start()
        test_agent.wait_for(id, 'running')
        session = agent.SESSIONS[id]
        session['template'] = copy.deepcopy(session['template'])
        session['template']['requireLearnerPing'] = True
        session['template']['checks'] = [
            {'kind': 'output-contains', 'node': 'sw1', 'command': 'show startup-config', 'expected': ['saved-ok']},
            {'kind': 'ping', 'node': 'r1', 'address': '10.250.10.2'},
        ]
        agent.cli = lambda session, node, command, **kw: (
            'Success rate is 100 percent (5/5)' if command.startswith('ping ') else 'saved-ok')
        return id, session

    def command(self, id, text, node='r1'):
        return agent.handle({'id': id, 'action': 'command', 'node': node, 'command': text})

    def test_settings_and_server_ping_alone_do_not_pass(self):
        id, session = self.challenge()
        self.assertFalse(agent.grade(session)['passed'])
        self.command(id, 'ping 10.250.10.2', node='r2')
        self.assertFalse(agent.grade(session)['passed'])
        self.command(id, 'ping 10.250.10.1')
        self.assertFalse(agent.grade(session)['passed'])
        self.command(id, 'ping 10.250.10.2')
        self.assertTrue(agent.grade(session)['passed'])
        self.assertIn('Successful Machine', agent.grade(session)['output'])

    def test_current_connectivity_and_saved_settings_still_required(self):
        id, session = self.challenge()
        self.command(id, 'ping 10.250.10.2')
        agent.cli = lambda *a, **kw: 'saved-ok'  # current ping is no longer successful
        self.assertFalse(agent.grade(session)['passed'])
        agent.cli = lambda *a, **kw: 'Success rate is 100 percent (5/5)'  # saved config is wrong
        self.assertFalse(agent.grade(session)['passed'])

    def test_changes_failed_ping_and_reset_invalidate_proof(self):
        id, session = self.challenge()
        self.command(id, 'ping 10.250.10.2')
        self.command(id, 'write memory')
        self.assertTrue(agent.grade(session)['passed'])
        self.command(id, 'no shutdown')
        self.assertFalse(agent.grade(session)['passed'])
        self.command(id, 'ping 10.250.10.2')
        self.command(id, 'ping 10.250.10.2 repeat 5')
        saved_cli = agent.cli
        agent.cli = lambda *a, **kw: 'Success rate is 0 percent (0/5)'
        self.command(id, 'ping 10.250.10.2')
        agent.cli = saved_cli
        self.assertFalse(agent.grade(session)['passed'])
        self.command(id, 'ping 10.250.10.2')
        agent.handle({'id': id, 'action': 'reset'})
        test_agent.wait_for(id, 'running')
        self.assertFalse(agent.grade(session)['passed'])

    def test_ten_device_cap_counts_devices_not_students(self):
        agent.MAX_SESSIONS, agent.MAX_NODES = 10, 10
        for _ in range(3):
            id = self.start()  # 3 devices each, 9 total
            test_agent.wait_for(id, 'running')
        with self.assertRaises(agent.AgentError) as caught:
            self.start()  # would allocate 12 devices
        self.assertEqual(caught.exception.code, 'capacity')
        self.assertEqual(sum(len(s['template']['nodes']) for s in agent.SESSIONS.values()), 9)

    def test_every_draft_validates_and_requires_manual_ping(self):
        files = list((Path(__file__).parent / 'catalog-drafts').glob('*.json'))
        self.assertEqual(len(files), 7)
        for path in files:
            value = catalog.validate(json.loads(path.read_text(encoding='utf-8')))
            self.assertTrue(value['requireLearnerPing'], path.name)
            self.assertLessEqual(len(value['nodes']), 4)
            for check in value['checks']:
                if check['kind'] == 'ping':
                    self.assertTrue(catalog.command_allowed(value, 'ping ' + check['address']), path.name)
            self.assertFalse(catalog.command_allowed(value, 'show version'))
            self.assertNotIn('checks', catalog.public(value))
            self.assertNotIn('requireLearnerPing', catalog.public(value))
            for node, commands in SOLUTIONS[value['id']].items():
                self.assertIn(node, [item['id'] for item in value['nodes']])
                for command in commands:
                    self.assertTrue(catalog.command_allowed(value, command), (path.name, command))

    def test_limits_update_preserves_private_settings(self):
        text = '# existing\nNETWORK_LIVE_AGENT_TOKEN=private-placeholder\nNETWORK_LIVE_MAX_NODES=6\nNETWORK_LIVE_MAX_SESSIONS=2\nOTHER=value\n'
        changed = limits(text)
        self.assertIn('NETWORK_LIVE_AGENT_TOKEN=private-placeholder\n', changed)
        self.assertIn('OTHER=value\n', changed)
        self.assertIn('NETWORK_LIVE_MAX_NODES=10\n', changed)
        self.assertIn('NETWORK_LIVE_MAX_SESSIONS=10\n', changed)
        self.assertEqual(limits(changed), changed)

    def test_limits_update_never_lowers_operator_capacity(self):
        changed = limits('NETWORK_LIVE_MAX_NODES=24\nNETWORK_LIVE_MAX_SESSIONS="8"\n')
        self.assertIn('NETWORK_LIVE_MAX_NODES=24\n', changed)
        self.assertIn('NETWORK_LIVE_MAX_SESSIONS=10\n', changed)
        self.assertEqual(changed.count('NETWORK_LIVE_MAX_NODES='), 1)

    def test_final_endpoint_routes_do_not_replace_management(self):
        path = next((Path(__file__).parent / 'catalog-drafts').glob('bootcamp-final-campus--*.json'))
        value = json.loads(path.read_text(encoding='utf-8'))
        endpoint = next(n for n in value['nodes'] if n['id'] == 'access')
        self.assertNotIn('ip default-gateway', endpoint['startup'])
        self.assertNotIn('no ip routing', endpoint['startup'])
        for line in endpoint['startup'].splitlines():
            if line.startswith('ip route '):
                parts = line.split()
                route = ipaddress.ip_network(parts[2] + '/' + parts[3])
                self.assertFalse(route.overlaps(ipaddress.ip_network('172.30.0.0/16')))
                self.assertFalse(route.overlaps(ipaddress.ip_network('10.0.0.0/24')))
                self.assertFalse(catalog.command_allowed(value, line))
        self.assertFalse(catalog.command_allowed(value, 'no ip routing'))

    def test_only_newest_bootcamp_is_offered_but_old_pins_still_load(self):
        original = catalog.CATALOG
        try:
            with tempfile.TemporaryDirectory() as directory:
                catalog.CATALOG = Path(directory)
                source = json.loads((Path(__file__).parent / 'catalog/vlan-connectivity--1.0.0.json').read_text(encoding='utf-8'))
                for id in ('bootcamp-example', 'vlan-connectivity'):
                    for version in ('1.0.0', '1.0.1'):
                        value = {**source, 'id': id, 'version': version}
                        (catalog.CATALOG / (id + '--' + version + '.json')).write_text(json.dumps(value), encoding='utf-8')
                entries = catalog.listing()
                self.assertEqual(len(entries), 3)
                self.assertEqual([v['version'] for v in entries if v['id'] == 'bootcamp-example'], ['1.0.1'])
                self.assertEqual(catalog.load('bootcamp-example', '1.0.0')['version'], '1.0.0')
        finally:
            catalog.CATALOG = original

    def test_vlan_check_uses_identity_and_status(self):
        _, session = self.challenge()
        session['template']['requireLearnerPing'] = False
        session['template']['checks'] = [{'kind': 'vlan-exists', 'node': 'sw1', 'vlan': 30, 'name': 'MGMT'}]
        for text, expected in [('30   MGMT   active', True), ('30 OTHER active', False),
                               ('130 MGMT active', False), ('30 MGMT suspended', False)]:
            agent.cli = lambda *a, text=text, **kw: text
            self.assertEqual(agent.grade(session)['passed'], expected)

    def test_saved_defaults_and_shutdown_are_distinguished(self):
        _, session = self.challenge()
        session['template']['requireLearnerPing'] = False
        session['template']['checks'] = [{'kind': 'saved-ip-routing', 'node': 'sw1'},
                                        {'kind': 'saved-interface-up', 'node': 'sw1', 'interface': 'Vlan20'}]
        good = 'version 17.12\ninterface Vlan20\n ip address 10.10.20.1 255.255.255.0\n!\nend\n'
        for config, expected in [(good, True), (good.replace('version 17.12', 'version 17.12\nno ip routing'), False),
                                  (good.replace(' ip address', ' shutdown\n ip address'), False),
                                  ('%Error opening startup-config', False)]:
            agent.cli = lambda *a, config=config, **kw: config
            self.assertEqual(agent.grade(session)['passed'], expected)


if __name__ == '__main__':
    unittest.main()
