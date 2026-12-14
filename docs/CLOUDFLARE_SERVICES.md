# Cloudflare Web Analytics and Turnstile

ArenaTurka uses Cloudflare Web Analytics as an optional privacy-oriented page-performance beacon and Turnstile as optional anti-bot verification on public comment forms. Web Analytics runs only on the canonical `arenaturka.com` host and public pages. Existing Google Analytics remains unchanged.

Create a Turnstile widget for `arenaturka.com` with the managed challenge mode. If enabling Turnstile, store its site key and secret in `/opt/arenaturka-astro/.cloudflare-services.env`, owned by the deployment user with mode 0600:

```dotenv
CF_TURNSTILE_SITE_KEY=...
CF_TURNSTILE_SECRET_KEY=...
CF_WEB_ANALYTICS_TOKEN=...
```

The Web Analytics token comes from the Cloudflare Web Analytics beacon snippet. It is sent to visitors' browsers as the beacon identifier. Turnstile's site key is public and rendered only when both Turnstile values are present. The Turnstile secret stays server-side; only the web process receives it. Verification fails closed when configured and checks success, hostname `arenaturka.com`, and action `comment`.

After adding or rotating values, restart the web service through the canonical release process. Never commit this environment file or copy it into an image. The canonical server source export includes it when present; Drive recovery snapshots also cover dot-env files.
