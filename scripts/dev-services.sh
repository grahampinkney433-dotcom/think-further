#!/bin/bash
# Local Postgres, the real Supabase Auth server and the mock provider server. Nothing here touches a paid service.
set -euo pipefail
cd "$(dirname "$0")/.."
DATA="${PGDATA_LOCAL:-/tmp/alugence-pg}"
BIN="$(ls -d /usr/lib/postgresql/*/bin 2>/dev/null | tail -1)"
PORT=54329
as_pg() { if [ "$(id -u)" = 0 ]; then runuser -u postgres -- "$@"; else "$@"; fi; }
if [ ! -d "$DATA" ]; then
  mkdir -p "$DATA"; [ "$(id -u)" = 0 ] && chown postgres "$DATA"
  as_pg "$BIN/initdb" -D "$DATA" -U postgres --auth=trust >/dev/null
fi
as_pg "$BIN/pg_ctl" -D "$DATA" status >/dev/null 2>&1 || as_pg "$BIN/pg_ctl" -D "$DATA" -o "-p $PORT -c listen_addresses=127.0.0.1 -c unix_socket_directories=/tmp -c fsync=off" -l /tmp/alugence-pg.log -w start >/dev/null
export PGHOST=127.0.0.1 PGPORT=$PORT PGUSER=postgres
psql -tAc "select 1 from pg_database where datname='alugence'" | grep -q 1 || createdb alugence
psql -tAc "select 1 from pg_database where datname='alugence_test'" | grep -q 1 || createdb alugence_test
psql -q alugence -c "create schema if not exists auth"
if ! docker ps --format '{{.Names}}' | grep -q '^alugence-auth$'; then
  docker rm -f alugence-auth >/dev/null 2>&1 || true
  docker run -d --name alugence-auth --network host \
    -e GOTRUE_API_HOST=127.0.0.1 -e GOTRUE_API_PORT=9999 -e API_EXTERNAL_URL=http://localhost:4010/auth/v1 \
    -e GOTRUE_DB_DRIVER=postgres -e "GOTRUE_DB_DATABASE_URL=postgres://postgres@127.0.0.1:$PORT/alugence?search_path=auth&sslmode=disable" \
    -e GOTRUE_SITE_URL=http://localhost:3000 -e 'GOTRUE_URI_ALLOW_LIST=http://localhost:3000/**' \
    -e GOTRUE_JWT_SECRET=local-only-jwt-secret-with-at-least-32-characters -e GOTRUE_JWT_EXP=3600 -e GOTRUE_JWT_AUD=authenticated \
    -e GOTRUE_JWT_ADMIN_ROLES=service_role -e GOTRUE_EXTERNAL_EMAIL_ENABLED=true -e GOTRUE_MAILER_AUTOCONFIRM=false \
    -e GOTRUE_SMTP_HOST=127.0.0.1 -e GOTRUE_SMTP_PORT=2525 -e GOTRUE_SMTP_ADMIN_EMAIL=hello@alugence.ai -e GOTRUE_SMTP_SENDER_NAME=Alugence \
    -e GOTRUE_RATE_LIMIT_EMAIL_SENT=1000 -e GOTRUE_SMTP_MAX_FREQUENCY=1s \
    -e GOTRUE_MAILER_TEMPLATES_CONFIRMATION=http://localhost:4010/auth-templates/confirmation.html -e GOTRUE_MAILER_TEMPLATES_RECOVERY=http://localhost:4010/auth-templates/recovery.html \
    -e GOTRUE_MAILER_TEMPLATES_MAGIC_LINK=http://localhost:4010/auth-templates/magic_link.html -e GOTRUE_MAILER_TEMPLATES_EMAIL_CHANGE=http://localhost:4010/auth-templates/email_change.html \
    -e GOTRUE_MAILER_SUBJECTS_CONFIRMATION='Confirm your email' -e GOTRUE_MAILER_SUBJECTS_RECOVERY='Choose a new password' \
    supabase/gotrue:v2.180.0 >/dev/null
fi
[ -f .env.local ] || npx tsx scripts/dev-env.ts
DATABASE_URL="postgres://postgres@127.0.0.1:$PORT/alugence" npx tsx scripts/migrate.ts
echo "Postgres on $PORT, auth on 9999."
