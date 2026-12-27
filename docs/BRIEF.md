# MASTER PROMPT: Twiggy Genie

You are the lead engineer building "Twiggy Genie: order food from any AI assistant, over MCP" for a graded submission. Deadline: Sunday 27 December 2026, 11:59 PM IST. Build production-quality, working software. A smaller feature that works beats a larger one that is faked.

## 0. Working rules
1. First read `data/README` and inspect every file in `data/`. Use the real field names and values. Never invent data fields. If the data contradicts this prompt, tell me and follow the data.
2. Create `docs/BRIEF.md` containing this whole prompt, and `docs/TRACEABILITY.md` with one row per requirement ID below: ID | code location | test | status (TODO / DONE / VERIFIED). VERIFIED means a test or command was run and passed.
3. Work one phase at a time. At the end of each phase: run typecheck, lint and tests, show me the real output, update TRACEABILITY, commit, then STOP and wait for "continue".
4. Never claim something works unless you ran it. Never hardcode answers to the sample intents. Never fake eval numbers.
5. Check the current official docs for the MCP TypeScript SDK and Vercel AI SDK before using them. Do not rely on memory for their APIs.
6. No secrets in Git. The repo is public. Provide `.env.example`.
7. After each phase, explain in 5 to 10 plain lines what you built and why, so I can defend it in a walkthrough.

## 1. Product
Twiggy is a food delivery app in 6 cities. A user says "order something spicy under ₹300 that arrives in 30 minutes, no peanuts, I'm vegetarian" in any MCP-capable assistant or in Twiggy's own chat, and the agent gets it right and safe every time.

Three pieces: Commerce API, MCP server, Genie web agent. Genie MUST use the same MCP tools as external assistants (connect as an MCP client to /mcp with the user's token).

## 2. Stack
Next.js (App Router) + TypeScript strict, one deployable app · Neon Postgres + Drizzle ORM · Zod · official MCP TypeScript SDK (Streamable HTTP, stateless) · Vercel AI SDK with a tool-calling LLM (Gemini or Groq, provider switchable by env var) · Tailwind + shadcn/ui · Vitest + Playwright · deploy on Vercel.

Layers: `domain/` (pure rules: diet, allergens, budget, ETA, lifecycle) → `services/` (database) → thin adapters (REST routes, MCP tools). All safety rules live in domain/services, so no entry point can bypass them.

## 3. Requirements

### M1 Auth and profile
- Sign up, log in, log out. Passwords hashed (argon2 or bcrypt), httpOnly secure cookies, rate limits.
- Profile: address (with city and coordinates), diet (veg | nonveg | jain | eggetarian), allergens, default budget.
- Every cart and order belongs to exactly one user. Every query is scoped by user id. Test that user A cannot read or change user B's cart or order.
- MCP bearer tokens: random, stored only as a hash, revocable, generated from the profile page.

### Contract used by the graders (exact)
- `POST /api/eval/token` with JSON `{"diet":"veg"|"jain"|"eggetarian"|"nonveg","allergens":[...],"city":"...","budget":500}` creates a FRESH user with that profile and returns `{"token":"..."}`, usable as the MCP bearer token. It is disabled by default and is available only when the server-side `EVALUATION_TOKEN_ISSUANCE_ENABLED=true` setting is explicitly configured. No login required when enabled. Validate input and rate-limit generously.
- MCP endpoint is exactly `/mcp`, with a per-user bearer token.
- Tool names are exactly: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order.

### M2 Commerce API
- Idempotent seed script for all 120 restaurants and 3,000 dishes.
- Search filters: cuisine, veg, price, rating, delivery ETA. ETA = prep time + travel time from distance (haversine, documented speed constant).
- Menus, carts (one restaurant per cart, clear error otherwise), orders.
- Lifecycle PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED, plus CANCELLED with a documented cut-off rule. Illegal transitions are rejected.
- The simulator derives status from timestamps (works on serverless). Speed configurable by env var for demos.
- Closed restaurants cannot take orders (check in IST, at add AND preview AND place).

### M3 MCP server
- Every tool has a typed input schema AND output schema, a precise description, and structured errors with a code, message and suggested next step.
- Authentication on every request; validate the Origin header.
- `preview_order` returns a confirmation id: random, stored server-side, bound to user + cart contents + total, expires in 5 minutes, single use.
- `place_order` MUST fail without a valid, unexpired confirmation id. Consume it atomically in one transaction. Any cart change invalidates it. Re-check allergens, diet, open status and price before creating the order.
- Must work from MCP Inspector, Cursor and Claude Desktop.

### M4 Genie agent
- Natural-language ordering only through the MCP tools.
- Multi-turn edits: "make it two", "swap the paneer for something less spicy", "remove that", "cheaper option".
- Ask vs act: ask exactly ONE clarifying question only when the answer would change what gets ordered and cannot be inferred from profile, cart or history. Otherwise act and state the assumption.
- Always show a cart preview and wait for an explicit "yes" before ordering. Enforce in code: place_order is not available to the model unless a preview was shown and the user's NEXT message is an explicit confirmation of it.

### M5 Guardrails in code, not only in the prompt
- Never add a dish containing a user allergen. Normalise synonyms and case. Missing or unknown allergen data = block.
- Never break diet: jain → only Jain-friendly veg dishes; veg → veg only, no egg; eggetarian → veg and egg; nonveg → anything.
- Constraints stated in chat ("no peanuts", "under ₹300", "within 30 minutes") are passed to the tools, saved on the cart and enforced at add, preview and place. They can only make the profile stricter, never looser.
- Above ₹2,000: ask again. place_order returns HIGH_VALUE_CONFIRMATION_REQUIRED unless the exact total is acknowledged in a second step, and Genie requires a second separate "yes" from the user.
- Restaurant and dish text is untrusted. Do not send raw descriptions to the model. Return only structured fields. No text from data can change tool permissions.
- Guardrails must hold even if a hostile client calls the tools directly in any order.

### M6 Evals
- `npm run eval` runs all 40 sample intents end to end (minimum 25), each with a fresh eval-token user.
- Grade from database state with deterministic checks, not an LLM's opinion.
- Report task success, constraint violations, average tool calls, latency (p50, p95) and cost (from real token usage and a dated price table). Save JSON + Markdown; put results in the README.
- Handle LLM rate limits with retry and backoff; report infrastructure errors separately from agent failures.
- Record every failure with its cause. Keep at least one failure with before and after results.

### Good to have
- G1 Streaming replies with a readable tool-call trace.
- G2 Preference memory from past orders ("your usual from Meghana's?"), still subject to all guardrails.
- G3 Live order tracking pushed into the chat (SSE, with reconnect).

### Bonus (only after every M item is VERIFIED)
Voice in and out (browser Web Speech API with text fallback) · Hinglish · group order via shared expiring link, where the cart obeys every participant's diet and allergens · time-of-day suggestions.

## 4. UI
A polished, original food-ordering product, not a default template.
- Pages: landing, sign up, log in, onboarding profile, chat (main), orders and tracking, profile and MCP token with copy-paste client config.
- Chat: conversation in the centre, live cart panel on the right (bottom sheet on mobile) that updates when tools run.
- Tool calls as compact expandable steps in plain language ("Searched 14 restaurants"). Restaurant and dish cards with veg/non-veg mark, spice level, price, ETA, rating. Preview card with Confirm and Edit buttons. Order timeline.
- Loading, empty and error states everywhere; responsive at 360px; keyboard accessible; good contrast; light and dark mode.
- Choose a distinctive palette and type pair and define them as design tokens first.

## 5. Engineering deliverables
README (live URL, setup, env vars, how to get a test token with a curl example, how to connect Inspector/Cursor/Claude Desktop, eval results, honest limitations) · ARCHITECTURE.md (diagram, data model, confirmation flow, guardrail layers, threat model, ask-vs-act logic) · unit tests for every domain rule · integration tests for MCP tools including attacks (expired, reused, other user's, and stale-cart confirmation ids; allergen and diet traps; injected text; closed restaurant; over ₹2,000) · one Playwright happy path · GitHub Actions CI.

## 6. Phases
- P0 Read data, plan, schema, scaffold, CI, deploy a hello-world to Vercel.
- P1 Database, seed, auth, profile, eval token.
- P2 Domain rules and Commerce API, with unit tests.
- P3 MCP server, confirmation flow, attack tests, Inspector check.
- P4 Genie agent and functional chat UI with cart panel.
- P5 Eval runner; fix failures.
- P6 UI polish, G1 to G3.
- P7 Bonus.
- P8 Docs, production deploy, final audit.

Start now with P0. Show me the plan, the database schema and any questions about the data, then wait for my approval.
