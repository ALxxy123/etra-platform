"""Install the reviewed 1.93.1 worker files, preserving private runtime data."""
from datetime import datetime, timezone
import hashlib
import os
from pathlib import Path
import shutil
import subprocess


def main():
    if os.geteuid() != 0:
        raise SystemExit('Run as the lab VPS administrator')
    source = Path(__file__).resolve().parent
    destination = Path('/srv/cranl/iol/pilot-code')
    files = ('agent.py', 'catalog.py', 'verify_real.py')
    for name in files:
        if not (destination / name).is_file():
            raise SystemExit('STOP: expected installed worker files are missing')
        compile((source / name).read_text(encoding='utf-8'), name, 'exec')
    agent_text = (source / 'agent.py').read_text(encoding='utf-8')
    if "'password': secrets.token_hex(12)" not in agent_text or 'catalog.learner_output(output)' not in agent_text:
        raise SystemExit('STOP: unexpected update package')
    stamp = datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ')
    backup = Path('/srv/cranl/iol/backups') / ('command-policy-' + stamp)
    backup.mkdir(parents=True, mode=0o700)
    for name in files:
        shutil.copy2(destination / name, backup / name)
    print('BACKUP:', backup, flush=True)
    staged = []
    for name in files:
        temporary = destination / (name + '.policy-update.tmp')
        with temporary.open('xb') as output:
            os.chmod(temporary, 0o600)
            output.write((source / name).read_bytes())
        staged.append((name, temporary))
    subprocess.run(['systemctl', 'stop', 'etra-network-agent.service'], check=True)
    try:
        for name, temporary in staged:
            os.replace(temporary, destination / name)
        for stem in ('agent', 'catalog', 'verify_real'):
            for cached in (destination / '__pycache__').glob(stem + '.*.pyc'):
                cached.unlink()
        subprocess.run(['systemctl', 'start', 'etra-network-agent.service'], check=True)
        subprocess.run(['systemctl', 'is-active', '--quiet', 'etra-network-agent.service'], check=True)
        for name in files:
            assert hashlib.sha256((source / name).read_bytes()).digest() == hashlib.sha256((destination / name).read_bytes()).digest()
    except Exception:
        print('UPDATE FAILED: restoring previous worker files', flush=True)
        for name in files:
            shutil.copy2(backup / name, destination / name)
        for stem in ('agent', 'catalog', 'verify_real'):
            for cached in (destination / '__pycache__').glob(stem + '.*.pyc'):
                cached.unlink()
        subprocess.run(['systemctl', 'restart', 'etra-network-agent.service'], check=False)
        raise
    print('PASS: command policy installed; service active; private keys and catalog unchanged')
    print('NEXT: run the real-device verifier and check the platform preview')


if __name__ == '__main__':
    main()
