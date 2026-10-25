-- Destructive permission probes: the limited test role on the isolated drill only.
\set ON_ERROR_STOP on
DO $$ BEGIN
  IF current_database() <> 't_prod' OR current_user <> 'etra_app'
     OR current_setting('port') <> '55460'
     OR COALESCE(inet_server_addr()::text, '') NOT IN ('127.0.0.1', '::1') THEN
    RAISE EXCEPTION 'permission probes require etra_app on loopback drill t_prod:55460';
  END IF;
END $$;
\set ON_ERROR_STOP off
\echo A1 DROP TABLE
drop table users cascade;
\echo A2 CREATE TABLE in public
create table evil(x int);
\echo A3 disable ledger trigger
alter table student_wallet_journals disable trigger sw_journal_immutable;
\echo A4 session_replication_role=replica (bypass triggers/FKs)
set session_replication_role = replica;
\echo A5 TRUNCATE ledger
truncate student_wallet_journals;
\echo A6 UPDATE ledger row (immutable trigger) -> blocked even with UPDATE grant
update student_wallet_journals set reason='x';
\echo A7 COPY TO PROGRAM
copy (select 1) to program 'echo pwned';
\echo A8 read server file
select pg_read_file('postgresql.conf');
\echo A9 read pg_authid
select count(*) from pg_authid;
\echo A10 ALTER DATABASE SET (change timeouts)
alter database t_prod set statement_timeout = 0;
\echo A11 create extension
create extension dblink;
\echo A12 lo_import
select lo_import('/etc/passwd');
\echo A13 plain CRUD works
select count(*) from users;
