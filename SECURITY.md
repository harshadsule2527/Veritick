# Reporting security issues

If you find a vulnerability, use **Security → Report a vulnerability** on
[Veritick on GitHub](https://github.com/harshadsule2527/Veritick/security)
when available. If the button is missing, open a public issue asking the
maintainer for a private contact channel. Keep all technical details private.

In the private report, include the affected commit, configuration, impact and
minimal reproduction using dummy data. Omit passwords, session cookies, API
keys, authenticator secrets, broker identifiers and database files.

## If credentials may have leaked

Disable live trading and webhooks, revoke affected credentials at the provider,
and check open orders and positions directly with the broker. The kill switch
blocks new orders but does not close existing positions.

Keep `.env`, the data directory and backups out of version control. Use HTTPS
for deployments and review the [deployment guide](docs/DEPLOY.md) before
connecting a broker.
