. $SP/env.sh
cd $SP/sc
ARCH=$(cat arch.txt); export BACKUP_ENCRYPTION_PASSPHRASE=$(cat $SP/testpass.txt)
U() { echo "postgresql://postgres:$PGPASSWORD@127.0.0.1:55460/$1"; }
cnt() { psql -X -d $1 -Atc "select count(*) from pg_tables where schemaname='public'"; }
echo "== R1 baseline restore into EMPTY db (current script)"
psql -X -qc "create database t_r1"
s=$(date +%s); RESTORE_DATABASE_URL=$(U t_r1) RESTORE_CONFIRM=yes bash scripts/restore-db.sh $ARCH 2>&1 | tail -2; echo "restore wall=$(( $(date +%s)-s ))s tables=$(cnt t_r1) big=$(psql -X -d t_r1 -Atc 'select count(*) from scratch_big') triggers=$(psql -X -d t_r1 -Atc "select count(*) from pg_trigger where not tgisinternal") src_triggers=$(psql -X -d t_bk -Atc "select count(*) from pg_trigger where not tgisinternal")"
echo "== R2 no confirm"; RESTORE_DATABASE_URL=$(U t_r1) bash scripts/restore-db.sh $ARCH 2>&1 | head -2
echo "== R3 current script: overwrite NON-EMPTY db silently (target had divergent row)"
psql -X -qd t_r1 -c "update scratch_big set a='CHANGED' where id=(select id from scratch_big limit 1)"
RESTORE_DATABASE_URL=$(U t_r1) RESTORE_CONFIRM=yes bash scripts/restore-db.sh $ARCH 2>&1 | tail -1; echo "rows with CHANGED after restore: $(psql -X -d t_r1 -Atc "select count(*) from scratch_big where a='CHANGED'")  (0 = divergent data silently overwritten)"
echo "== R4 current script: connection killed mid-restore"
psql -X -qc "create database t_r2"
( RESTORE_DATABASE_URL=$(U t_r2) RESTORE_CONFIRM=yes bash scripts/restore-db.sh $ARCH >r4.out 2>&1; echo "rc=$?" >> r4.out ) &
for i in $(seq 1 60); do sleep 0.5; n=$(psql -X -d t_r2 -Atc "select count(*) from pg_tables where schemaname='public'" 2>/dev/null); [ "${n:-0}" -ge 100 ] && break; done
psql -X -qc "select pg_terminate_backend(pid) from pg_stat_activity where datname='t_r2' and application_name like 'pg_restore%'" >/dev/null
wait; tail -3 r4.out; echo "after kill: tables=$(cnt t_r2) big_exists=$(psql -X -d t_r2 -Atc "select to_regclass('scratch_big') is not null") triggers=$(psql -X -d t_r2 -Atc "select count(*) from pg_trigger where not tgisinternal")  (source has 153 tables)"
