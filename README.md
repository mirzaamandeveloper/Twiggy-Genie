# Twiggy Genie

Twiggy Genie is an AI-powered food-ordering project. The product goal is to let
people order through natural language in Twiggy's chat or from an external
MCP-compatible assistant. The full requirements are preserved in
[`docs/BRIEF.md`](./docs/BRIEF.md).

## Current status

The P0 foundation, P1 database/authentication work, P2 Commerce REST API, and
P3 stateless MCP endpoint/tools are implemented. P4 Stages 1–3 provide the
server-only Gemini provider, authenticated streaming chat backend, secure MCP
client bridge, and server-enforced explicit order approval. The chat UI is not
implemented.

The app is not deployed. The conversational UI and ordering product UI are not
implemented; this API does not place orders through an external delivery
service.

Live URL: not deployed.

## Stack

- Node.js v23.8.0
- Next.js App Router, React, and strict TypeScript
- Neon PostgreSQL, `@neondatabase/serverless`, and Drizzle ORM/Kit
- Zod request and environment validation
- Argon2id password hashing
- Tailwind CSS, ESLint, Vitest, and Playwright

## Local setup

Use Node.js v23.8.0, then install dependencies and start the app:

```powershell
npm install
npm run dev
```

Open <http://localhost:3000>. Copy `.env.example` to `.env.local` and set both
database variables to separate Neon branches. `DATABASE_URL` is the
development target; `TEST_DATABASE_URL` is the test target. Both must be
PostgreSQL URLs with an SSL mode of `require`, `verify-ca`, or `verify-full`.
Set `AUTH_SECRET` to a random value of at least 32 bytes; the server derives
the encryption key used for chat order approval handles from it.
For the Gemini provider, set `GOOGLE_GENERATIVE_AI_API_KEY` and
`GOOGLE_GENERATIVE_AI_MODEL` in `.env.local`; the server-only smoke check is
`npm run gemini:smoke`. It reports only the configured model identifier,
connection status, and a sanitized error. The documented model is
`gemini-3.5-flash-lite`. Google deprecated `gemini-2.5-flash` and automatically
routes requests using that identifier to `gemini-3.5-flash-lite`; set the new
identifier explicitly to avoid relying on that automatic route.
Set `APP_URL` to the exact public origin in production. The MCP endpoint uses
`MCP_ALLOWED_HOSTS` (comma-separated hostnames, without ports) and
`MCP_ALLOWED_ORIGINS` (comma-separated exact HTTP(S) origins); when omitted,
production derives them from `APP_URL` and fails closed if no host is
configured. Cookie-authenticated mutations reject missing or cross-origin
`Origin` headers. The application never logs environment variable values.
Keep `.env.local` untracked; it is ignored by Git.

Evaluation-token issuance is disabled by default. To enable it explicitly for
a controlled evaluation, set the server-only `EVALUATION_TOKEN_ISSUANCE_ENABLED`
environment variable to exactly `true`; omit it or set it to `false` to keep
issuance disabled. Other values fail closed. Do not prefix this setting with
`NEXT_PUBLIC_`.

Production rate-limited endpoints require a trusted proxy configuration:
provide a random `TRUSTED_PROXY_SECRET` of at least 32 bytes. The trusted
proxy must strip any inbound `x-twiggy-proxy-secret` header, inject its own
matching value, and overwrite `x-forwarded-for` with exactly one validated
client IP. Do not log the proxy secret header. Without a valid proxy identity,
the rate-limited endpoint fails closed with HTTP 503. Development and test
ignore forwarding headers and use one process-scoped rate-limit bucket.

## Database commands

`db:generate` generates SQL from the Drizzle schema. Review generated SQL
before applying migrations. The development and test commands always name
their target explicitly:

```powershell
npm run db:generate
npm run db:migrate:dev
npm run db:health:dev
npm run db:seed:dev

npm run db:migrate:test
npm run db:health:test
npm run db:seed:test
```

The seed source is `data/restaurants.json` and `data/dishes.json`. Seeding
upserts by original text IDs, does not delete rows, and verifies the supplied
record counts (120 restaurants and 3,000 dishes). The 40 sample intents are
preserved for the offline evaluator below. CSV files remain unchanged for
independent verification.

`npm run test:integration` is intentionally test-database-only. It runs the
test migration, idempotent test seed, and serial integration tests using
`TEST_DATABASE_URL`; serial execution prevents the test files from racing over
shared test-database fixtures. Cleanup deletes only test users created by that
run. Never point it at the development branch.

P2 adds `carts`, `cart_items`, `orders`, `order_items`,
`order_status_events`, and `order_confirmations`, plus the
`dishes.allergen_data_complete` metadata column. The reviewed P2 migration
and seed were applied to both branches. The integration command continues to
apply/seed only the test branch. Rows with incomplete allergen metadata are
blocked for users who have saved allergen restrictions.

## Offline evaluation (P4.10 C.6)

`npm run eval` runs the deterministic offline evaluator over all 40 supplied
intents and the local restaurant/dish fixtures. It does not load environment
variables, call Gemini or MCP, connect to a database, or perform cart/order
actions. Its tool and latency metrics are simulated/local measurements, and
API usage and cost are reported as unavailable. JSON and Markdown reports are
written to a unique, Git-ignored directory under `.reports/evaluation/`; an
existing report is never overwritten.

Live evaluation is not implemented. The CLI rejects live-mode arguments
instead of falling back to an environment-configured database or provider.
Read [`docs/EVALUATION.md`](./docs/EVALUATION.md) before designing any future
live runner; it specifies the required test-database and mutation safeguards.

## Authentication and profile APIs

- `POST /api/auth/register` — register and create a profile/session.
- `POST /api/auth/login` — verify credentials and create a session.
- `POST /api/auth/logout` — revoke the current session.
- `GET /api/auth/me` — return the authenticated user and profile.
- `GET /api/profile`, `PATCH /api/profile` — read or update the current
  user's profile, diet, allergens, location, and budget.
- `POST /api/profile/mcp-token` — issue a user-owned bearer token.
- `DELETE /api/profile/mcp-token` — revoke that user's MCP tokens.

Sessions use an HTTP-only, SameSite=Lax cookie; production cookies are Secure.
Passwords use Argon2id. Session and MCP bearer tokens are random 256-bit
values; only SHA-256 token hashes are stored. User-created MCP tokens expire
after 30 days; the chat bridge issues per-request tokens that expire after two
minutes and revokes only the token it created.
Request bodies are validated with Zod, and registration/login/token creation
are rate-limited. Registration, login, logout, profile updates, and profile
MCP-token mutations require a same-origin `Origin` matching `APP_URL` (or the
request origin outside production when `APP_URL` is unset). The public
evaluation-token endpoint is intentionally not Origin-gated and does not use
the caller's session cookie. It is disabled unless
`EVALUATION_TOKEN_ISSUANCE_ENABLED=true`; when enabled, it creates a persistent
evaluation user and token in the database selected by the running server.

## Evaluation token

This endpoint is disabled by default. Set the server-side
`EVALUATION_TOKEN_ISSUANCE_ENABLED=true` setting only for a controlled
evaluation, then restart the server. The endpoint returns the same generic
unavailable response when disabled or misconfigured.

`POST /api/eval/token` creates a fresh user, profile, and 24-hour MCP bearer
token in one transaction. The raw token is returned only in the response and
the response is marked `Cache-Control: no-store`. Example:

```powershell
curl.exe -X POST http://localhost:3000/api/eval/token `
  -H "Content-Type: application/json" `
  -d '{"diet":"veg","allergens":[],"city":"Hyderabad","budget":500}'
```

The token is a bearer credential accepted by `/mcp`. Keep it private.

## MCP server (P3)

`/mcp` uses `@modelcontextprotocol/server` **2.6.0** and the official
Streamable HTTP handler. SDK v2.6.0 implements the **2026-07-28 modern
protocol era** and also supports the legacy 2025 `initialize` handshake. The
integration tests exercise both paths with `@modelcontextprotocol/client`
2.6.0: modern `server/discover` negotiation and the client's default legacy
handshake. `2026-07-28` is not a legacy `protocolVersion` header; the SDK's
legacy `LATEST_PROTOCOL_VERSION` is `2025-11-25`, which the integration test
also verifies as the negotiated version on the legacy path.
`@modelcontextprotocol/client` **2.6.0** is used by integration tests and the
server-only chat bridge. The bridge uses Streamable HTTP, rejects redirects,
bounds each MCP request to eight seconds, verifies that exactly the existing
eight tools are exposed, and revokes its per-request token on completion or
abort. The MCP server creates a fresh instance for each request, with no global
user-specific state. Every
protocol request requires a valid, unexpired, non-revoked user bearer token.
The token is resolved through the existing hashed-token service; the
authenticated user ID is taken only from that verified token, never from tool
arguments.

The endpoint validates the actual `Host` header and does not trust
`X-Forwarded-Host`. Browser `Origin` values must exactly match
`MCP_ALLOWED_ORIGINS` (or the configured `APP_URL` fallback); native clients
may omit `Origin`. CORS preflight permits only the MCP methods and headers.
Set the allowlists to the public hostname/origins actually serving the app.

Exactly these eight tools are registered:

| Tool | Inputs | Success `data` |
| --- | --- | --- |
| `search_restaurants` | Optional `city`, `cuisine`, `min_rating`, `price_band`, `open`, `diet`, `allergens`, `max_budget`, `max_eta_minutes`, paired `latitude`/`longitude`; `page` and `limit` default. | `restaurants` with canonical identity, city/cuisine, rating, price band, open hours/status, matching-dish price and estimated delivery; plus pagination. |
| `get_menu` | Required `restaurant_id`; optional `diet`, `allergens`, `min_price`, `max_price`, `max_spice_level`, `jain_friendly`; `page` and `limit` default. | Restaurant identity and `dishes` with canonical IDs, prices, diet/Jain/spice/allergen/prep/rating fields; plus pagination. |
| `add_to_cart` | Required `restaurant_id`, `dish_id`, `quantity` (1–99). | Authenticated user's cart with current item prices, quantities and totals. |
| `view_cart` | No arguments. | The authenticated user's active cart, or `null`, with items and totals. |
| `preview_order` | No arguments. | Itemized cart, totals, ETA, five-minute `confirmation_id`, and `expires_at`; does not place an order. |
| `place_order` | Required `confirmation_id` from the current user's valid, explicitly approved preview. | Created order ID/number, status, totals and estimated delivery minutes. |
| `track_order` | Exactly one of `order_id` or `order_number`. | Owned order summary, item snapshots, status history and estimated delivery timestamp. |
| `cancel_order` | Exactly one of `order_id` or `order_number`. | Owned order ID/number, resulting status and totals. |

Each tool has a strict Zod input and output schema and returns either
`{ "ok": true, "data": ... }` or a structured error with `code`, `message`,
and `suggested_next_step`. Tool adapters call the shared P2 services; they do
not duplicate database rules: `searchRestaurants`, `getRestaurantMenu`,
`addCartItem`, `getCurrentCart`, `previewOrder`, `placeOrder`, `getOrder`, and
`cancelOrder`. Extra or malformed arguments are rejected. Saved dietary and
allergen restrictions cannot be loosened by tool arguments, and responses
omit untrusted restaurant descriptions and private delivery details.

P4's Gemini adapters reuse those MCP schemas and never send bearer tokens or
raw order confirmation IDs to the model. The model cannot execute
`place_order`; after a preview, the authenticated user must invoke the separate
explicit approval action. For totals above ₹2,000, browser Genie requires a
second separate action and the shared placement service requires both
server-recorded approvals. The high-value action is bound to the same user,
confirmation, cart fingerprint, exact stored total, and expiry. Direct MCP
clients use interactive elicitation in `place_order`: ordinary approval first,
then a separate prompt displaying the server-calculated high-value total when
required. Declines, cancellations, unsupported clients, invalid state, and
expired interactions fail closed. Elicitation depends on the interactive MCP
client's response and is not cryptographic proof of human identity.

The reviewed `0003` migration adds nullable
`order_confirmations.approved_at`; `0004` adds nullable
`order_confirmations.high_value_approved_at`. The integration workflow applies
these only to `TEST_DATABASE_URL`. Review each migration before applying it to
another environment; development and production databases are not targets of
the integration workflow.

Configure an MCP client for Streamable HTTP with the endpoint and a private
bearer token, for example:

```json
{
  "url": "https://<your-host>/mcp",
  "headers": {
    "Authorization": "Bearer <token>"
  }
}
```

For a local evaluation token, keep the token in a PowerShell variable rather
than writing it into a file or printing it:

```powershell
$evaluation = Invoke-RestMethod `
  -Uri http://localhost:3000/api/eval/token `
  -Method Post `
  -ContentType 'application/json' `
  -Body '{"diet":"veg","allergens":[],"city":"Hyderabad","budget":500}'
$token = $evaluation.token
```

Do not commit the token or a client configuration containing it. The
evaluation endpoint creates a user and token in the database selected by the
running application. A local `npm run dev` instance normally uses the
development target, so use the TEST_DATABASE_URL-only integration suite for
automated database testing.

### Standalone Node service (P4.10)

The separate service listens on `0.0.0.0:$PORT` (default port `3001`) at
`/mcp`. It reuses the same tools, authentication, and commerce services; the
Next.js app and its `/mcp` route are unchanged.

Set exact `MCP_ALLOWED_HOSTS` and `MCP_ALLOWED_ORIGINS` allowlists. Wildcard
origins are rejected. `MCP_SESSION_MAX_COUNT` defaults to `128`, and
`MCP_SESSION_IDLE_TIMEOUT_MS` defaults to `1800000` (30 minutes). Legacy
2025 sessions use an isolated in-memory server/transport per session; the
2026-07-28 protocol uses the SDK's modern per-request handler. The legacy
session registry is process-local, so run one service instance until a shared
session store is implemented.

Build and start the service locally:

```powershell
npm run build:mcp
npm run start:mcp
```

The local endpoint is <http://localhost:3001/mcp>. `start:mcp` optionally
loads `.env.local`; production should provide configuration through its
environment.

Render and other process monitors can use unauthenticated `GET /healthz`. It
returns `{"ok":true}` without querying the database or exposing configuration.

### MCP Inspector

To run the local app against the test database, start it with
`npm run dev:test`. This command loads the existing environment configuration,
validates `TEST_DATABASE_URL` without connecting to the database, and binds
Next.js to `127.0.0.1:3000`. It does not run migrations or seed data.
Normal `npm run dev` remains on the development database unless
`TWIGGY_DATABASE_TARGET` is explicitly set.

In MCP Inspector, add a remote Streamable HTTP server with URL
`http://localhost:3000/mcp`, then add the `Authorization` header with value
`Bearer <temporary-token>`. Inspect **Tools** to review schemas and call the
read-only tools first. Cart and order tools write data. Do not test them
against a shared or development database; automated write tests use only
`TEST_DATABASE_URL`.

Inspector has not been run for this project. Its current official quickstart
requires Node.js 22.23.4+, 24.22.1+, or 26.12.1+; the required project runtime
is Node.js v23.8.0, which is outside that supported set. Do not change this
project's Node version to run Inspector. The official SDK client integration
suite is the verified protocol-client check instead.

### Cursor

For Cursor versions that accept remote MCP servers in `mcpServers` JSON
configuration, the entry is:

```json
{
  "mcpServers": {
    "twiggy-genie": {
      "url": "http://localhost:3000/mcp",
      "headers": {
        "Authorization": "Bearer <temporary-token>"
      }
    }
  }
}
```

Add it through your installed Cursor version's MCP settings or its supported
user-level config. Do not commit a config containing a real token. Cursor
connectivity has not been individually tested against this endpoint; confirm
that your installed version supports Streamable HTTP and static bearer
headers.

### Claude Desktop

Remote Claude connectors are configured through Claude's **Connectors** UI,
not the local stdio `claude_desktop_config.json` mechanism. Add a custom
connector with the public HTTPS URL `https://<your-host>/mcp`, choose API-key
authentication, and configure the `Authorization` header to send the
temporary token as a Bearer credential. Anthropic's cloud connector requires
the endpoint to be publicly reachable over HTTPS on port 443; it cannot reach
`localhost`. Claude Desktop connectivity has not been individually tested
against this endpoint.

For current client-specific setup, see the official
[MCP Inspector guide](https://modelcontextprotocol.io/docs/2026-07-28/tools/inspector)
and [Claude remote connector guide](https://support.claude.com/en/articles/11175166-get-started-with-custom-connectors-using-remote-mcp).
Cursor configuration support varies by release; these instructions are
configuration guidance, not a compatibility claim.

The SDK-client integration test exercises initialization, tool listing,
schemas, calls, authentication, and order confirmation through the actual
`/mcp` route adapter.

The confirmation ID protects placement against missing, expired, replayed,
cross-user, and stale-cart confirmations. Placement now additionally requires
an authenticated, same-origin approval recorded server-side before
`place_order` can succeed.

## Commerce API (P2)

REST handlers delegate to shared commerce services. Future adapters must reuse
those services rather than copy business rules. Public restaurant and menu
responses return structured source fields and omit restaurant descriptions
(which the brief marks as untrusted). IDs remain the supplied text IDs
(`R001`, `D0001`, etc.).

| Method and route | Purpose |
| --- | --- |
| `GET /api/restaurants` | Search by city, cuisine, open status, rating, price band, diet, allergens, max dish budget, ETA, and pagination. ETA filters require coordinates. |
| `GET /api/restaurants/[id]` | Read restaurant details and whether it is currently orderable. |
| `GET /api/restaurants/[id]/menu` | Filter a menu by diet, allergens, price, spice, Jain-friendly status, and pagination. |
| `GET /api/cart` | Read the signed-in user's active cart. |
| `POST /api/cart/items` | Add `{ "dishId": "D0001", "quantity": 1 }`. |
| `PATCH /api/cart/items/[id]` | Update a cart-item quantity. |
| `DELETE /api/cart/items/[id]` | Remove an item. |
| `DELETE /api/cart` | Clear the active cart. |
| `POST /api/orders/preview` | Revalidate the cart and return a five-minute confirmation ID; does not place an order. |
| `POST /api/orders/approve` | Record same-origin, authenticated user approval for an unchanged preview. |
| `POST /api/orders` | Place `{ "confirmationId": "..." }` once, only after approval and for the owner and unchanged preview. |
| `GET /api/orders` | List the signed-in user's orders with pagination. |
| `GET /api/orders/[id]` | Track by order UUID or order number, including item snapshots and status history. |
| `POST /api/orders/[id]/cancel` | Cancel an owned order before preparation begins. |

Cart and order operations require the existing HTTP-only session cookie.
Mutations also require the same-origin `Origin` check. A cart is limited to one
restaurant; cross-restaurant adds return `CART_RESTAURANT_CONFLICT` without
deleting existing items. Prices are read from the database, quantities must be
1–99, and totals are integer rupees. No taxes or delivery fees are added.

## Streaming chat API (P4 Stages 2–3)

`POST /api/chat` requires the signed-in user's `twiggy_session` cookie and a
same-origin `Origin` header. Its JSON body contains a `messages` array in the
AI SDK UI-message format, limited to 24 alternating user/assistant messages
with one plain-text part each. The latest message must be from the user.
Requests are byte-limited and rate-limited per authenticated user. Responses
use the AI SDK UI-message stream format. Gemini uses the existing eight MCP
tools through a server-only Streamable HTTP client; tools lazily connect using
a per-request token and the authenticated session's user identity. The chat
history is not persisted, and there is no chat UI yet.

When an MCP preview is returned, the model sees neither the raw confirmation ID
nor the sealed approval handle. The handle is encrypted server-side and bound
to the authenticated user and preview expiry. The future UI must present the
preview and call `POST /api/chat/approve-order` only from an explicit user
approval action. That endpoint decrypts the handle, revalidates the current
user/cart/total, records approval, and places the order through the existing
MCP tool. A model-generated statement or boolean is never treated as approval.

Diet enforcement is `veg` = veg dishes only, `jain` = Jain-friendly veg,
`eggetarian` = veg or egg, and `nonveg` = any dish. Known allergen synonyms
and case are normalized. Unknown requested allergens, unknown dataset
allergens, or incomplete allergen metadata fail closed. The seed marks source
allergen arrays complete. Restaurant `is_open` and `open_hours` are both
checked in `Asia/Kolkata` when adding items, previewing, and placing orders.

Order preview stores only a SHA-256 hash of its random confirmation ID and
binds it to the owner, active cart, item names/quantities/prices, delivery
details, dietary profile, and total. It expires after five minutes. Every cart
mutation invalidates outstanding confirmations. Placement rechecks current
prices, restaurant hours, and dietary/allergen restrictions in one transaction,
requires server-recorded explicit approval, then creates order-item snapshots
and the initial `PLACED` status event. REST clients use authenticated
`POST /api/orders/approve` before `POST /api/orders`; the chat flow uses the
sealed-handle endpoint described above.
Because P1 profiles do not store a phone number, orders snapshot the profile's
full name and delivery address/city, not a phone contact.

Cancellation is allowed in `PLACED` or `ACCEPTED`, and rejected from
`PREPARING` onward. This cutoff is enforced and recorded in status history.

ETA is approximate straight-line Haversine distance (Earth radius 6,371 km),
travel time at `DELIVERY_SPEED_KMH` (default 25 km/h), rounded up to minutes,
plus the longest dish preparation time. Without delivery coordinates, ETA is
explicitly unavailable rather than guessed. The configurable simulator is
deterministic and timestamp-driven: it advances to `ACCEPTED` at minute 1,
`PREPARING` at minute 3, `OUT_FOR_DELIVERY` at minute 5, and `DELIVERED` at
max(10, ETA-or-60) minutes. `ORDER_SIMULATOR_SPEED` scales those intervals
(default 1; higher is faster). Run it explicitly for a chosen target:

```powershell
npm run orders:simulate -- test
# After reviewing and applying P2 to development:
npm run orders:simulate -- development
```

Example requests (replace placeholders with local session values; do not put
credentials in source control):

```powershell
curl.exe "http://localhost:3000/api/restaurants?city=Hyderabad&diet=veg&maxBudget=500"
curl.exe -X POST http://localhost:3000/api/cart/items `
  -H "Origin: http://localhost:3000" `
  -H "Content-Type: application/json" `
  -H "Cookie: twiggy_session=<session-cookie>" `
  -d '{"dishId":"D0001","quantity":1}'
curl.exe -X POST http://localhost:3000/api/orders/preview `
  -H "Origin: http://localhost:3000" `
  -H "Cookie: twiggy_session=<session-cookie>"
curl.exe -X POST http://localhost:3000/api/orders `
  -H "Origin: http://localhost:3000" `
  -H "Content-Type: application/json" `
  -H "Cookie: twiggy_session=<session-cookie>" `
  -d '{"confirmationId":"<confirmation-id-from-preview>"}'
```

## Checks

```powershell
npm run lint
npm run typecheck
npm test
npm run test:integration
npm run build
```

The integration command migrates/seeds and changes only the test branch; it
never targets `DATABASE_URL`. Do not report a check as passing unless it has
been run. Some dependencies declare engine ranges that exclude Node.js 23;
keep Node.js v23.8.0 and review those warnings before any future upgrade.

## Next phases

See [`docs/TRACEABILITY.md`](./docs/TRACEABILITY.md) for verified and pending
requirements and [`ARCHITECTURE.md`](./ARCHITECTURE.md) for implemented data,
authentication, commerce, MCP, and order-confirmation flows. Genie,
eval-runner, UI polish, and deployment remain later-phase work.
#   T w i g g y - G e n i e  
 #   M e a l M a t e - A I  
 