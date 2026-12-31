#!/usr/bin/env bash
set -euo pipefail

# Verify the real Nginx routes for a built distribution, without contacting production.
root=$(cd "$(dirname "$0")/.." && pwd)
name="duochess-shuffled-seo-$$"
temp=$(mktemp -d)
cleanup() {
  docker rm -f "$name" >/dev/null 2>&1 || true
  rm -rf "$temp"
}
trap cleanup EXIT
docker run -d --name "$name" -p 127.0.0.1::80 \
  -v "$root/client/dist:/usr/share/nginx/html:ro" \
  -v "$root/client/nginx.conf:/etc/nginx/conf.d/default.conf:ro" \
  -v "$root/client/duochess-local-geo.conf.template:/etc/nginx/templates/duochess-local-geo.conf.template:ro" \
  -e GEO_LOCAL_EDGE_SECRET= nginx:1.27-alpine >/dev/null
port=$(docker port "$name" 80/tcp | cut -d: -f2)
url="http://127.0.0.1:$port"
for _ in $(seq 1 30); do
  if curl -fsS --max-time 1 "$url/play/shuffled-chess" >/dev/null 2>&1; then break; fi
  sleep 0.5
done
for lang in ru en; do
  query=''
  if [ "$lang" = en ]; then query='?lang=en'; fi
  curl -fsS --max-time 5 -D "$temp/headers" "$url/play/shuffled-chess$query" -o "$temp/page"
  grep -Fiq 'X-Robots-Tag: index, follow' "$temp/headers"
  grep -Fq "<html lang=\"$lang\"" "$temp/page"
  grep -Fq "rel=\"canonical\" href=\"https://duochess.ru/play/shuffled-chess$query\"" "$temp/page"
  for mode in team three-player four-player; do
    grep -Fq "action=create&amp;mode=$mode&amp;layout=shuffled" "$temp/page"
  done
  curl -fsS --max-time 5 "$url/rules/duo-clash$query" -o "$temp/clash"
  grep -Fq "<html lang=\"$lang\"" "$temp/clash"
  grep -Fq "rel=\"canonical\" href=\"https://duochess.ru/rules/duo-clash$query\"" "$temp/clash"
  grep -Fq 'action=quick&amp;mode=duo-clash' "$temp/clash"
  grep -Fq 'action=create&amp;mode=duo-clash' "$temp/clash"
  grep -Fq '1½:½' "$temp/clash"
  grep -Fq '5+0' "$temp/clash"
done
test "$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "$url/play/shuffled-chess.en.html")" = "301 $url/play/shuffled-chess?lang=en"
test "$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "$url/play/shuffled-chess/")" = "301 $url/play/shuffled-chess"
test "$(curl -sS -o /dev/null -w '%{http_code}' "$url/play/shuffled-chess-not-found")" = 404
echo 'OK: Nginx serves indexable RU/EN HTML, canonical and playable links; redirects aliases, unknown path is 404.'
