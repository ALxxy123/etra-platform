#!/usr/bin/env bash
#
# Before/after benchmark on an ISOLATED etra_scale* database (pgbench custom scripts).
#
#   PGHOST/PGPORT/PGUSER/PGPASSWORD   connection to the isolated cluster (loopback only)
#   BENCH_DB        database (must start with etra_scale)       default etra_scale
#   BENCH_LABEL     label for this run (e.g. baseline / after-idx1)   default baseline
#   BENCH_CLIENTS   concurrent clients                           default 8
#   BENCH_SECONDS   seconds per query                            default 15
#   BENCH_ONLY      space-separated script basenames to run      default all q*.sql
#   DRILL_DATA      Windows path of the isolated cluster data dir (CPU accounting)
#   BENCH_OUT       CSV output                                   default ./bench-<label>.csv
#
# Per query it records: tps, latency p50/p95/p99 (ms, one script run = helper id-pick SELECT + the
# measured statement), failed runs, shared-buffer hits/reads per run, rows returned per run (index
# entries included) and postgres CPU-ms per run of the isolated cluster only.
# Counters are deltas of pg_stat_database; run nothing else on the cluster meanwhile.

set -euo pipefail
here="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
db="${BENCH_DB:-etra_scale}"; label="${BENCH_LABEL:-baseline}"
clients="${BENCH_CLIENTS:-8}"; secs="${BENCH_SECONDS:-15}"
out="${BENCH_OUT:-./bench-${label}.csv}"
case "$db" in etra_scale*) ;; *) echo "refusing: $db is not an isolated etra_scale* database" >&2; exit 1;; esac
: "${PGHOST:?}"; : "${PGPORT:?}"; : "${PGUSER:?}"
case "$PGHOST" in 127.0.0.1|localhost|::1) ;; *) echo "refusing: benchmark host must be loopback" >&2; exit 1;; esac

scripts=${BENCH_ONLY:-$(cd "$here" && ls q*.sql | sed 's/\.sql$//')}
stat() {
  psql -X -At -d "$db" -c "select blks_hit, blks_read, tup_returned from pg_stat_database where datname = current_database()" | tr -d '\r'
}
cpu_ms() {
  powershell.exe -NoProfile -File "$(cygpath -w "$here/cpu-ms.ps1")" -DataDir "$DRILL_DATA" 2>/dev/null | tr -d '\r'
}

echo "label,query,clients,seconds,tps,p50_ms,p95_ms,p99_ms,failed,hits_per_run,reads_per_run,rows_per_run,cpu_us_per_run" >"$out"
for s in $scripts; do
  log="$(mktemp -d)"
  psql -X -q -d "$db" -c "checkpoint" >/dev/null
  b="$(stat)"; c0="$(cpu_ms || echo 0)"
  res="$(pgbench -n -f "$here/$s.sql" -c "$clients" -j "$((clients > 4 ? 4 : clients))" -T "$secs" \
        --log --log-prefix="$log/l" "$db" 2>&1 || true)"
  a="$(stat)"; c1="$(cpu_ms || echo 0)"
  tps="$(printf '%s\n' "$res" | awk '/^tps/ {print $3}')"
  failed="$(printf '%s\n' "$res" | awk -F'[ (]+' '/number of failed transactions/ {print $5}')"
  runs="$(printf '%s\n' "$res" | awk '/number of transactions actually processed/ {print $NF}')"
  [ "${runs:-0}" -gt 0 ] || runs=1
  pct="$(cat "$log"/l* 2>/dev/null | awk '{print $3}' | sort -n | awk '
    {a[NR]=$1}
    END { if (NR==0) {print "0,0,0"; exit}
          printf "%.3f,%.3f,%.3f", a[int(NR*0.50+0.5)]/1000, a[int(NR*0.95+0.5)]/1000, a[int(NR*0.99+0.5)]/1000 }')"
  IFS='|' read -r h0 r0 t0 <<<"$b"; IFS='|' read -r h1 r1 t1 <<<"$a"
  printf '%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s\n' "$label" "$s" "$clients" "$secs" "${tps:-0}" "$pct" "${failed:-0}" \
    "$(( (h1 - h0) / runs ))" "$(( (r1 - r0) / runs ))" "$(( (t1 - t0) / runs ))" "$(( (${c1:-0} - ${c0:-0}) * 1000 / runs ))" >>"$out"
  rm -rf "$log"
  tail -1 "$out"
done
echo "wrote $out"
