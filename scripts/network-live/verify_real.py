"""Run on the isolated lab host as the agent user. Creates and destroys only a new
session UUID; never touches other labs.

    python3 verify_real.py [template-version]   (default 1.1.0)
"""
import sys
import time
from uuid import uuid4
import agent
import catalog

version = sys.argv[1] if len(sys.argv) > 1 else '1.1.0'
template = catalog.load('vlan-connectivity', version)
id = str(uuid4())


def call(action, **data):
    return agent.handle(dict(id=id, action=action, **data))


def wait_running(limit=420):
    deadline = time.monotonic() + limit
    while time.monotonic() < deadline:
        state = call('status')['state']
        if state == 'running':
            return
        if state in ('error', 'stopped'):
            raise AssertionError('Deployment failed: ' + state)
        time.sleep(3)
    raise AssertionError('Deployment did not finish in time')


try:
    agent.ROOT.mkdir(parents=True, exist_ok=True)
    assert call('start', templateId=template['id'], templateVersion=version, templateDigest=catalog.digest(template))['state'] == 'starting'
    wait_running()
    for node in [n['id'] for n in template['nodes']]:
        output = call('command', node=node, command='show ip interface brief')['output']
        assert 'Interface' in output, node
    assert not call('submit')['passed'], 'The initial exercise must be unsolved'
    for refused in ('show version', 'sh ver', 'show hardware', 'reload', 'relo', 'int e0/0', 'write erase'):
        try:
            call('command', node='sw1', command=refused)
            raise AssertionError('Refused command was accepted: ' + refused)
        except agent.AgentError as error:
            assert error.code == 'unsupported_command'
    for command in ('configure terminal', 'interface Ethernet0/2', 'switchport access vlan 10', 'end', 'write memory'):
        call('command', node='sw1', command=command)
    for _ in range(8):
        if call('submit')['passed']:
            break
        time.sleep(5)
    else:
        raise AssertionError('Correct VLAN solution did not pass')
    print('PASS: real CLI, refused commands, unsolved baseline, solution and grading', flush=True)
    assert call('reset')['state'] == 'starting'
    wait_running()
    assert not call('submit')['passed'], 'Reset must restore the unsolved state'
    print('PASS: asynchronous reset returns to the unsolved baseline', flush=True)
finally:
    call('stop')
    print('CLEANUP: session devices, bridge and private folder removed', flush=True)
