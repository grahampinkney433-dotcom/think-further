#!/bin/bash
# Restarts the mock server and the built app that this script started before. Used between end-to-end runs.
set -euo pipefail
cd "$(dirname "$0")/.."
D=.tmp; mkdir -p $D
for n in mocks app jobs; do [ -f $D/$n.pid ] && kill "$(cat $D/$n.pid)" 2>/dev/null || true; done
sleep 0.5
node --import tsx tests/mocks/server.ts > $D/mocks.log 2>&1 & echo $! > $D/mocks.pid
NODE_ENV=production node node_modules/next/dist/bin/next start > $D/app.log 2>&1 & echo $! > $D/app.pid
node --import tsx scripts/run-job.ts --loop > $D/jobs.log 2>&1 & echo $! > $D/jobs.pid
for i in $(seq 60); do curl -sf localhost:3000/api/health >/dev/null && curl -s localhost:4010/_hooks >/dev/null && exit 0; sleep 0.25; done
echo "Did not start"; tail $D/app.log $D/mocks.log; exit 1
