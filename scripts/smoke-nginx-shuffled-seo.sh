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
  curl -fsS --max-time 5 -D "$temp/headers" "$url/achievements$query" -o "$temp/page"
  grep -Fiq 'X-Robots-Tag: index, follow' "$temp/headers"
  grep -Fq "rel=\"canonical\" href=\"https://duochess.ru/achievements$query\"" "$temp/page"
  grep -Fq 'id="piece-16-3"' "$temp/page"
  curl -fsS --max-time 5 -A 'TelegramBot' -D "$temp/headers" "$url/lobby/SHARE_TEST_ID$query" -o "$temp/page"
  grep -Fiq 'X-Robots-Tag: noindex, follow' "$temp/headers"
  grep -Fq "<html lang=\"$lang\"" "$temp/page"
  grep -Fq 'name="robots" content="noindex, follow"' "$temp/page"
  grep -Fq 'property="og:image" content="https://duochess.ru/og-image-v2.png"' "$temp/page"
  if grep -Eq 'SHARE_TEST_ID|rel="canonical"|hreflang=|application/ld\+json' "$temp/page"; then
    echo "Unexpected private share metadata ($lang)" >&2
    exit 1
  fi
done
test "$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "$url/play/shuffled-chess.en.html")" = "301 $url/play/shuffled-chess?lang=en"
test "$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "$url/play/shuffled-chess/")" = "301 $url/play/shuffled-chess"
test "$(curl -sS -o /dev/null -w '%{http_code}' "$url/play/shuffled-chess-not-found")" = 404
curl -fsS --max-time 5 -A 'facebookexternalhit/1.1' -D "$temp/headers" "$url/og-image-v2.png" -o "$temp/social.png"
grep -Fiq 'Content-Type: image/png' "$temp/headers"
cmp "$temp/social.png" "$root/client/dist/og-image-v2.png"
test "$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "$url/achievements.en.html")" = "301 $url/achievements?lang=en"
test "$(curl -sS -o /dev/null -w '%{http_code} %{redirect_url}' "$url/achievements/")" = "301 $url/achievements"
curl -fsS --max-time 5 -D "$temp/headers" "$url/collection/v1/social/16-3.jpg" -o "$temp/piece.jpg"
grep -Fiq 'Content-Type: image/jpeg' "$temp/headers"
cmp "$temp/piece.jpg" "$root/client/dist/collection/v1/social/16-3.jpg"
for shell in spa-shell.html spa-shell.en.html; do
  test "$(curl -sS -o /dev/null -w '%{http_code}' "$url/$shell")" = 404
done
echo 'OK: Nginx serves public SEO and private noindex metadata in RU/EN, the PNG as a direct 200, and no direct SPA-shell URLs.'
