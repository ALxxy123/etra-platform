"""Run once as administrator on the lab VPS. Never prints private credentials.

    python3 install_platform_access.py --public-host <lab host name or address>

The public host is an argument so no infrastructure address lives in Git.
"""
import argparse
import base64
import hashlib
import os
from pathlib import Path
import pwd
import subprocess

parser = argparse.ArgumentParser()
parser.add_argument('--public-host', required=True, help='Host name or address the platform API connects to')
parser.add_argument('--ssh-port', default='22')
args = parser.parse_args()
USER = 'etra-network'
HOME = Path('/var/lib/etra-network')
ROOT = Path('/srv/cranl/iol')
KEY = ROOT / 'platform-ssh-key'
def run(args):
    subprocess.run(args, check=True, stdout=subprocess.DEVNULL)

os.umask(0o077)
try:
    account = pwd.getpwnam(USER)
    if account.pw_dir != str(HOME) or account.pw_shell != '/usr/sbin/nologin':
        raise SystemExit('Existing account differs; no settings changed')
except KeyError:
    run(['useradd', '--system', '--create-home', '--home-dir', str(HOME), '--shell', '/usr/sbin/nologin', USER])
    account = pwd.getpwnam(USER)
if not KEY.exists():
    run(['ssh-keygen', '-q', '-t', 'ed25519', '-N', '', '-f', str(KEY), '-C', 'etra-platform-agent-only'])
KEY.chmod(0o600)
ssh_dir = HOME / '.ssh'
ssh_dir.mkdir(mode=0o700, exist_ok=True)
authorized = ssh_dir / 'authorized_keys'
key_line = 'restrict,port-forwarding,permitopen="127.0.0.1:5081" ' + Path(str(KEY) + '.pub').read_text().strip() + '\n'
if authorized.exists() and authorized.read_text() != key_line:
    raise SystemExit('Existing authorized keys differ; refusing to overwrite')
authorized.write_text(key_line)
authorized.chmod(0o600)
for path in (HOME, ssh_dir, authorized):
    os.chown(path, account.pw_uid, account.pw_gid)
config = Path('/etc/ssh/sshd_config.d/70-etra-network.conf')
content = '''Match User etra-network
    AuthenticationMethods publickey
    PasswordAuthentication no
    KbdInteractiveAuthentication no
    AllowTcpForwarding local
    PermitOpen 127.0.0.1:5081
    AllowAgentForwarding no
    X11Forwarding no
    PermitTTY no
    MaxSessions 0
Match all
'''
if config.exists() and config.read_text() != content:
    raise SystemExit('Existing SSH restriction differs; refusing to overwrite')
config.write_text(content)
config.chmod(0o644)
run(['/usr/sbin/sshd', '-t'])
run(['systemctl', 'reload', 'ssh'])
token = next(line.partition('=')[2] for line in (ROOT / 'pilot-agent.env').read_text().splitlines() if line.startswith('NETWORK_LIVE_AGENT_TOKEN='))
host_key = Path('/etc/ssh/ssh_host_ed25519_key.pub').read_text().split()[1]
fingerprint = 'SHA256:' + base64.b64encode(hashlib.sha256(base64.b64decode(host_key)).digest()).decode().rstrip('=')
settings = {
    'NETWORK_LIVE_ENABLED': 'true', 'NETWORK_LIVE_AGENT_URL': 'http://127.0.0.1:5081',
    'NETWORK_LIVE_AGENT_TOKEN': token, 'NETWORK_LIVE_SSH_HOST': args.public_host,
    'NETWORK_LIVE_SSH_PORT': args.ssh_port, 'NETWORK_LIVE_SSH_USER': USER,
    'NETWORK_LIVE_SSH_PRIVATE_KEY_B64': base64.b64encode(KEY.read_bytes()).decode(),
    'NETWORK_LIVE_SSH_HOST_KEY': fingerprint,
}
destination = ROOT / 'platform-connection.env'
destination.write_text(''.join(f'{key}={value}\n' for key, value in settings.items()))
destination.chmod(0o600)
print('Restricted forwarding account ready; credentials saved privately at ' + str(destination))
print('Host fingerprint: ' + fingerprint)
