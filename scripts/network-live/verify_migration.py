"""Disposable PostgreSQL with no network/ports/volumes. Never reads production env."""
from pathlib import Path
import subprocess
import time
from uuid import uuid4

name = 'etra-network-schema-' + uuid4().hex[:12]
label = 'etra.network-schema-check=true'
root = Path(__file__).parent / 'migrations'
def run(args, **kwargs):
    return subprocess.run(args, check=True, capture_output=True, text=True, **kwargs).stdout
def sql(value):
    return run(['docker', 'exec', '-i', name, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1'], input=value)

run(['docker', 'run', '-d', '--name', name, '--label', label, '--network', 'none', '-e', 'POSTGRES_HOST_AUTH_METHOD=trust', 'postgres:17-alpine'])
try:
    for _ in range(40):
        ready = subprocess.run(['docker','exec',name,'pg_isready','-U','postgres'], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
        if ready.returncode == 0: break
        time.sleep(.5)
    sql((root / 'pilot.sql').read_text())
    sql('''INSERT INTO network_live_labs (id,title,description,"courseId","mentorIds","createdById","updatedAt")
        VALUES ('00000000-0000-4000-8000-000000000001','preserved','existing row','00000000-0000-4000-8000-000000000002','{}','00000000-0000-4000-8000-000000000003',NOW());''')
    sql((root / 'catalog.sql').read_text())
    result = sql('SELECT title, template IS NULL AS untouched FROM network_live_labs;')
    assert 'preserved' in result and 't' in result
    sql('''DO $$ BEGIN
      BEGIN
        INSERT INTO network_live_labs (id,title,description,"mentorIds","createdById","updatedAt")
        VALUES (gen_random_uuid(),'invalid','no scope','{}',gen_random_uuid(),NOW());
        RAISE EXCEPTION 'invalid scope accepted';
      EXCEPTION WHEN check_violation THEN NULL; END;
    END $$;''')
    print('PASS: both additive PostgreSQL migrations, existing-row preservation and scope constraint')
finally:
    check = run(['docker','inspect',name,'--format','{{index .Config.Labels "etra.network-schema-check"}}']).strip()
    if check == 'true':
        run(['docker','rm','-f',name])
        print('CLEANUP: disposable schema-check container removed')
