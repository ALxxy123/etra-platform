"""Private real-device acceptance test. Run one candidate at a time, not a load test."""
import json
from pathlib import Path
import sys
import time
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4
import catalog

SOLUTIONS = {
    'bootcamp-day1-link': {'r2': ['configure terminal', 'interface Ethernet0/1', 'ip address 10.250.1.2 255.255.255.0', 'no shutdown', 'end', 'write memory']},
    'bootcamp-day2-vlans': {'sw1': ['configure terminal', 'vlan 30', 'name MGMT', 'exit', 'interface Ethernet0/2', 'switchport access vlan 10', 'end', 'write memory']},
    'bootcamp-day3-trunk': {'sw2': ['configure terminal', 'interface Ethernet0/3', 'switchport trunk allowed vlan 10,20,30', 'end', 'write memory']},
    'bootcamp-day3-stp': {
        'sw1': ['configure terminal', 'spanning-tree vlan 10 priority 4096', 'end', 'write memory'],
        'sw3': ['configure terminal', 'spanning-tree vlan 10 priority 8192', 'end', 'write memory']},
    'bootcamp-day4-svis': {'sw1': ['configure terminal', 'ip routing', 'interface Vlan20', 'no shutdown', 'end', 'write memory']},
    'bootcamp-day5-ospf': {'core': ['configure terminal', 'router ospf 1', 'no network 10.255.2.0 0.0.0.3 area 1', 'network 10.255.2.0 0.0.0.3 area 0', 'end', 'write memory']},
    'bootcamp-final-campus': {
        'access': ['configure terminal', 'interface Ethernet0/1', 'switchport trunk allowed vlan 10,20,30', 'end', 'write memory'],
        'dist': ['configure terminal', 'interface Vlan10', 'no shutdown', 'end', 'write memory'],
        'core1': ['configure terminal', 'router ospf 1', 'no network 10.255.10.4 0.0.0.3 area 1', 'network 10.255.10.4 0.0.0.3 area 0', 'end', 'write memory']},
}


def run(template_id):
    versions = [path.stem.removeprefix(template_id + '--') for path in
                catalog.CATALOG.glob(template_id + '--*.json')]
    if not versions:
        raise SystemExit('Bootcamp candidate is not installed')
    version = max(versions, key=lambda value: tuple(int(part) for part in value.split('.')))
    template = catalog.load(template_id, version)
    if template_id not in SOLUTIONS or not template.get('requireLearnerPing'):
        raise SystemExit('Unknown bootcamp acceptance test')
    token = next(line.split('=', 1)[1].strip().strip('"\'') for line in
                 Path('/srv/cranl/iol/pilot-agent.env').read_text().splitlines()
                 if line.startswith('NETWORK_LIVE_AGENT_TOKEN='))
    id = str(uuid4())

    def call(action, **data):
        request = Request('http://127.0.0.1:5081/session',
                          data=json.dumps(dict(id=id, action=action, **data)).encode(),
                          headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token})
        try:
            with urlopen(request, timeout=50) as response:
                return json.load(response)
        except HTTPError as error:
            value = json.load(error)
            raise RuntimeError('Agent refused: ' + str(value.get('error', 'unknown'))) from None

    def wait():
        for _ in range(140):
            state = call('status')['state']
            if state == 'running':
                return
            if state in ('error', 'stopped'):
                raise RuntimeError('Candidate deployment failed: ' + state)
            time.sleep(3)
        raise RuntimeError('Candidate readiness timed out')

    started = False
    try:
        call('start', templateId=template['id'], templateVersion=template['version'], templateDigest=catalog.digest(template))
        started = True
        wait()
        assert not call('submit')['passed'], 'Initial challenge must not pass'
        for node, commands in SOLUTIONS[template_id].items():
            for command in commands:
                output = call('command', node=node, command=command)['output']
                # Detect actual CLI failures, without echoing config or secrets.
                if any(message in output for message in ('% Invalid', '% Incomplete', '% Ambiguous', '% Unrecognized')):
                    raise RuntimeError('Image rejected a required training command on ' + node)
        assert not call('submit')['passed'], 'Successful Machine must require learner ping'
        for check in template['checks']:
            if check['kind'] != 'ping':
                continue
            for _ in range(15):
                output = call('command', node=check['node'], command='ping ' + check['address'] + ' repeat 5')['output']
                if 'Success rate is 100 percent' in output:
                    break
                time.sleep(3)
            else:
                raise RuntimeError('Required learner ping failed on ' + check['node'])
        for _ in range(10):
            result = call('submit')
            if result['passed']:
                break
            time.sleep(3)
        else:
            raise RuntimeError('Solution or saved-state checks failed')
        assert 'Successful Machine' in result['output']
        print('PASS: ' + template_id + ' v' + version + ': unsolved baseline, required learner ping, saved solution, server grading', flush=True)
        call('reset')
        wait()
        assert not call('submit')['passed'], 'Reset must remove completion and learner ping proof'
        print('PASS: reset restores the unsolved challenge', flush=True)
    finally:
        if started:
            call('stop')
            print('CLEANUP: candidate session released', flush=True)


if __name__ == '__main__':
    if len(sys.argv) != 2:
        raise SystemExit('Usage: python3 verify_bootcamp.py <template-id>')
    run(sys.argv[1])
