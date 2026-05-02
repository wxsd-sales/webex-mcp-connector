# Cloudflare named tunnel (stable subdomain)

Use this when you want a stable hostname (so `WEBEX_REDIRECT_URI` does not
have to change between runs). Requires that you own a domain that is on
Cloudflare DNS.

> **DNS warning.** This will create a CNAME on your zone. The script below
> stops short of running `cloudflared tunnel route dns` for production
> domains; run it manually after reviewing.

## 1. One-time setup

```bash
cloudflared tunnel login                        # opens browser, picks zone
cloudflared tunnel create webex-mcp-bridge      # writes credentials JSON
```

## 2. Configure (`~/.cloudflared/config.yml`)

```yaml
tunnel: webex-mcp-bridge
credentials-file: /home/me/.cloudflared/<UUID>.json
ingress:
  - hostname: webex-bridge.example.com
    service: http://localhost:3000
  - service: http_status:404
```

## 3. Bind a hostname (manual; review the change before running)

```bash
cloudflared tunnel route dns webex-mcp-bridge webex-bridge.example.com
```

## 4. Run the tunnel

```bash
cloudflared tunnel run webex-mcp-bridge
```

Now point your `.env`:

```ini
WEBEX_REDIRECT_URI=https://webex-bridge.example.com/oauth/callback
```

…and register the same URL in the Webex Developer Portal for your Integration.
