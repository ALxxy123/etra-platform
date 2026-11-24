import copy
import json
from pathlib import Path
import tempfile
import unittest
import catalog

SOURCE = json.loads((Path(__file__).parent / 'catalog/vlan-connectivity--1.0.0.json').read_text())

class CatalogTests(unittest.TestCase):
    def test_default(self):
        self.assertEqual(len(catalog.validate(copy.deepcopy(SOURCE))['nodes']), 3)

    def test_public_boundary(self):
        public = catalog.public(SOURCE)
        self.assertNotIn('checks', public)
        self.assertNotIn('commands', public)
        self.assertNotIn('startup', public['nodes'][0])
        self.assertEqual(len(public['digest']), 64)

    def test_management_port_rejected(self):
        value = copy.deepcopy(SOURCE)
        value['links'][0][0] = 'r1:Ethernet0/0'
        with self.assertRaises(ValueError): catalog.validate(value)

    def test_duplicate_port_rejected(self):
        value = copy.deepcopy(SOURCE)
        value['links'].append(value['links'][0])
        with self.assertRaises(ValueError): catalog.validate(value)

    def test_arbitrary_image_role_rejected(self):
        value = copy.deepcopy(SOURCE)
        value['nodes'][0]['role'] = 'host'
        with self.assertRaises(ValueError): catalog.validate(value)

    def test_unknown_grading_node_rejected(self):
        value = copy.deepcopy(SOURCE)
        value['checks'][0]['node'] = 'notfound'
        with self.assertRaises(ValueError): catalog.validate(value)

    def test_command_boundary(self):
        for command in ['tclsh', 'show version\nreload', 'interface Ethernet0/0', 'copy startup-config http://example.com', 'show version; bash']:
            self.assertFalse(catalog.command_allowed(SOURCE, command))
        self.assertTrue(catalog.command_allowed(SOURCE, 'switchport access vlan 10'))

    def test_ios_abbreviations_cannot_reach_risky_commands(self):
        # IOS runs any unambiguous prefix, so the policy compares prefixes too.
        for command in ['relo', 'rel', 'cop run start', 'del flash', 'int e0/0', 'int Et 0/0', 'show interfaces e0/0',
                        'write erase', 'enable secret x', 'usern x', 'line vty 0 4', 'tcl', 'event manager applet x', 'conf t']:
            self.assertTrue(catalog.command_risky(command) or not catalog.command_allowed(SOURCE, command), command)
            self.assertFalse(catalog.command_allowed(SOURCE, command), command)
        for command in ['show ip interface brief', 'show running-config', 'write memory', 'configure terminal', 'show spanning-tree vlan 10',
                        'ping 10.250.10.2 repeat 5', 'name SALES', 'interface Ethernet0/2', 'no shutdown']:
            self.assertFalse(catalog.command_risky(command), command)

    def test_version_is_blocked_even_by_existing_catalogs(self):
        for command in ['show version', 'SHOW VERSION', 'sh ver', 's v', 'show hardware', 'show tech-support']:
            self.assertFalse(catalog.command_allowed(SOURCE, command), command)
        output = catalog.learner_output('version 17.12\nCisco IOS Software, Version 17.12.1\nusername pilot secret HASH\ninterface Ethernet0/1\n switchport access vlan 10')
        self.assertNotIn('17.12', output)
        self.assertNotIn('HASH', output)
        self.assertIn('switchport access vlan 10', output)

    def test_wildcard_command_patterns_rejected(self):
        for pattern in ['show .*', 'interface \\S+', 'vlan \\w+', 'name [^ ]{1,5}', 'ping 10.250.10.1', 'show version+']:
            value = copy.deepcopy(SOURCE)
            value['commands'] = [pattern]
            with self.assertRaises(ValueError, msg=pattern): catalog.validate(value)

    def test_startup_cannot_change_login_or_management(self):
        for line in ['line vty 0 4', 'ip ssh version 1', 'enable secret x', 'event manager applet x', 'alias exec r reload', 'crypto key zeroize']:
            value = copy.deepcopy(SOURCE)
            value['nodes'][0]['startup'] += line + '\n'
            with self.assertRaises(ValueError, msg=line): catalog.validate(value)

    def test_branded_version_and_hints(self):
        branded = json.loads((Path(__file__).parent / 'catalog/vlan-connectivity--1.1.0.json').read_text())
        public = catalog.public(catalog.validate(branded))
        self.assertIn('ETRA', branded['nodes'][2]['startup'])
        self.assertIn('write memory', public['hints'])
        self.assertNotIn('commands', public)
        value = copy.deepcopy(branded)
        value['hints'] = ['reload']
        with self.assertRaises(ValueError): catalog.validate(value)

    def test_seed_version_is_unchanged(self):
        # Labs created by 1.92.0 pinned this digest; the file must never be edited in place.
        self.assertEqual(catalog.digest(SOURCE), 'afcd9b2398f1640ef343fd6d1fb683a043d95786d0520683be83b40abb97896c')

    def test_versions_and_fingerprint(self):
        original = catalog.CATALOG
        try:
            with tempfile.TemporaryDirectory() as directory:
                catalog.CATALOG = Path(directory)
                path = catalog.CATALOG / 'vlan-connectivity--1.0.0.json'
                path.write_text(json.dumps(SOURCE))
                expected = catalog.digest(SOURCE)
                self.assertEqual(catalog.load(SOURCE['id'], SOURCE['version'], expected), SOURCE)
                changed = copy.deepcopy(SOURCE)
                changed['description'] += ' changed'
                path.write_text(json.dumps(changed))
                with self.assertRaises(ValueError): catalog.load(SOURCE['id'], SOURCE['version'], expected)
                changed['version'] = '1.0.1'
                (catalog.CATALOG / 'vlan-connectivity--1.0.1.json').write_text(json.dumps(changed))
                self.assertEqual(len(catalog.listing()), 2)
        finally:
            catalog.CATALOG = original

if __name__ == '__main__': unittest.main()
