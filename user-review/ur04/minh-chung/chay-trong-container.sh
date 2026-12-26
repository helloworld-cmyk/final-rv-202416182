#!/bin/sh
# Chạy trong container dùng một lần, chung mạng với postgres. DB riêng: fulfillops_test_ur04.
set -eu
export DATABASE_URL="postgresql://fulfillops:fulfillops_local@127.0.0.1:5432/fulfillops_test_ur04"
export AUTH_TEST_DATABASE_URL="$DATABASE_URL"
export AUTH_TEST_BASE_URL="http://127.0.0.1:3100"
export PORT=3100 HOST=127.0.0.1
export AUTH_CSRF_SECRET="$(node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))")"
export AUTH_ALLOWED_ORIGINS="http://localhost:5173"
export AUTH_COOKIE_SECURE=false
export FULFILLOPS_DEMO_PASSWORD="FulfillOps-Demo-2026!"
export FULFILLOPS_TEST_ALLOW_WRITES=yes
cd /app/backend
npx prisma migrate deploy
node prisma/seed.cjs
npx nest build
MAIN=$(ls dist/src/main.js dist/main.js 2>/dev/null | head -1)
node "$MAIN" > /ur04/out/backend.log 2>&1 &
for i in $(seq 1 60); do
  node -e "fetch('$AUTH_TEST_BASE_URL/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))" && break
  sleep 1
done
F="test/sprint3-orders.integration.test.cjs test/sprint3-task-lifecycle.integration.test.cjs test/sprint3-handover-legacy.integration.test.cjs test/reconciliation.integration.test.cjs"
echo "node $(node -v)"
node --test --test-concurrency=1 --test-reporter=spec --test-name-pattern='UR04-TC' $F > /ur04/out/ur04.log 2>&1 || echo "ur04 exit $?"
node --test --test-concurrency=1 --test-reporter=spec $F > /ur04/out/ca-4-file.log 2>&1 || echo "full exit $?"
