"""Run on the isolated lab host as the agent user. Creates and destroys only a new
session UUID; never touches other labs.

    python3 verify_real.py [template-version] --http   (default 1.1.0)

Use --http alongside the running service so allocation and cleanup have one owner.
Without it this is a standalone test; no other agent may manage the same subnet pool.
"""
import sys
import time
import json
import os
from pathlib import Path
from urllib.error import HTTPError
from urllib.request import Request, urlopen
from uuid import uuid4
import agent
import catalog

use_http = '--http' in sys.argv
args = [arg for arg in sys.argv[1:] if arg != '--http']
version = args[0] if args else '1.1.0'
template = catalog.load('vlan-connectivity', version)
id = str(uuid4())
token = ''
if use_http:
    token = os.environ.get('NETWORK_LIVE_AGENT_TOKEN', '')
    if not token:
        for line in Path('/srv/cranl/iol/pilot-agent.env').read_text().splitlines():
            if line.startswith('NETWORK_LIVE_AGENT_TOKEN='):
                token = line.split('=', 1)[1].strip().strip('"\'')
                break
    if len(token) < 32:
        raise SystemExit('Private agent token is unavailable')


def call(action, **data):
    if use_http:
        request = Request('http://127.0.0.1:5081/session',
                          data=json.dumps(dict(id=id, action=action, **data)).encode(),
                          headers={'Content-Type': 'application/json', 'Authorization': 'Bearer ' + token})
        try:
            with urlopen(request, timeout=50) as response:
                return json.load(response)
        except HTTPError as error:
            value = json.load(error)
            raise agent.AgentError(value.get('error', 'agent_error'), error.code) from None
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
    if not use_http:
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
