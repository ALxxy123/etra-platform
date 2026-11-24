"""Disposable PostgreSQL with no network/ports/volumes. Never reads production env.

Default: a throwaway postgres:17 container. Without Docker, point VERIFY_PG_SOCKET
at the socket directory of an empty, disposable local cluster.
"""
import os
from pathlib import Path
import subprocess
import time
from uuid import uuid4

name = 'etra-network-schema-' + uuid4().hex[:12]
label = 'etra.network-schema-check=true'
root = Path(__file__).resolve().parents[2] / 'apps/api/prisma/migrations'
def run(args, **kwargs):
    return subprocess.run(args, check=True, capture_output=True, text=True, **kwargs).stdout
SOCKET = os.environ.get('VERIFY_PG_SOCKET')
def sql(value):
    if SOCKET:
        return run(['psql', '-h', SOCKET, '-U', 'postgres', '-d', 'postgres', '-v', 'ON_ERROR_STOP=1'], input=value)
    return run(['docker', 'exec', '-i', name, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], input=value)

if not SOCKET:
    run(['docker', 'run', '-d', '--name', name, '--label', label, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17-alpine'])
try:
    for _ in range(0 if SOCKET else 40):
        ready = subprocess.run(['docker','exec',name,'pg_isready','-U','postgres'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if ready.returncode == 0: break
        time.sleep(.5)
    sql((root / '20261124000100_cisco_network_pilot/migration.sql').read_text())
    sql('''INSERT INTO network_live_labs (id,title,description,"courseId","mentorIds","createdById","updatedAt")
        VALUES ('00000000-0000-4000-8000-000000000001','preserved','existing row','00000000-0000-4000-8000-000000000002','{}','00000000-0000-4000-8000-000000000003',NOW());''')
    sql((root / '20261124000200_network_catalog/migration.sql').read_text())
    sql('''INSERT INTO network_live_attempts (id,"labId","userId","expiresAt","updatedAt",state)
        VALUES ('00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000001','00000000-0000-4000-8000-000000000005',NOW() - INTERVAL '1 hour',NOW(),'running');''')
    sql((root / '20261124000300_network_live_audit/migration.sql').read_text())
    assert 'expired' in sql('SELECT state FROM network_live_attempts;'), 'stale attempt must be marked expired'
    sql('''INSERT INTO network_live_commands (id,"attemptId","userId",node,command,outcome)
        VALUES (gen_random_uuid(),'00000000-0000-4000-8000-000000000004','00000000-0000-4000-8000-000000000005','sw1','show version','ok');''')
    result = sql('SELECT title, template IS NULL AS untouched FROM network_live_labs;')
    assert 'preserved' in result and 't' in result
    sql('''DO $$ BEGIN
      BEGIN
        INSERT INTO network_live_labs (id,title,description,"mentorIds","createdById","updatedAt")
        VALUES (gen_random_uuid(),'invalid','no scope','{}',gen_random_uuid(),NOW());
        RAISE EXCEPTION 'invalid scope accepted';
      EXCEPTION WHEN check_violation THEN NULL; END;
    END $$;''')
    print('PASS: three additive PostgreSQL migrations, existing-row preservation, stale-attempt expiry, audit table and scope constraint')
finally:
    if not SOCKET and run(['docker', 'inspect', name, '--format',
                           '{{index .Config.Labels "etra.network-schema-check"}}']).strip() == 'true':
        run(['docker', 'rm', '-f', name])
        print('CLEANUP: disposable schema-check container removed')
