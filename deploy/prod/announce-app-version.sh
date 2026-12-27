#!/usr/bin/env bash
# Tell members' phones that a new eSamithi app version is live on Google Play.
# Run this only AFTER Play shows the version as available to everyone (100%
# rollout): older phones cannot use the app until they update.
#
#   bash deploy/prod/announce-app-version.sh 1.7.0                 # dry run
#   CONFIRM=announce bash deploy/prod/announce-app-version.sh 1.7.0
#   CONFIRM=announce NOTIFY=0 bash deploy/prod/announce-app-version.sh 1.7.0   # popup only, no push
#   CONFIRM=announce bash deploy/prod/announce-app-version.sh off              # stop asking
#
# Phones below the version must update: the popup has no "Later". With NOTIFY=1 (default) members on
# an older build also get one push, once per version.
set -euo pipefail

VERSION="${1:-}"
HOST="${HOST:-ubuntu@141.147.75.132}"
KEY="${KEY:-$HOME/.ssh/esamithi_prod}"
STACK="${STACK:-/opt/esamithi-stack}"
SSH=(ssh -i "$KEY" -o BatchMode=yes -o ConnectTimeout=20 "$HOST")

if [ "$VERSION" != "off" ] && ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "usage: [CONFIRM=announce] [NOTIFY=0] bash $0 <x.y.z | off>" >&2
  exit 2
fi

if [ "$VERSION" = "off" ]; then
  ARGS="--off"
else
  ARGS="--latest $VERSION --minimum $VERSION"
  [ "${NOTIFY:-1}" = "1" ] && ARGS="$ARGS --notify"
fi
[ "${CONFIRM:-}" = "announce" ] || ARGS="$ARGS --dry-run"

"${SSH[@]}" "cd '$STACK' && sudo docker compose exec -T api node scripts/announceAppVersion.js $ARGS"
[ "${CONFIRM:-}" = "announce" ] || echo "Dry run. Re-run with CONFIRM=announce to apply."
