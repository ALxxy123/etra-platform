# Read-only audit role for the production database

**Status: proposal. Nothing in this file has been run against CranL.** The database owner runs it, after approving the audit.

The audit needs statistics, not data. The role below can read `pg_stat_statements` and `pg_stat_activity`
detail and nothing else: no `SELECT` on application tables, no write path.

```sql
-- run by the database owner, once
CREATE ROLE etra_audit_ro LOGIN PASSWORD '<generated, kept in the secret vault>' NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS CONNECTION LIMIT 2;
GRANT pg_read_all_stats TO etra_audit_ro;
GRANT CONNECT ON DATABASE " etra-db-secure" TO etra_audit_ro;   -- note the leading space in the production name
ALTER ROLE etra_audit_ro SET default_transaction_read_only = on;
ALTER ROLE etra_audit_ro SET statement_timeout = '15s';
ALTER ROLE etra_audit_ro SET idle_in_transaction_session_timeout = '30s';
```

Run the snapshot (dry-run first):

```bash
export AUDIT_DATABASE_URL='postgresql://etra_audit_ro:…@HOST:PORT/%20etra-db-secure?sslmode=require'
./scripts/db-audit/collect-readonly.sh                    # prints the plan only
AUDIT_CONFIRM=yes ./scripts/db-audit/collect-readonly.sh  # connects, read-only
```

Revoke afterwards: `DROP ROLE etra_audit_ro;` (nothing else depends on it).

Notes
- `pg_stat_statements` text is normalised, but review the file before sharing: utility statements can contain literals.
- Statistics reset on restore, so a restored copy can never replace this snapshot for usage questions (index scans, hot queries).
- Take two snapshots 24 hours apart to get deltas that cover a daily cycle (the 05:00 backup and the scheduled jobs).
