"""Install bootcamp candidates and the ten-device cap, without publishing labs."""
from datetime import datetime, timezone
import os
from pathlib import Path
import shutil
import subprocess
import json
import catalog


def limits(text):
    """Raise capacity to the ten-device baseline; keep any higher value an operator chose."""
    values = {'NETWORK_LIVE_MAX_NODES': 10, 'NETWORK_LIVE_MAX_SESSIONS': 10}
    result = []
    for line in text.splitlines():
        name, _, current = line.partition('=')
        name = name.strip()
        if name in values:
            try:
                values[name] = max(values[name], int(current.strip().strip('"\'')))
            except ValueError:
                pass
            continue
        result.append(line)
    return '\n'.join(result + [name + '=' + str(value) for name, value in values.items()]) + '\n'


def main():
    if os.geteuid() != 0:
        raise SystemExit('Run as the lab VPS administrator')
    source = Path(__file__).resolve().parent
    base = Path('/srv/cranl/iol')
    destination = base / 'pilot-code'
    env = base / 'pilot-agent.env'
    if not env.is_file() or not (destination / 'agent.py').is_file():
        raise SystemExit('STOP: expected private worker installation is missing')
    running = subprocess.check_output(['docker', 'ps', '--format', '{{.Names}}'], text=True)
    if any(name.startswith('clab-pilot-') for name in running.splitlines()):
        raise SystemExit('STOP: close active pilot sessions from the platform before updating')
    files = ('agent.py', 'catalog.py', 'verify_real.py', 'verify_bootcamp.py')
    for name in files:
        compile((source / name).read_text(encoding='utf-8'), name, 'exec')
    candidates = sorted((source / 'catalog-drafts').glob('*.json'))
    if len(candidates) != 7:
        raise SystemExit('STOP: bootcamp candidate package is incomplete')
    target_catalog = Path('/srv/cranl/iol/catalog')
    for candidate in candidates:
        value = catalog.validate(json.loads(candidate.read_text(encoding='utf-8')))
        if candidate.name != value['id'] + '--' + value['version'] + '.json':
            raise SystemExit('STOP: invalid candidate filename')
        target = target_catalog / candidate.name
        if target.exists() and catalog.digest(json.loads(target.read_text(encoding='utf-8-sig'))) != catalog.digest(value):
            raise SystemExit('STOP: candidate version already exists with a different digest')
    backup = base / 'backups' / ('bootcamp-' + datetime.now(timezone.utc).strftime('%Y%m%dT%H%M%S%fZ'))
    backup.mkdir(parents=True, mode=0o700)
    shutil.copy2(env, backup / env.name)
    previous = [name for name in files if (destination / name).exists()]
    for name in previous:
        shutil.copy2(destination / name, backup / name)
    print('BACKUP:', backup, flush=True)
    added = []
    subprocess.run(['systemctl', 'stop', 'etra-network-agent.service'], check=True)
    try:
        for name in files:
            temporary = destination / (name + '.bootcamp.tmp')
            with temporary.open('xb') as output:
                os.chmod(temporary, 0o600)
                output.write((source / name).read_bytes())
            os.replace(temporary, destination / name)
        temporary = env.with_suffix('.bootcamp.tmp')
        with temporary.open('x', encoding='utf-8') as output:
            os.chmod(temporary, 0o600)
            output.write(limits(env.read_text(encoding='utf-8')))
        os.replace(temporary, env)
        target_catalog.mkdir(parents=True, exist_ok=True, mode=0o700)
        for candidate in candidates:
            target = target_catalog / candidate.name
            if not target.exists():
                with target.open('xb') as output:
                    os.chmod(target, 0o600)
                    output.write(candidate.read_bytes())
                added.append(target)
        for stem in ('agent', 'catalog', 'verify_real', 'verify_bootcamp'):
            for cached in (destination / '__pycache__').glob(stem + '.*.pyc'):
                cached.unlink()
        subprocess.run(['systemctl', 'start', 'etra-network-agent.service'], check=True)
        subprocess.run(['systemctl', 'is-active', '--quiet', 'etra-network-agent.service'], check=True)
    except Exception:
        print('UPDATE FAILED: restoring previous worker files and private settings', flush=True)
        shutil.copy2(backup / env.name, env)
        for name in files:
            if name in previous:
                shutil.copy2(backup / name, destination / name)
            elif (destination / name).exists():
                (destination / name).unlink()
        for target in added:
            target.unlink()
        for stem in ('agent', 'catalog', 'verify_real', 'verify_bootcamp'):
            for cached in (destination / '__pycache__').glob(stem + '.*.pyc'):
                cached.unlink()
        subprocess.run(['systemctl', 'restart', 'etra-network-agent.service'], check=False)
        raise
    print('PASS: device cap is at least ten (higher operator values kept); seven catalog candidates available to administrators')
    print('No student labs published. Test each candidate before publishing it.')


if __name__ == '__main__':
    main()
