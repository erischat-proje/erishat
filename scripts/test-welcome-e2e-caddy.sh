#!/usr/bin/env bash
set -euo pipefail

WORK="$(mktemp -d)"
CID=""

cleanup() {
    if [ -n "$CID" ]; then
        docker rm -f "$CID" >/dev/null 2>&1 || true
    fi
    rm -rf "$WORK"
}

trap cleanup EXIT

chmod 755 "$WORK"

printf '<html>Welcome E2E Test</html>' \
  > "$WORK/index.html"

printf '{"test":true}' \
  > "$WORK/apk-content-manifest.json"

docker run --rm \
  -v "$PWD/Caddyfile:/etc/caddy/Caddyfile:ro" \
  caddy:2-alpine \
  caddy validate \
  --config /etc/caddy/Caddyfile \
  --adapter caddyfile

CID="$(docker run -d --rm \
  -p 127.0.0.1::80 \
  -v "$PWD/Caddyfile:/etc/caddy/Caddyfile:ro" \
  -v "$WORK:/srv/frontend:ro" \
  caddy:2-alpine)"

PORT="$(docker port "$CID" 80/tcp)"
export TEST_PORT="${PORT##*:}"

python - <<'PY'
import os
import time
import http.client

port = int(os.environ["TEST_PORT"])

def request(host, path):
    conn = http.client.HTTPConnection(
        "127.0.0.1", port, timeout=5
    )
    try:
        conn.request("GET", path, headers={"Host": host})
        res = conn.getresponse()
        headers = res.getheaders()
        res.read()
        return res.status, headers
    finally:
        conn.close()

for _ in range(30):
    try:
        request("www.lidyachat.com", "/index.html")
        break
    except OSError:
        time.sleep(1)
else:
    raise AssertionError("Caddy startup failed")

production = (
    "frame-ancestors 'self'; "
    "object-src 'none'; base-uri 'self'"
)

staging = production + (
    "; connect-src 'self' "
    "https://welcome-e2e-api.lidyachat.com "
    "wss://welcome-e2e-api.lidyachat.com"
    "; form-action 'self'"
)

for host in (
    "www.lidyachat.com",
    "lidyachat.com",
    "welcome-e2e.lidyachat.com",
):
    for path in (
        "/index.html",
        "/apk-content-manifest.json",
    ):
        status, headers = request(host, path)

        assert status == 200, (host, path, status)

        def values(key):
            return [
                v for k, v in headers
                if k.lower() == key.lower()
            ]

        isolated = host == "welcome-e2e.lidyachat.com"

        expected = staging if isolated else production

        assert values(
            "Content-Security-Policy"
        ) == [expected], (host, path, headers)

        if isolated:
            assert values("Cache-Control") == ["no-store"]
            assert values("X-Robots-Tag") == [
                "noindex, nofollow, noarchive"
            ]
        else:
            assert values("Cache-Control") == [
                "no-cache, must-revalidate"
            ]
            assert not values("X-Robots-Tag")

        print("PASS:", host, path)

print("=== CADDY HTTP SECURITY: 6/6 PASS ===")
PY
