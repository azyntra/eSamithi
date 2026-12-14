#!/usr/bin/env bash
# Publish site/dist to https://esamithi.com (the public website).
#
# Same pattern as deploy-web.sh: each build lands in its own release folder
# and a symlink is flipped over it, so a half-uploaded release is never served
# and a rollback is one command. The films go to a shared media folder and are
# only re-sent when they change. nginx is reloaded, never restarted, and no
# other container is touched.
#
#   bash deploy/prod/deploy-site.sh                   # build, check, upload, flip, smoke
#   ENABLE_VHOST=1 bash deploy/prod/deploy-site.sh    # also install site.conf (after enable-site-tls.sh)
#   ROLLBACK=<sha> bash deploy/prod/deploy-site.sh    # flip back to an earlier release
#   DRY_RUN=1 bash deploy/prod/deploy-site.sh         # print what it would do
set -euo pipefail

HOST="${HOST:-ubuntu@141.147.75.132}"
KEY="${KEY:-$HOME/.ssh/esamithi_prod}"
BASE="${BASE:-/opt/esamithi-stack/certbot-www/site}"   # /var/www/certbot/site inside nginx
CONF_DIR="${CONF_DIR:-/opt/esamithi-stack/nginx}"
URL="${URL:-https://esamithi.com}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
SITE="$REPO_ROOT/site"
SHA="${SHA:-$(git -C "$REPO_ROOT" rev-parse --short=12 HEAD)}"
# Built from uncommitted work? Say so in the release name.
[ -n "$(git -C "$REPO_ROOT" status --porcelain -- site deploy/prod/privacy)" ] && SHA="$SHA-wip$(date +%m%d%H%M)"
SSH=(ssh -i "$KEY" -o BatchMode=yes -o ConnectTimeout=20 "$HOST")

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
run() { if [ "${DRY_RUN:-0}" = "1" ]; then echo "DRY: ${*}"; else "$@"; fi; }

if [ -n "${ROLLBACK:-}" ]; then
  say "Rolling back to $ROLLBACK"
  run "${SSH[@]}" "set -e
    test -d '$BASE/releases/$ROLLBACK' || { echo 'no such release'; ls '$BASE/releases'; exit 1; }
    sudo ln -sfn 'releases/$ROLLBACK' '$BASE/current.tmp' && sudo mv -Tf '$BASE/current.tmp' '$BASE/current'
    readlink '$BASE/current'"
  curl -fsS -o /dev/null -w 'home %{http_code}\n' "$URL/" || true
  exit 0
fi

say "Building site/dist and checking it"
run bash -c "cd '$SITE' && npm run media && npm run build && npm run check:site"

say "Uploading release $SHA"
if [ "${DRY_RUN:-0}" = "1" ]; then
  echo "DRY: tar site/dist (without media/) | ssh $HOST 'extract into $BASE/releases/$SHA'"
else
  COPYFILE_DISABLE=1 tar -C "$SITE/dist" --exclude ./media -cf - . | "${SSH[@]}" "set -e
    sudo mkdir -p '$BASE/releases/$SHA'
    sudo tar -C '$BASE/releases/$SHA' --no-same-owner -xf - 2>/dev/null
    sudo chown -R root:root '$BASE/releases/$SHA'
    sudo chmod -R a+rX '$BASE/releases/$SHA'"
fi

say "Films and posters (only files that changed are sent)"
# The server has no rsync: compare checksums and send only what differs.
if [ "${DRY_RUN:-0}" = "1" ]; then
  echo "DRY: send changed files from site/public/media to $BASE/media"
else
  remote=$("${SSH[@]}" "sudo mkdir -p '$BASE/media' && cd '$BASE/media' && md5sum * 2>/dev/null || true")
  changed=()
  for f in "$SITE"/public/media/*; do
    n=$(basename "$f"); sum=$(md5 -q "$f" 2>/dev/null || md5sum "$f" | cut -d' ' -f1)
    grep -q "^$sum  $n\$" <<<"$remote" || changed+=("$n")
  done
  if [ ${#changed[@]} -eq 0 ]; then echo "media unchanged"; else
    echo "sending: ${changed[*]}"
    COPYFILE_DISABLE=1 tar -C "$SITE/public/media" -cf - "${changed[@]}" | "${SSH[@]}" "set -e
      sudo tar -C '$BASE/media' --no-same-owner -xf - 2>/dev/null
      sudo chmod -R a+rX '$BASE/media'"
  fi
fi

say "Flipping the symlink"
run "${SSH[@]}" "set -e
  sudo ln -sfn 'releases/$SHA' '$BASE/current.tmp'
  sudo mv -Tf '$BASE/current.tmp' '$BASE/current'
  readlink '$BASE/current'
  # keep the five most recent releases (each is a few MB)
  sudo sh -c \"ls -dt '$BASE'/releases/* | tail -n +6 | xargs -r rm -rf\""

if [ "${ENABLE_VHOST:-0}" = "1" ]; then
  say "Installing site.conf (nginx -t, then reload)"
  if [ "${DRY_RUN:-0}" = "1" ]; then
    echo "DRY: copy site-headers.inc + site.conf.disabled -> $CONF_DIR, nginx -t, reload"
  else
    scp -i "$KEY" -o BatchMode=yes \
      "$REPO_ROOT/deploy/prod/nginx/site-headers.inc" \
      "$REPO_ROOT/deploy/prod/nginx/site.conf.disabled" "$HOST:/tmp/"
    "${SSH[@]}" "set -e
      sudo docker exec esamithi-stack-nginx-1 test -f /etc/letsencrypt/live/esamithi.com/fullchain.pem || { echo '✗ no certificate yet: run enable-site-tls.sh on the server first'; exit 1; }
      sudo cp /tmp/site-headers.inc '$CONF_DIR/site-headers.inc'
      sudo cp /tmp/site.conf.disabled '$CONF_DIR/site.conf'
      rm -f /tmp/site-headers.inc /tmp/site.conf.disabled
      if ! sudo docker exec esamithi-stack-nginx-1 nginx -t; then
        sudo rm -f '$CONF_DIR/site.conf'; echo '✗ nginx -t failed: site.conf removed again, nothing reloaded'; exit 1
      fi
      sudo docker exec esamithi-stack-nginx-1 nginx -s reload
      echo 'nginx reloaded'"
  fi
fi

say "Smoke"
if [ "${DRY_RUN:-0}" = "1" ]; then echo "DRY: curl $URL"; exit 0; fi
for p in / /si/ /demo/ /download/ /privacy/ /media/office-16x9.jpg; do
  printf '%-26s %s\n' "GET $p" "$(curl -s -o /dev/null -w '%{http_code}' "$URL$p" || true)"
done
printf '%-26s %s\n' "GET /nope/ (want 404)" "$(curl -s -o /dev/null -w '%{http_code}' "$URL/nope/" || true)"
echo "GET https://api.esamithi.com/api/v1/health -> $(curl -s -o /dev/null -w '%{http_code}' https://api.esamithi.com/api/v1/health || true)   (must stay 200)"
echo "GET https://app.esamithi.com/ -> $(curl -s -o /dev/null -w '%{http_code}' https://app.esamithi.com/ || true)   (must stay 200)"
