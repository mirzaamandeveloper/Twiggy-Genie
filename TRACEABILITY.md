# Requirement traceability

`VERIFIED` means the listed check was actually run and passed. `PARTIAL` means
the implemented subset is verified while explicitly deferred scope remains.
A future-phase requirement remains `TODO` until its full acceptance criteria
are implemented and tested.

| ID | Code / document location | Verification | Status |
| --- | --- | --- | --- |
| P0-LOCAL | `app/`, `data/`, `.github/workflows/ci.yml` | `npm run lint`, `npm run typecheck`, `npm test`, and `npm run build` | VERIFIED |
| P0-DEPLOY | Vercel project integration | Deploy hello-world and verify a live URL after GitHub/Vercel access is configured | TODO |
| P1-DATABASE | `db/schema/`, `db/migrations/`, `db/client.ts`, `scripts/` | Test and development migrations/health checks; both dataset seeds verify 120/3,000 records | VERIFIED |
| P1-AUTH-PROFILE | `app/api/auth/`, `app/api/profile/`, `lib/server/csrf.ts`, `lib/server/rate-limit.ts`, `services/auth.ts`, `services/profile.ts` | Test-database integration: auth/session/profile isolation, same-origin enforcement, and production rate-limit fail-closed behavior; unit tests cover origin and proxy identity resolution | VERIFIED |
| P1-EVAL-TOKEN | `app/api/eval/token/route.ts`, `services/auth.ts` | Test-database integration: request validation, fresh user/profile association, hashed bearer token, resolution, and expiry | VERIFIED |
| M1 | `app/api/auth/`, `app/api/profile/`, `services/commerce/cart.ts`, `services/commerce/orders.ts` | P1 integration tests plus P2 test-database checks that users cannot read/place/cancel another user's cart/order | VERIFIED |
| Contract-EVAL | `app/api/eval/token/route.ts` | Test-database integration test for the required request/response shape and token association | VERIFIED |
| Contract-MCP | `app/mcp/route.ts`, `lib/server/mcp-*.ts` | Official v2 client integration verifies endpoint initialization, exact tool names/schemas, bearer auth, Host/Origin checks, and user isolation; Inspector/Cursor/Claude Desktop not individually tested | TODO |
| M2 | `domain/commerce.ts`, `services/commerce/`, `app/api/restaurants/`, `app/api/cart/`, `app/api/orders/`, `db/migrations/0002_glorious_tigra.sql` | `npm test` and TEST_DATABASE_URL-only integration tests cover seeded search/menu filters, ETA, cart ownership/rules, preview, single-use placement, tracking, cancellation, closed restaurants, and simulator events | VERIFIED |
| M3 | `app/mcp/route.ts`, `lib/server/mcp-*.ts`, `services/commerce/` | TEST_DATABASE_URL-only SDK-client tests cover all eight tools, malformed JSON-RPC/tool inputs, auth failures, saved restrictions, order isolation, and confirmation ownership/expiry/staleness/replay; external clients not individually verified | TODO |
| M4 | `lib/agent/`, `app/`, `components/` | Multi-turn chat, explicit confirmation, and user-interface tests remain unimplemented | TODO |
| M5 | `domain/commerce.ts`, `services/commerce/`, `lib/server/mcp-order-approval.ts` | TEST_DATABASE_URL integration tests cover the ₹2,000/₹2,001 boundary, independent and combined approvals, stale/expired/replayed confirmations, concurrent placement, browser approval, and MCP elicitation; unit tests verify sealed MCP state and chat handles | VERIFIED |
| M6 | `lib/evaluation/`, `scripts/eval/`, `tests/unit/evaluation.test.ts`, `docs/EVALUATION.md` | Offline dry-run simulation and structured reports are tested; live Gemini/MCP/database evaluation remains intentionally disabled | PARTIAL |
| G1 | `components/`, `lib/agent/` | Streaming and tool-trace browser tests remain unimplemented | TODO |
| G2 | `services/`, `lib/agent/` | Preference-memory tests remain unimplemented | TODO |
| G3 | `app/`, services | Tracking stream and reconnect tests remain unimplemented | TODO |
