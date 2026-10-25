-- ETRA read-only PostgreSQL health/performance snapshot.
--
-- SAFE BY CONSTRUCTION: every statement is a SELECT/SHOW. Run only through
-- collect-readonly.sh, which forces default_transaction_read_only, a short
-- statement_timeout and a dedicated application_name. No table data is read:
-- the queries touch catalogs and statistics views only (pg_stat_statements text is
-- normalised, but may still contain literals for utility statements, so review
-- the output before sharing it).
--
-- Required grants for the audit role (see ../../docs/operations/db-audit-readonly-role.md):
--   pg_read_all_stats   -> pg_stat_statements text for all roles, pg_stat_activity detail
--   CONNECT on the database
-- Nothing else. No SELECT on application tables.

\pset pager off
\pset format aligned
\timing off

\echo '## 00 identity'
select now() as collected_at, current_user as role, current_setting('server_version') as version,
       pg_is_in_recovery() as in_recovery, current_setting('default_transaction_read_only') as ro;

\echo '## 01 settings that matter (pool, memory, timeouts)'
select name, setting, unit, source from pg_settings
where name in ('max_connections','superuser_reserved_connections','shared_buffers','effective_cache_size','work_mem',
               'maintenance_work_mem','random_page_cost','effective_io_concurrency','max_wal_size','checkpoint_timeout',
               'autovacuum','autovacuum_vacuum_scale_factor','autovacuum_analyze_scale_factor','statement_timeout',
               'lock_timeout','idle_in_transaction_session_timeout','log_min_duration_statement','deadlock_timeout',
               'shared_preload_libraries','track_io_timing','compute_query_id','pg_stat_statements.max','pg_stat_statements.track')
order by name;

\echo '## 02 per-database / per-role overrides (is bootstrap-db applyDatabaseSettings live?)'
select coalesce(d.datname,'(all)') as db, coalesce(r.rolname,'(all)') as role, s.setconfig
from pg_db_role_setting s left join pg_database d on d.oid = s.setdatabase left join pg_roles r on r.oid = s.setrole;

\echo '## 03 connection saturation'
select current_setting('max_connections')::int as max_connections,
       count(*) as in_use,
       count(*) filter (where state = 'active') as active,
       count(*) filter (where state = 'idle') as idle,
       count(*) filter (where state = 'idle in transaction') as idle_in_tx,
       count(*) filter (where wait_event_type = 'Lock') as waiting_on_lock
from pg_stat_activity where backend_type = 'client backend';

\echo '## 04 connections by application_name/state (no query text)'
select application_name, state, count(*) as n,
       max(now() - xact_start) as oldest_xact, max(now() - state_change) as oldest_state
from pg_stat_activity where backend_type = 'client backend'
group by 1, 2 order by n desc;

\echo '## 05 blocking chains right now'
select blocked.pid as blocked_pid, blocked.application_name as blocked_app, now() - blocked.query_start as blocked_for,
       blocking.pid as blocking_pid, blocking.application_name as blocking_app, blocking.state as blocking_state,
       now() - blocking.xact_start as blocking_xact_age
from pg_stat_activity blocked
join lateral unnest(pg_blocking_pids(blocked.pid)) b(pid) on true
join pg_stat_activity blocking on blocking.pid = b.pid
order by blocked_for desc;

\echo '## 06 advisory locks held (keys only)'
select locktype, classid, objid, objsubid, mode, granted, pid from pg_locks where locktype = 'advisory' order by granted, pid;

\echo '## 07 database counters (deadlocks, conflicts, temp spill, cache hit)'
select datname, xact_commit, xact_rollback, deadlocks, conflicts, temp_files, pg_size_pretty(temp_bytes) as temp,
       round(100.0 * blks_hit / nullif(blks_hit + blks_read, 0), 2) as cache_hit_pct, stats_reset
from pg_stat_database where datname = current_database();

\echo '## 08 top statements by total time (needs pg_stat_statements)'
select queryid, calls, round(total_exec_time::numeric, 1) as total_ms, round(mean_exec_time::numeric, 3) as mean_ms,
       round(stddev_exec_time::numeric, 3) as stddev_ms, round(max_exec_time::numeric, 1) as max_ms, rows,
       shared_blks_hit, shared_blks_read, temp_blks_written, left(regexp_replace(query, '\s+', ' ', 'g'), 220) as query
from pg_stat_statements where dbid = (select oid from pg_database where datname = current_database())
order by total_exec_time desc limit 30;

\echo '## 09 top statements by mean time (calls >= 20)'
select queryid, calls, round(mean_exec_time::numeric, 3) as mean_ms, round(max_exec_time::numeric, 1) as max_ms, rows,
       left(regexp_replace(query, '\s+', ' ', 'g'), 220) as query
from pg_stat_statements where calls >= 20 and dbid = (select oid from pg_database where datname = current_database())
order by mean_exec_time desc limit 20;

\echo '## 10 statements doing the most block reads (cache misses)'
select queryid, calls, shared_blks_read, round(shared_blks_read::numeric / nullif(calls, 0), 1) as reads_per_call,
       left(regexp_replace(query, '\s+', ' ', 'g'), 200) as query
from pg_stat_statements where dbid = (select oid from pg_database where datname = current_database())
order by shared_blks_read desc limit 15;

\echo '## 11 table access pattern: seq scans vs index scans (large seq readers first)'
select relname, n_live_tup, seq_scan, seq_tup_read, idx_scan, round(seq_tup_read::numeric / nullif(seq_scan, 0)) as avg_rows_per_seq,
       n_tup_ins, n_tup_upd, n_tup_del, n_tup_hot_upd
from pg_stat_user_tables order by seq_tup_read desc limit 25;

\echo '## 12 indexes never scanned since stats reset (candidates only; verify stats age first)'
select s.relname, s.indexrelname, pg_size_pretty(pg_relation_size(s.indexrelid)) as size, s.idx_scan,
       i.indisunique as is_unique, i.indisprimary as is_pk
from pg_stat_user_indexes s join pg_index i on i.indexrelid = s.indexrelid
where s.idx_scan = 0 and not i.indisprimary order by pg_relation_size(s.indexrelid) desc limit 40;

\echo '## 13 dead tuples / vacuum health'
select relname, n_live_tup, n_dead_tup, round(100.0 * n_dead_tup / nullif(n_live_tup + n_dead_tup, 0), 1) as dead_pct,
       last_autovacuum, last_autoanalyze
from pg_stat_user_tables where n_dead_tup > 0 order by n_dead_tup desc limit 20;

\echo '## 14 sizes'
select relname, pg_size_pretty(pg_total_relation_size(relid)) as total, pg_size_pretty(pg_indexes_size(relid)) as indexes, n_live_tup
from pg_stat_user_tables order by pg_total_relation_size(relid) desc limit 15;

\echo '## 15 long-running or idle-in-transaction sessions (no query text)'
select pid, application_name, state, now() - xact_start as xact_age, now() - state_change as in_state, wait_event_type, wait_event
from pg_stat_activity
where backend_type = 'client backend' and xact_start is not null and now() - xact_start > interval '5 seconds'
order by xact_age desc;

\echo '## 16 foreign keys without a supporting leading index (verify with section 11/12 before acting)'
select c.conrelid::regclass as tbl, c.conname, pg_size_pretty(pg_relation_size(c.conrelid)) as table_size
from pg_constraint c
where c.contype = 'f' and c.connamespace = 'public'::regnamespace
  and not exists (select 1 from pg_index i where i.indrelid = c.conrelid and i.indisvalid
                  and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] @> c.conkey
                  and (i.indkey::int2[])[0:array_length(c.conkey, 1) - 1] <@ c.conkey)
order by pg_relation_size(c.conrelid) desc;
