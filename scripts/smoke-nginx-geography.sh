#!/usr/bin/env bash
set -euo pipefail

# Do not mount production credentials or data. The generated token is test-only.
root=$(cd "$(dirname "$0")/.." && pwd)
network="duochess-geo-check-$$"
token="only-a-local-test-d7795d21c83b4c6495f2d76d"
tmp=$(mktemp -d)
cleanup() {
  docker rm -f "${network}-client" "${network}-server" >/dev/null 2>&1 || true
  docker network rm "$network" >/dev/null 2>&1 || true
  rm -rf "$tmp"
}
trap cleanup EXIT
cat > "$tmp/server.cjs" <<'JS'
const http = require('node:http');
const headers = req => ({
  address: req.headers['x-duochess-local-geo-address'],
  trusted: req.headers['x-duochess-local-geo-token'] === process.env.GEO_LOCAL_EDGE_SECRET,
});
const server = http.createServer((req, res) => res.end(JSON.stringify(headers(req))));
server.on('upgrade', (req, socket) => {
  const value = JSON.stringify(headers(req));
  socket.end('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n\r\n' + value);
});
server.listen(4000, '0.0.0.0');
JS
docker network create "$network" >/dev/null
docker run -d --name "${network}-server" --network "$network" --network-alias server \
  -e "GEO_LOCAL_EDGE_SECRET=$token" -v "$tmp/server.cjs:/server.cjs:ro" node:22-alpine node /server.cjs >/dev/null
docker run -d --name "${network}-client" --network "$network" -p 127.0.0.1::80 \
  -e "GEO_LOCAL_EDGE_SECRET=$token" -v "$root/client/nginx.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$root/client/duochess-local-geo.conf.template:/etc/nginx/templates/duochess-local-geo.conf.template:ro" \
  nginx:1.27-alpine >/dev/null
port=$(docker port "${network}-client" 80/tcp | cut -d: -f2)
for _ in $(seq 1 40); do
  if curl -fsS --max-time 1 "http://127.0.0.1:$port/api/health" >/dev/null 2>&1; then break; fi
  sleep 0.5
done
node - "$port" <<'JS'
const assert = require('node:assert/strict');
const http = require('node:http');
const { once } = require('node:events');
const base = 'http://127.0.0.1:' + process.argv[2];
const run = async () => {
  const headers = {
    // Traefik appends the actual peer; accept only the rightmost address.
    'x-forwarded-for': '203.0.113.6, 2606:4700::1111',
    'x-duochess-local-geo-address': '203.0.113.7',
    'x-duochess-local-geo-token': 'untrusted',
  };
  const res = await fetch(base + '/api/geography/visit', { method: 'POST', headers });
  assert.equal(res.status, 200);
  assert.deepEqual(await res.json(), { address: '2606:4700::1111', trusted: true });
  const wire = http.get(base + '/socket.io/?EIO=4&transport=websocket', {
    headers: { ...headers, 'x-forwarded-for': '203.0.113.6, 1.1.1.1', upgrade: 'websocket', connection: 'Upgrade' },
  });
  wire.on('response', r => wire.destroy(new Error('Expected upgrade; got ' + r.statusCode)));
  wire.setTimeout(5000, () => wire.destroy(new Error('Timed out')));
  const [response, socket, head] = await once(wire, 'upgrade');
  assert.equal(response.statusCode, 101);
  let body = head.toString();
  for await (const data of socket) body += data;
  assert.deepEqual(JSON.parse(body), { address: '1.1.1.1', trusted: true });
  const missing = await fetch(base + '/api/geography/visit');
  assert.deepEqual(await missing.json(), { trusted: true });
  console.log('OK: HTTP and WebSocket geo headers, forced proxy values, missing address');
};
run().catch(error => { console.error(error); process.exitCode = 1; });
JS
