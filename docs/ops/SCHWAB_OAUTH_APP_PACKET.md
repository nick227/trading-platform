# Schwab commercial OAuth application packet

Copy-paste fields for **Trader API – Commercial**. File this before promising Schwab in the product. Personal / Individual apps are single-user and must not onboard CadenceDesk members.

Portal: https://developer.schwab.com/products/trader-api--commercial  
Contact: TraderAPI@Schwab.com  
Ops checklist: `docs/ops/BROKER_ONBOARDING_CHECKLIST.md` §2

Replace bracketed values before submit. Do not put secrets in git.

---

## Account and product

| Field | Paste |
|---|---|
| Account type | Commercial / Third-Party Application (not Individual) |
| Product name | CadenceDesk |
| Website | https://cadencedesk.app |
| Support email | support@cadencedesk.app |
| Legal entity | CadenceDesk (closed beta; final legal entity details published before general availability) — replace with `[YOUR LEGAL ENTITY / LLC NAME]` when counsel publishes it |
| Environment | Production commercial app, plus a staging callback once the staging host is known |

## Application description

```text
CadenceDesk is a multi-user web workspace for self-directed US equity and ETF traders. Users plan daily trade windows, size positions to personal dollar risk limits, receive alerts when chosen price levels hit, and review rule adherence after the close.

This release is read-only. After a user authorizes CadenceDesk, we read that user’s own account identifiers, balances, positions, open orders, and executions so journaling, daily loss limits, and session review can use what actually filled. CadenceDesk does not place, route, modify, or cancel orders. Order execution is not enabled in this release.

Authentication is OAuth 2.0 authorization-code only. We never collect or store Schwab passwords. Access and refresh tokens are encrypted at rest (AES-256-GCM) and scoped to the owning CadenceDesk user. Disconnecting Schwab wipes those stored tokens.

If market-data products are granted, quotes stay inside the authenticating user’s session. We do not pool, cache across users, or redistribute broker-authenticated market data.
```

## Callback URLs

HTTPS only. Exact string match, including scheme, host, path, and trailing slash. Always send `redirect_uri`. Do not register `http://localhost` or `https://127.0.0.1` for this multi-user web app.

| Environment | Callback URL |
|---|---|
| Production | `https://cadencedesk.app/api/connections/oauth/schwab/callback` |
| Staging | `https://<staging-app-host>/api/connections/oauth/schwab/callback` |
| Local commercial test | A public HTTPS tunnel URL, registered exactly |

`SCHWAB_OAUTH_REDIRECT_URI` must equal the registered callback character-for-character.

OAuth endpoints:

- Authorize: `https://api.schwabapi.com/v1/oauth/authorize`
- Token: `https://api.schwabapi.com/v1/oauth/token`

Token POST uses HTTP Basic (`client_id:client_secret`) and `application/x-www-form-urlencoded`.

The callback route is the proposed contract. It is not mounted yet; register these URIs only when that path is chosen in code.

## Requested scopes and permissions

Paste as the access request. Confirm exact Schwab product names in the portal; do not request order-entry products.

```text
Read-only Trader API access for the authenticating user’s own accounts:
- account numbers and account identifiers
- balances and buying power
- positions
- open and recent orders (read)
- transactions / executions (read)

Not requested in this release:
- order placement, replacement, or cancellation
- transferring funds
- sharing one user’s account or market data with any other user
```

If the portal forces a market-data product, add:

```text
Market data, if granted, is displayed only to the authenticating user in that user’s CadenceDesk session. CadenceDesk does not pool, cache across accounts, or redistribute Schwab market data.
```

## 7-day refresh-token handling

| Token | Lifetime | Renewal |
|---|---|---|
| Access token | 30 minutes | Refresh grant |
| Refresh token | 7 days from creation | Full browser authorization-code login after expiry |

```text
CadenceDesk stores accessExpiresAt and refreshExpiresAt on the user’s BrokerConnection. Access tokens are refreshed several minutes before the 30-minute expiry. A refresh does not extend the 7-day refresh ceiling unless Schwab’s commercial terms say otherwise.

When refreshExpiresAt is within 48 hours, or already past, an active Schwab connection shows a reconnect warning. After refresh expiry, sync stops, imported fills stay on the journal, and the user must complete Schwab login again. A failed refresh fails closed; a spent refresh token is not retried in a loop. Disconnect wipes encryptedAccessToken and encryptedRefreshToken.
```

## Data-storage attestation

```text
CadenceDesk stores only what this user’s journaling and risk tracking need:
- connection metadata: provider, environment, Schwab account identifier, granted scopes, token expiry times, connection status
- encrypted OAuth access and refresh tokens (AES-256-GCM), scoped to the owning user
- imported executions, positions, and open orders for that user
- unplanned broker imports that do not match a planned calendar block
- any “I use a mental stop” acknowledgment the user submits

We do not store Schwab passwords. Tokens are not written to client bundles or logs. Disconnecting Schwab deletes stored tokens for that connection. Deleting the CadenceDesk account revokes sessions and broker tokens and queues removal of personal data, including imported broker records, subject to records we must keep for security or law.

Order execution is not enabled in this release. Stored tokens are not used to place orders. Quotes fetched with a user’s credentials, if market data is later enabled, are not written to shared tables or shown to any other user.
```

## Review request

```text
Please share the expected commercial compliance and security review timeline, and any required exchange subscriber disclosures or agreements. We will not onboard external users through a personal Schwab developer app.
```

## Environment variables (after approval)

Set on the API. Do not commit values.

| Variable | Purpose |
|---|---|
| `SCHWAB_OAUTH_CLIENT_ID` | Portal App Key |
| `SCHWAB_OAUTH_CLIENT_SECRET` | Portal Secret |
| `SCHWAB_OAUTH_REDIRECT_URI` | Exact registered callback |
| `ENCRYPTION_KEY` or `ENCRYPTION_KEY_CURRENT` | AES-256-GCM token encryption |

Until partner credentials exist, Schwab connect stays disabled even if a client id is present.
