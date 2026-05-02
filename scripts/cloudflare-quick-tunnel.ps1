# Quick (anonymous, ephemeral) Cloudflare tunnel.
# Exposes your local bridge over a *.trycloudflare.com URL printed at startup.
# - No DNS changes are made.
# - The URL changes on every run; update WEBEX_REDIRECT_URI in .env to match
#   if you want OAuth callbacks to reach the tunneled host.
# - Press Ctrl+C to stop.

$ErrorActionPreference = "Stop"

$port = if ($env:BRIDGE_PORT) { $env:BRIDGE_PORT } else { "3000" }

if (-not (Get-Command cloudflared -ErrorAction SilentlyContinue)) {
    Write-Error "cloudflared is not installed. Install it from https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/install-and-setup/installation/"
}

Write-Host "Starting Cloudflare quick tunnel for http://localhost:$port" -ForegroundColor Cyan
Write-Host "When the tunnel prints its public URL, copy it into WEBEX_REDIRECT_URI=" -ForegroundColor Yellow
Write-Host "and add the same URL (with /oauth/callback appended) to your Webex Integration." -ForegroundColor Yellow
cloudflared tunnel --url "http://localhost:$port"
