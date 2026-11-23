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
