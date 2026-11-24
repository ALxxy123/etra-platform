"""Private read-only check diagnostics: print pass/fail, never configs or credentials."""
import copy
import json
from pathlib import Path
import sys
import agent


def main():
    for path in agent.ROOT.glob('*/state.json'):
        state = json.loads(path.read_text())
        if state['template']['id'] != sys.argv[1] or state.get('state') != 'running':
            continue
        session = {**state, 'path': path.parent, 'channels': {}}
        template = copy.deepcopy(state['template'])
        if '--routes' in sys.argv:
            for node in template['nodes']:
                print('DEVICE', node['id'], flush=True)
                print(agent.cli(session, node['id'], 'show ip route', fresh=True), flush=True)
            continue
        if '--vlans' in sys.argv:
            for node in template['nodes']:
                if node['role'] == 'L2':
                    print(agent.cli(session, node['id'], 'show vlan brief', fresh=True), flush=True)
            continue
        for index, check in enumerate(template['checks']):
            session['template'] = {**template, 'checks': [check], 'requireLearnerPing': False}
            try:
                result = agent.grade(session)
                print(index + 1, check['kind'], check['node'], 'PASS' if result['passed'] else 'FAIL', flush=True)
            except Exception as error:
                print(index + 1, check['kind'], type(error).__name__, flush=True)
        agent.close_channels(session)


if __name__ == '__main__':
    if len(sys.argv) not in (2, 3):
        raise SystemExit('Usage: diagnose_bootcamp.py <template-id>')
    main()
