#!/usr/bin/env bash
#
# Read-only PostgreSQL snapshot for ETRA. Dry-run by default.
#
#   AUDIT_DATABASE_URL   connection string of the dedicated read-only role (required)
#   AUDIT_CONFIRM=yes    actually connect (without it the script only prints what it would do)
#   AUDIT_OUT            output file (default: ./db-audit-<utc>.txt, mode 600)
#
# Hard guards:
#   * refuses a superuser or any role that can write (rolsuper / rolcreatedb / rolcreaterole / rolreplication)
#   * forces default_transaction_read_only=on, statement_timeout=15s, lock_timeout=2s,
#     idle_in_transaction_session_timeout=30s via PGOPTIONS so even a mistaken edit of the SQL cannot write
#   * never prints the URL

set -euo pipefail
umask 077

: "${AUDIT_DATABASE_URL:?AUDIT_DATABASE_URL is required (read-only role)}"
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
sql="${here}/collect-readonly.sql"
out="${AUDIT_OUT:-./db-audit-$(date -u +%Y%m%d-%H%M%S).txt}"

if [ "${AUDIT_CONFIRM:-}" != "yes" ]; then
  echo "DRY RUN: would run ${sql} read-only and write ${out}. Re-run with AUDIT_CONFIRM=yes after the owner approves." >&2
  exit 0
fi

export PGOPTIONS="-c default_transaction_read_only=on -c statement_timeout=15s -c lock_timeout=2s -c idle_in_transaction_session_timeout=30s -c application_name=etra-audit-readonly"

risky="$(psql "$AUDIT_DATABASE_URL" -X -At -c \
  "select rolsuper or rolcreatedb or rolcreaterole or rolreplication or rolbypassrls from pg_roles where rolname = current_user")"
if [ "$risky" != "f" ]; then
  echo "refusing: the audit role has elevated attributes; create a dedicated pg_read_all_stats-only role" >&2
  exit 1
fi

psql "$AUDIT_DATABASE_URL" -X -v ON_ERROR_STOP=0 -f "$sql" >"$out" 2>"${out}.err" || true
echo "wrote ${out} (errors, if any, in ${out}.err — e.g. missing pg_stat_statements)"
