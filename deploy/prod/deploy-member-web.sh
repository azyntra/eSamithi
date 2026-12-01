#!/usr/bin/env bash
# Publish the member website for iPhone (docs/MEMBER-PWA-REQUIREMENTS.md §2.2).
#
#   TARGET=testbed bash deploy/prod/deploy-member-web.sh   # console.esamithi.com/iphone/
#   TARGET=prod    bash deploy/prod/deploy-member-web.sh   # https://m.esamithi.com
#   ENABLE_VHOST=1 …                                       # first time: install the nginx config
#   ROLLBACK=<build> …                                     # flip back to an earlier release
#   DRY_RUN=1 …                                            # print what it would do
#
# Same shape as deploy-web.sh: each build lands in its own release folder and
# a relative symlink is flipped over it (atomic, one-step rollback); content-
# hashed code and fonts go to a pool every release adds to, so a phone still
# on the previous version can open screens it hasn't loaded yet. nginx is
# reloaded, never restarted, and the API and database are never touched.
#
# Production needs CONFIRM=member-web, like the other prod scripts.
set -euo pipefail

TARGET="${TARGET:-testbed}"
REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
case "$TARGET" in
  testbed)
    HOST="${HOST:-root@212.227.103.150}"
    SSH=(ssh -o BatchMode=yes -o ConnectTimeout=20 "$HOST")
    SCP=(scp -o BatchMode=yes)
    BASE=/opt/esamithi/app/member            # = /srv/app/member in the nginx container
    CONF_DIR=/opt/esamithi/nginx
    NGINX=esamithi-nginx-1
    URL=https://console.esamithi.com/iphone
    VHOST_SRC="$REPO_ROOT/deploy/testbed/nginx/console.conf.disabled"
    VHOST_DST=console.conf
    SUDO=""
    ;;
  prod)
    if [ "${CONFIRM:-}" != "member-web" ] && [ -z "${ROLLBACK:-}" ] && [ "${DRY_RUN:-0}" != "1" ]; then
      echo "Production: run with CONFIRM=member-web (or DRY_RUN=1 to preview)"; exit 1
    fi
    HOST="${HOST:-ubuntu@141.147.75.132}"
    KEY="${KEY:-$HOME/.ssh/esamithi_prod}"
    SSH=(ssh -i "$KEY" -o BatchMode=yes -o ConnectTimeout=20 "$HOST")
    SCP=(scp -i "$KEY" -o BatchMode=yes)
    BASE=/opt/esamithi-stack/certbot-www/member  # = /var/www/certbot/member in the nginx container
    CONF_DIR=/opt/esamithi-stack/nginx
    NGINX=esamithi-stack-nginx-1
    URL=https://m.esamithi.com
    VHOST_SRC="$REPO_ROOT/deploy/prod/nginx/member.conf.disabled"
    VHOST_DST=member.conf
    SUDO=sudo
    ;;
  *) echo "TARGET must be testbed or prod"; exit 1 ;;
esac
DIST="$REPO_ROOT/mobile/web-build/$TARGET"

say() { printf '\n\033[1m%s\033[0m\n' "$*"; }
run() { if [ "${DRY_RUN:-0}" = "1" ]; then echo "DRY: ${*}"; else "$@"; fi; }

if [ -n "${ROLLBACK:-}" ]; then
  say "Rolling back $TARGET to $ROLLBACK"
  run "${SSH[@]}" "set -e
    test -d '$BASE/releases/$ROLLBACK' || { echo 'no such release'; ls '$BASE/releases'; exit 1; }
    $SUDO ln -sfn 'releases/$ROLLBACK' '$BASE/current.tmp' && $SUDO mv -Tf '$BASE/current.tmp' '$BASE/current'
    readlink '$BASE/current'"
  exit 0
fi

say "Building the $TARGET site"
run node "$REPO_ROOT/mobile/scripts/build-member-web.mjs" "$TARGET"
BUILD="$(node -pe "require('$DIST/build.json').build" 2>/dev/null || echo dry-run)"

say "Uploading release $BUILD"
if [ "${DRY_RUN:-0}" = "1" ]; then
  echo "DRY: tar $DIST | ssh $HOST 'extract into $BASE/releases/$BUILD'"
else
  COPYFILE_DISABLE=1 tar --no-xattrs -C "$DIST" -cf - . | "${SSH[@]}" "set -e
    $SUDO mkdir -p '$BASE/releases/$BUILD'
    $SUDO tar -C '$BASE/releases/$BUILD' -xf -
    $SUDO chown -R root:root '$BASE/releases/$BUILD'
    $SUDO chmod -R a+rX '$BASE'"
fi

say "Adding this release's code and fonts to the pool"
run "${SSH[@]}" "set -e
  $SUDO mkdir -p '$BASE/pool/_expo' '$BASE/pool/assets'
  $SUDO cp -an '$BASE/releases/$BUILD/_expo/.' '$BASE/pool/_expo/'
  $SUDO cp -an '$BASE/releases/$BUILD/assets/.' '$BASE/pool/assets/' 2>/dev/null || true
  $SUDO chmod -R a+rX '$BASE/pool'"

say "Flipping the symlink"
run "${SSH[@]}" "set -e
  $SUDO ln -sfn 'releases/$BUILD' '$BASE/current.tmp'
  $SUDO mv -Tf '$BASE/current.tmp' '$BASE/current'
  readlink '$BASE/current'
  # keep the five most recent releases; drop pool files none of them contains
  $SUDO sh -c \"ls -dt '$BASE'/releases/* | tail -n +6 | xargs -r rm -rf\"
  cd '$BASE/pool'
  $SUDO find . -type f | while read -r f; do
    ls '$BASE'/releases/*/\"\$f\" >/dev/null 2>&1 || $SUDO rm -f \"\$f\"
  done
  echo \"pool files: \$(find . -type f | wc -l)\""

if [ "${ENABLE_VHOST:-0}" = "1" ]; then
  say "Installing the nginx config (reload, no restart)"
  if [ "${DRY_RUN:-0}" = "1" ]; then
    echo "DRY: copy member-headers.inc + $(basename "$VHOST_SRC") -> $CONF_DIR/$VHOST_DST, nginx -t, reload"
  else
    "${SCP[@]}" "$REPO_ROOT/deploy/prod/nginx/member-headers.inc" "$VHOST_SRC" "$HOST:/tmp/"
    "${SSH[@]}" "set -e
      STAMP=\$(date +%Y%m%d%H%M)
      [ -f '$CONF_DIR/$VHOST_DST' ] && $SUDO cp '$CONF_DIR/$VHOST_DST' '$CONF_DIR/$VHOST_DST.bak-'\$STAMP || true
      $SUDO cp /tmp/member-headers.inc '$CONF_DIR/member-headers.inc'
      $SUDO cp '/tmp/$(basename "$VHOST_SRC")' '$CONF_DIR/$VHOST_DST'
      rm -f /tmp/member-headers.inc '/tmp/$(basename "$VHOST_SRC")'
      if ! $SUDO docker exec $NGINX nginx -t; then
        echo 'nginx -t failed: restoring the previous config'
        [ -f '$CONF_DIR/$VHOST_DST.bak-'\$STAMP ] && $SUDO cp '$CONF_DIR/$VHOST_DST.bak-'\$STAMP '$CONF_DIR/$VHOST_DST' || $SUDO rm -f '$CONF_DIR/$VHOST_DST'
        exit 1
      fi
      $SUDO docker exec $NGINX nginx -s reload
      echo 'nginx reloaded'"
  fi
fi

say "Smoke"
if [ "${DRY_RUN:-0}" = "1" ]; then echo "DRY: curl $URL/"; exit 0; fi
check() { printf '%-48s %s\n' "$1" "$(curl -s -o /dev/null -w '%{http_code}' "$1" || true)"; }
check "$URL/"
check "$URL/sw.js"
check "$URL/manifest.webmanifest"
check "$URL/icons/apple-touch-icon.png"
ORIGIN="$(printf '%s' "$URL" | sed -E 's#(https://[^/]+).*#\1#')"
check "$ORIGIN/api/v1/health"
echo "served build: $(curl -s "$URL/" | grep -o 'esamithi-build" content="[^"]*' | cut -d'"' -f3)   (expected $BUILD)"
