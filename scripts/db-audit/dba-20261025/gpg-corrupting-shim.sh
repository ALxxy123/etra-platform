#!/usr/bin/env bash
# test shim: corrupts encrypted output (truncates tail) to simulate a bad write
real=/usr/bin/gpg; out=''; prev=''
for a in "$@"; do [ "$prev" = --output ] && out="$a"; prev="$a"; done
cat > in.$$ ; "$real" "$@" < in.$$; rc=$?; rm -f in.$$
if [ -n "$out" ] && [[ " $* " == *" --symmetric "* ]] && [ -f "$out" ]; then sz=$(stat -c %s "$out"); head -c $((sz-5000)) "$out" > "$out.t" && mv "$out.t" "$out"; fi
exit $rc
