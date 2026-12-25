#!/bin/bash
# Runs every check at the same time and prints the output of any that fail.
cd "$(dirname "$0")/.."
D=$(mktemp -d); fail=0
names=(typecheck lint secrets simulate-costs parity test test:db); declare -A pid
for n in "${names[@]}"; do
  args=(); [ "$n" = simulate-costs ] && args=(-- --check)
  npm run -s "$n" "${args[@]}" > "$D/$n" 2>&1 & pid[$n]=$!
done
for n in "${names[@]}"; do
  if wait "${pid[$n]}"; then echo "ok    $n"; else echo "FAIL  $n"; cat "$D/$n"; fail=1; fi
done
exit $fail
