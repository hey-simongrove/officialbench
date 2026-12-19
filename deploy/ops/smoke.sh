#!/bin/bash
set -euo pipefail
db=(mysql -h127.0.0.1 -uroot officialbench)
"${db[@]}" < db/schema.sql
"${db[@]}" -e "CREATE USER 'ob_op'@'%', 'ob_control'@'%', 'ob_sync'@'%'"
sed 's/VPS_EGRESS_IP/%/g' db/op-worker-grants.sql | "${db[@]}"
"${db[@]}" -e 'CREATE DATABASE officialbench_test'
mysql -h127.0.0.1 -uroot officialbench_test <db/schema.sql
DATABASE_URL=mysql://root@127.0.0.1:3306/officialbench_test ALLOW_MOCK_UPSTREAM=1 \
  SECRET_BACKEND=mysql SECRET_MASTER_KEY="$(openssl rand -base64 32)" SECRET_MASTER_KEY_VERSION=v1 \
  node --import tsx scripts/e2e-verify.ts
export DATABASE_URL=mysql://root@127.0.0.1:3306/officialbench
printf 'ci\nci-ephemeral-password\n' | pnpm exec tsx scripts/create-admin.ts
export HOSTNAME=127.0.0.1 NODE_ENV=production OP_ORIGIN=https://ci.invalid OP_COOKIE_INSECURE=1
export RUNNER_AUTH_TOKEN=ci-ephemeral-token CONTROL_BASE_URL=http://127.0.0.1:3211
dir=$(mktemp -d)
tar -xzf ops.tar.gz -C "$dir"
cd "$dir"
export DATABASE_URL=mysql://ob_op@127.0.0.1:3306/officialbench
PORT=3211 node apps/op/server.js &
one=$!
PORT=3212 node apps/op/server.js &
two=$!
trap 'kill "$one" "$two" || true' EXIT
for port in 3211 3212; do
  curl -fsS --retry 8 --retry-connrefused --retry-delay 1 http://127.0.0.1:$port/op/login >/dev/null
done
test "$(curl -s -o /dev/null -w '%{http_code}' "$CONTROL_BASE_URL/api/op/stations")" = 401
test "$(curl -s -X POST -o /dev/null -w '%{http_code}' "$CONTROL_BASE_URL/api/op/session")" = 403
curl -fsS -c cookies -H "Origin: $OP_ORIGIN" --json '{"username":"ci","password":"ci-ephemeral-password"}' "$CONTROL_BASE_URL/api/op/session" | grep '"authenticated":true'
curl -fsS -b cookies http://127.0.0.1:3212/api/op/stations >/dev/null
cd worker
DATABASE_URL=mysql://ob_control@127.0.0.1:3306/officialbench EXTERNAL_SYNC_ENABLED=0 node --import tsx src/control.ts --once --purge
unset DATABASE_URL
node --import tsx src/runner/index.ts --once
echo '{"source":"function solve(x){return x+1}","fnName":"solve","cases":[{"args":[1],"expected":2}]}' | node src/runner/evaluate.mjs
