#!/usr/bin/env bash
# Quick (anonymous, ephemeral) Cloudflare tunnel.
# Exposes your local bridge over a *.trycloudflare.com URL printed at startup.
# - No DNS changes are made.
# - The URL changes on every run; update WEBEX_REDIRECT_URI in .env to match
#   if you want OAuth callbacks to reach the tunneled host.
# - Press Ctrl+C to stop.
set -euo pipefail

PORT="${BRIDGE_PORT:-3000}"

if ! command -v cloudflared >/dev/null 2>&1; then
  echo "cloudflared is not installed. See https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/install-and-setup/installation/" >&2
  exit 1
fi

echo "Starting Cloudflare quick tunnel for http://localhost:${PORT}"
echo "When the tunnel prints its public URL, copy it into WEBEX_REDIRECT_URI="
echo "and register <url>/oauth/callback as the redirect URI in your Webex Integration."
exec cloudflared tunnel --url "http://localhost:${PORT}"
