#!/usr/bin/env bash

set -euo pipefail

cd "$(dirname "$0")/.."

if command -v pg_config >/dev/null; then
    export PATH="$(pg_config --bindir):$PATH"
fi

command -v initdb >/dev/null
command -v pg_ctl >/dev/null

work="$(mktemp -d "${TMPDIR:-/tmp}/lidya-wheel-pg.XXXXXX")"

cleanup() {
    if pg_ctl -D "$work/data" status >/dev/null 2>&1; then
        pg_ctl -D "$work/data" -m fast -w stop || return 1
    fi

    rm -rf -- "$work"
}

trap cleanup EXIT

mkdir -p "$work/socket"

initdb \
-D "$work/data" \
-U lidya_test \
-A trust \
--no-locale \
-E UTF8

pg_ctl \
-D "$work/data" \
-l "$work/postgres.log" \
-o "-h '' -k '$work/socket' -p 55439" \
-w start

DATABASE_URL=sqlite:// \
LIDYA_WHEEL_TEST_SOCKET="$work/socket" \
PYTHONPATH=. \
python -m pytest \
backend/tests/test_welcome_wheel_postgres_v352.py \
-v --tb=short


echo "=== LEGACY POSTGRES TESTS PASS ==="

DATABASE_URL=sqlite:// \
LIDYA_WHEEL_TEST_SOCKET="$work/socket" \
PYTHONPATH=. \
python -m pytest \
backend/tests/test_welcome_wheel_paid_postgres_v463.py \
-v --tb=short

echo "=== PAID POSTGRES TESTS PASS ==="

echo "=== POSTGRES SECURITY PASS ==="
echo "=== PRODUCTION DATABASE NOT USED ==="
