# Independent external availability monitoring

Configured and verified on 4 December 2026, Europe/Istanbul.

- Provider: UptimeRobot Free; account/alert recipient: `hsynemanet@gmail.com`.
- Monitor: `arenaturka.com`, ID `804910613`.
- Dashboard: https://dashboard.uptimerobot.com/monitors/804910613
- Target: `https://arenaturka.com/`, HTTP/S monitoring every five minutes.
- The dashboard currently identifies the checking region as North America.
- Email alerts report confirmed downtime and subsequent recovery.
- No public status page, paid upgrade, SMS or voice subscription was enabled.

The monitor runs outside the ArenaTurka server and the Mac. It requires neither
the Mac nor Codex to remain open. The provider sends alerts independently; it
does not use the site's Brevo credentials, mail queue or host notification service.
No deployment, server restart, DNS/firewall edit or application code change was
needed. Canonical Git, the GitHub copy and the existing release gates are unchanged.

## Verification

The provider's dashboard showed **Up**, a completed external check, the configured
five-minute interval and the `hsynemanet` alert contact. Its built-in test sent
both `TEST: Monitor is DOWN: arenaturka.com` and
`TEST: Monitor is UP: arenaturka.com`; both arrived in the recipient's Gmail inbox
at 16:43 Istanbul time. These were synthetic provider test notifications, not a
real outage. Live application health remained healthy and the homepage returned
HTTP 200. Account activation was completed; the original activation email needs
no further action. No activation/login tokens or account credentials are stored
in Git.

## Scope and limits

This monitors public homepage availability, not every article, login, payment,
background job or backup. Five-minute polling is not an immediate-delivery SLA;
confirmation, provider or email delays can add time, and very short interruptions
can fall between checks. The current homepage response is `private, no-cache`
and Cloudflare reported `DYNAMIC` during setup. If a future change caches HTML
at the edge, review whether a separate uncached application check is needed.

The existing internal Site Health, Docker checks and backup notifications remain
complementary. SSL-expiry, domain-expiry and slow-response alert upgrades were not
enabled. Do not describe this setup as monitoring all regions or all application
functions, and do not shut down production to test alerts.

## Management and recovery

Use the dashboard above to inspect incidents, edit alert contacts, send a built-in
test notification or pause monitoring. Use the provider's normal account login
or recovery flow with `hsynemanet@gmail.com`; do not save authentication links in
documentation or logs. Changing notification addresses requires verifying the new
destination and testing delivery. Review the monitor and send a test after account
or email changes. Disabling this monitor only stops external checks/alerts; it
does not alter the site, deployments, Git copy or data backups.

Before adding another service or monitor, inspect this one to avoid duplicate
alerts. Provider reference: https://uptimerobot.com/quick-monitor-setup/
