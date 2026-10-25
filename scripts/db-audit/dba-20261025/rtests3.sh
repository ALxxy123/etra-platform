. $SP/env.sh
cd $SP/sc/new
ARCH=$(cat $SP/sc/arch_abs.txt); export BACKUP_ENCRYPTION_PASSPHRASE=$(cat $SP/testpass.txt)
U() { echo "postgresql://postgres:$PGPASSWORD@127.0.0.1:55460/$1"; }
echo "== P6 patched: empty target succeeds"
psql -X -qc "create database t_r3"
s=$(date +%s); RESTORE_DATABASE_URL=$(U t_r3) RESTORE_CONFIRM=yes bash scripts/restore-db.sh $ARCH 2>&1 | tail -2; echo "wall=$(( $(date +%s)-s ))s tables=$(psql -X -d t_r3 -Atc "select count(*) from pg_tables where schemaname='public'") triggers=$(psql -X -d t_r3 -Atc "select count(*) from pg_trigger where not tgisinternal")"
echo "== P7 patched: kill mid-restore on target holding a marker (allow nonempty) -> target must be unchanged"
psql -X -qc "create database t_r4"; psql -X -qd t_r4 -c "create table marker(v int); insert into marker values (42)"
( RESTORE_ALLOW_NONEMPTY=yes RESTORE_DATABASE_URL=$(U t_r4) RESTORE_CONFIRM=yes bash scripts/restore-db.sh $ARCH >p7.out 2>&1; echo "rc=$?" >> p7.out ) &
for i in $(seq 1 80); do sleep 0.5; n=$(psql -X -d t_r4 -Atc "select count(*) from pg_stat_activity where datname='t_r4' and application_name like 'pg_restore%'" 2>/dev/null); [ "${n:-0}" -ge 1 ] && { sleep 3; break; }; done
psql -X -qc "select pg_terminate_backend(pid) from pg_stat_activity where datname='t_r4' and application_name like 'pg_restore%'" >/dev/null
wait; tail -2 p7.out; echo "after kill: tables=$(psql -X -d t_r4 -Atc "select count(*) from pg_tables where schemaname='public'") marker=$(psql -X -d t_r4 -Atc "select v from marker" 2>&1 | head -1)"
echo "== P8 patched backup: corrupt GPG output is caught (verify-after-encrypt) via unit stub"
