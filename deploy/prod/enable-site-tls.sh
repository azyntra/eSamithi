#!/usr/bin/env bash
# esamithi.com + www.esamithi.com (the public website, spec D3) — issue the
# Let's Encrypt certificate. Run ON the prod server from /opt/esamithi-stack
# after both DNS A records point here. The challenge is answered by the
# default port-80 vhost (esamithi.conf), so nothing needs enabling first.
#
#   DRY_RUN=1 ./enable-site-tls.sh   # validate the challenge with the LE staging CA
#   ./enable-site-tls.sh             # issue the certificate (lineage "esamithi.com")
#
# The site vhost itself is installed by deploy-site.sh (ENABLE_VHOST=1), with
# an nginx reload rather than a restart. Like enable-app-tls.sh this never
# touches the renewal cron: the existing `certbot renew` covers every lineage.
set -euo pipefail
cd "$(dirname "$0")"
DOMAINS=(esamithi.com www.esamithi.com)
EMAIL="${CERTBOT_EMAIL:-azyntra@gmail.com}"
MYIP=$(curl -s https://api.ipify.org || curl -s http://api.ipify.org)

echo "── DNS check"
for d in "${DOMAINS[@]}"; do
  RESOLVED=$(getent hosts "$d" | awk '{print $1}' | head -1 || true)
  if [ "$RESOLVED" != "$MYIP" ]; then
    echo "✗ $d resolves to '$RESOLVED' but this server is '$MYIP'. Fix DNS and retry."
    exit 1
  fi
  echo "✓ $d → $MYIP"
done

echo "── Challenge path through the running nginx"
mkdir -p certbot-www/.well-known/acme-challenge
for d in "${DOMAINS[@]}"; do
  PROBE="probe-$(date +%s)-$RANDOM"
  echo "$PROBE" | sudo tee "certbot-www/.well-known/acme-challenge/$PROBE" >/dev/null
  GOT=$(curl -s "http://$d/.well-known/acme-challenge/$PROBE" || true)
  sudo rm -f "certbot-www/.well-known/acme-challenge/$PROBE"
  if [ "$GOT" != "$PROBE" ]; then
    echo "✗ nginx does not serve /.well-known/acme-challenge/ for $d (got '$GOT')."
    exit 1
  fi
  echo "✓ challenge path OK for $d"
done

EXTRA=()
if [ "${DRY_RUN:-0}" = "1" ]; then EXTRA+=(--dry-run); echo "── DRY RUN against the staging CA"; else echo "── Issuing certificate"; fi
sudo docker run --rm \
  -v esamithi-stack_certs:/etc/letsencrypt \
  -v "$PWD/certbot-www":/var/www/certbot \
  certbot/certbot certonly --webroot -w /var/www/certbot --cert-name esamithi.com \
  -d esamithi.com -d www.esamithi.com --email "$EMAIL" --agree-tos --no-eff-email --non-interactive "${EXTRA[@]}"

if [ "${DRY_RUN:-0}" = "1" ]; then echo "Dry run finished."; exit 0; fi

echo "── Certificates in the volume"
sudo docker run --rm -v esamithi-stack_certs:/etc/letsencrypt certbot/certbot certificates 2>/dev/null | grep -E "Certificate Name|Domains|Expiry"
echo "Certificate ready. Next, from your machine: ENABLE_VHOST=1 bash deploy/prod/deploy-site.sh"
