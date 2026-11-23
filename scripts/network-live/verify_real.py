"""Run on the isolated lab host. Creates and destroys only a new pilot UUID."""
from uuid import uuid4
import time
from agent import handle

id = str(uuid4())
def call(action, **data):
    return handle(dict(id=id, action=action, **data))

try:
    call('start')
    for node in ('r1', 'r2', 'sw1'):
        assert 'Version 17.12.1' in call('command', node=node, command='show version')['output']
    assert not call('submit')['passed'], 'The initial exercise must be unsolved'
    try:
        call('command', node='sw1', command='reload')
        raise AssertionError('Unsupported command was accepted')
    except ValueError:
        pass
    for command in ('configure terminal', 'interface Ethernet0/2', 'switchport access vlan 10', 'end', 'write memory'):
        call('command', node='sw1', command=command)
    for _ in range(8):
        if call('submit')['passed']:
            break
        time.sleep(5)
    else:
        raise AssertionError('Correct VLAN solution did not pass')
    print('PASS: real CLI, unsolved baseline, solution and server-side grading', flush=True)
    call('reset')
    assert not call('submit')['passed'], 'Reset must restore the unsolved state'
    print('PASS: reset returns to unsolved baseline', flush=True)
finally:
    call('stop')
    print('CLEANUP: pilot devices stopped; original iol-first lab untouched', flush=True)
