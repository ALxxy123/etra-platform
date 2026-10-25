. $SP/env.sh
(psql -X -qd t_pre -c "begin; update users set \"updatedAt\"=now() where false; select pg_sleep(8); commit" >/dev/null) &
sleep 1
( s=$(date +%s%N); psql -X -qd t_pre -v ON_ERROR_STOP=1 -1 -f $SP/mig_wallet3/20261025000000_student_wallet/migration.sql >$SP/B.out 2>&1; echo "B(migration) rc=$? waited=$(( ($(date +%s%N)-s)/1000000 ))ms"; ) &
sleep 1
( s=$(date +%s%N); psql -X -qd t_pre -c "update users set \"updatedAt\"=now() where false" >/dev/null 2>&1; echo "C(ordinary app write to users) waited=$(( ($(date +%s%N)-s)/1000000 ))ms" ) &
wait
