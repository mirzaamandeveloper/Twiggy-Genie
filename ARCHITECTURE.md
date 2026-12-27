# Twiggy Genie architecture

This document describes the implemented P1 foundation, P2 Commerce API, and
P3 stateless MCP endpoint. REST and MCP adapters share commerce services.
The Genie agent, product UI, and deployment remain later phases.

## Implemented request and data flow

```text
Next.js App Router API handlers
  ├── validate request and apply Origin / session checks
  ├── auth and profile services
  ├── commerce REST adapters ───────────────┐
  └── /mcp adapter                          │
        ├── Host / Origin validation        │
        ├── hashed bearer-token validation  │
        └── eight typed MCP tools ──────────┘
                    └── shared commerce services
                          ├── domain rules (diet, allergens, hours, ETA, lifecycle)
                          └── Drizzle ── Neon serverless Pool ── Neon PostgreSQL

Dataset JSON ── explicit seed target ── idempotent upsert and count checks
Order simulator ── explicit target ── timestamp-derived status transitions
```

The database client is lazy and cached per explicit target (`development` or
`test`). In test mode its default target is `TEST_DATABASE_URL`; test scripts
also name the target directly. Environment validation rejects non-PostgreSQL
URLs and missing, duplicated, or insecure `sslmode` query parameters. Error
logs include only a sanitized error class/code, never connection values.

## Implemented schema

| Table | Purpose and important relations |
| --- | --- |
| `users` | UUID identity, normalized unique email, nullable Argon2id hash for evaluation-only users, timestamps. |
| `user_profiles` | One per user; full name, address, city, coordinates, default budget. |
| `user_dietary_preferences` | One supported diet per user: `veg`, `jain`, `eggetarian`, or `nonveg`. |
| `user_allergens` | Normalized, unique allergen values per user. |
| `user_sessions` | User-owned hashed session tokens, expiry/revocation, and timestamps. |
| `mcp_tokens` | User-owned hashed bearer tokens, expiry/revocation, and timestamps. |
| `auth_rate_limits` | Hashed request buckets for registration, login, and evaluation-token rate limits. |
| `restaurants` | Supplied restaurant fields and original text IDs such as `R001`. |
| `dishes` | Supplied dish fields and original text IDs such as `D0001`; restaurant FK, text-array allergens, and explicit allergen-data completeness. |
| `carts` | One active cart per user, optional single-restaurant association, active/closed lifecycle. |
| `cart_items` | Cart-owned dish, positive quantity, price-at-add snapshot, unique dish per cart. |
| `orders` | User/cart/restaurant references, order-number uniqueness, delivery snapshot, subtotal/total, lifecycle status and timestamps. |
| `order_items` | Optional original dish reference plus immutable dish-name, unit-price, quantity, and line-total snapshots. |
| `order_status_events` | Append-only status transition history with timestamps and order ownership. |
| `order_confirmations` | User/cart-bound confirmation hash, cart fingerprint, total, expiry, invalidation, and single-use consumption. |

The schema uses foreign keys with user-owned records cascading on user deletion,
unique indexes, lookup indexes, and database checks for normalized email,
budgets, coordinates, ratings, categories, and dataset bounds. Restaurant and
dish IDs remain text so the supplied identifiers are unchanged. The dataset
contains spice level `0`; the database check preserves its actual `0`–`5`
range rather than the inaccurate minimum in the dataset README.

## Dataset seeding

Only the supplied restaurant and dish JSON files are seeded. The script
explicitly selects a target, upserts by the original IDs in bounded batches,
and verifies the source ID counts afterward. It does not delete records.
The source allergen arrays are present in the canonical data and are marked
complete on upsert; database rows without that explicit marker are unsafe for
allergen-constrained selection. Integration tests call only the test migration
and seed commands and clean up only rows owned by their generated test users.

## Commerce and order flow

Public restaurant/menu routes validate filters and delegate to
`services/commerce/restaurants.ts` and `services/commerce/menu.ts`. Search
aggregates matching dishes in SQL instead of loading all dishes; menu queries
are scoped to one restaurant. Descriptions are omitted from API responses
because the source dataset warns that some contain prompt injections.

Cookie-authenticated cart/order routes enforce same-origin mutations and
derive ownership only from the session. `services/commerce/cart.ts` enforces
one restaurant per active cart, validates the saved diet/allergens and
restaurant hours, reads current prices from `dishes`, and invalidates
outstanding confirmations after every mutation. Cart totals never use
client-supplied prices.

`services/commerce/orders.ts` rechecks the current cart and profile at preview
and placement. A preview creates a cryptographically random confirmation ID,
stores only its SHA-256 hash, and binds it to the user, active cart, sorted
item/name/quantity/price snapshot, delivery details, dietary profile, and total.
The confirmation expires in five minutes. Placement holds a transaction,
locks the active cart, checks the confirmation and recomputed fingerprint,
conditionally consumes the one-time token, creates order and item snapshots,
records the initial event, invalidates sibling previews, and closes the cart.
There are no added fees, so total equals subtotal.

Opening hours use `Asia/Kolkata`; both the dataset's `is_open` flag and its
`HH:mm-HH:mm` hours must allow ordering when adding, previewing, and placing.
Diet and allergen rules are enforced in shared services, not just query
filters: `veg` excludes egg/non-veg, `jain` requires veg and Jain-friendly,
`eggetarian` allows veg/egg, and `nonveg` allows all categories. Recognized
allergen synonyms are canonicalized. Unknown requested allergens, unknown
dataset labels, and incomplete metadata fail closed.

Delivery ETA uses Haversine straight-line distance (6,371 km Earth radius) and
`DELIVERY_SPEED_KMH` (default 25 km/h), rounded-up travel minutes plus the
maximum cart-item preparation time. Missing delivery coordinates produce an
explicit unavailable ETA. This is approximate and does not account for road
routes or live traffic.

Order state transitions are constrained to
`PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED`, with
`CANCELLED` allowed only from `PLACED` or `ACCEPTED`. The cutoff is enforced
by the cancellation service and recorded as an event. The explicit
`npm run orders:simulate -- <development|test>` command advances statuses from
the order's placement timestamp; milestones are 1, 3, 5, and
max(10, ETA-or-60) minutes, scaled by `ORDER_SIMULATOR_SPEED` (default 1).
No background worker or external delivery API is used.

Test-simulator incident preservation: earlier integration runs must remain
read-only artifacts. Do not reconstruct or reverse historical test-order
statuses or status events. Future simulator and integration tests must process
only explicitly created test orders and must remain target-selected
`TEST_DATABASE_URL`-only unless a separate review explicitly approves another
target. Integration cleanup must never broaden into a global order-state
operation.

## Authentication and profile flow

1. Registration validates the request, normalizes email/allergens, hashes the
   password with Argon2id, and transactionally creates the user, profile,
   dietary preference, allergens, and session.
2. Login verifies the Argon2id hash and inserts a new session record.
3. The browser receives only an HTTP-only, SameSite=Lax session cookie (also
   Secure in production); the database stores a SHA-256 hash of the random
   session token. Expired and revoked sessions do not authenticate.
4. Profile reads and updates derive the user ID from that session, never from a
   client-supplied user ID. Profile changes use a transaction for diet and
   allergen updates.
5. Session logout revokes the matching hashed token and expires the cookie.

## Evaluation and user MCP-token flow

`POST /api/eval/token` validates input and transactionally creates a fresh
evaluation user, associated profile/preferences/allergens, and a 256-bit
random bearer token. The database stores only the token's SHA-256 hash; the
raw token is returned once with `Cache-Control: no-store`. It expires after 24
hours. Token resolution checks expiry and revocation, updates last-use time,
and returns the associated user. Authenticated users can separately issue
30-day tokens and revoke their tokens.

## MCP adapter and confirmation flow

`app/mcp/route.ts` is the stateless Streamable HTTP adapter built with
`@modelcontextprotocol/server` 2.6.0. SDK v2.6.0 implements the modern
2026-07-28 protocol era and retains the legacy 2025 `initialize` handshake;
integration tests exercise both negotiation paths using the official client.
The 2026-07-28 modern era is negotiated through `server/discover`, not a
legacy `protocolVersion` header (the integration test verifies that the
legacy handshake negotiates `2025-11-25`).
It validates the actual Host and any supplied
Origin before bearer authentication; `X-Forwarded-Host` is not trusted.
Production Host/Origin allowlists come from `MCP_ALLOWED_HOSTS` and
`MCP_ALLOWED_ORIGINS`, with `APP_URL` as the documented fallback. Native
clients may omit Origin; browser requests receive CORS headers only for exact
configured origins.

The bearer verifier delegates to `resolveMcpToken`, which hashes the raw
credential, checks user association/expiry/revocation, records last use, and
places the verified user ID in SDK `AuthInfo`. The tool factory registers
exactly the contract names: `search_restaurants`, `get_menu`, `add_to_cart`,
`view_cart`, `preview_order`, `place_order`, `track_order`, and `cancel_order`.
Each has strict Zod input/output schemas and structured errors. Tool arguments
cannot select a user. Search/menu always intersect request filters with saved
diet/allergen restrictions and default budget. Restaurant descriptions and
private delivery addresses are not exposed.

The MCP tools call the existing P2 services. `preview_order` returns the
server-stored, hashed, five-minute confirmation identifier; `place_order`
delegates atomic ownership, expiry, fingerprint/total, one-time-consumption,
and current-price/diet/allergen/open-status checks to the order service.
Changes to the cart invalidate outstanding confirmations. The tool
description instructs clients to show the preview and obtain explicit
approval, but the server cannot prove a human approved it. P4 must enforce the
separate-turn UI confirmation gate before exposing `place_order` to Genie.

## Security boundaries and remaining risks

- Database writes and migrations require an explicit target. The integration
  test command always uses `TEST_DATABASE_URL`; it never resets or migrates
  the development database. P2 migrations and canonical seed verification
  have been applied on the development and test branches.
- Cookie-authenticated mutations require an `Origin` matching the configured
  `APP_URL` (or the request origin in non-production when no URL is configured).
  Production fails closed if `APP_URL` is missing.
- In production, rate-limited endpoints trust `x-forwarded-for` only when a
  configured `TRUSTED_PROXY_SECRET` matches the proxy-injected
  `x-twiggy-proxy-secret` header. The proxy must strip caller-supplied copies
  of that header and replace `x-forwarded-for` with one validated client IP.
  Missing or invalid proxy identity returns 503 before database access.
- In development and test, forwarding headers are ignored and requests share
  one process-scoped bucket rather than trusting caller-supplied IP values.
- Secrets are read from ignored `.env.local`; errors do not include URLs or
  credentials. `.env.example` contains placeholders only.
- Passwords and bearer tokens are not stored in plaintext.
- P1 has no email verification, password reset, MFA, or management UI. Secure
  cookie behavior and API flows are implemented; account/product UI belongs
  to later phases.
- Restaurant descriptions remain untrusted and are omitted from commerce API
  output; do not send them raw to a future model.
- MCP Inspector, Cursor, and Claude Desktop have not been individually
  exercised. The official SDK client is used by the test suite against the
  route adapter.

## Later-phase boundaries

The shared commerce service enforces the separate high-value approval above
₹2,000 for REST, browser Genie, and MCP placement. Browser approval uses a
second authenticated action; external MCP placement uses interactive
elicitation with sealed, short-lived request state. MCP elicitation responses
are trusted-client input, not cryptographic proof of human identity. The
conversational UI, evaluation runner, and deployment remain outside the
current implementation scope. Future adapters must continue to use the shared
commerce services rather than duplicating domain logic.
