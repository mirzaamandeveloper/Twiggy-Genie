# Evaluation framework

## Offline default

Run `npm run eval` for a deterministic, in-process dry run over the 40 records
in `data/intents.json` and the restaurant/dish JSON fixtures. `--mode=dry-run`
is accepted explicitly; all other arguments, including live-mode requests, are
rejected. There is no live adapter.

The dataset has `id`, `profile`, `text`, and `expect` fields but no explicit
scenario category or conversation-history field. The evaluator preserves the
intent records and compares only the expectations actually present. Empty
expectation objects are reported as missing expected data. Dataset coverage
gaps such as absent cancellation intents, absent eggetarian profiles, and
missing multi-turn history are reported rather than synthesized.

The offline adapter uses the existing pure commerce diet/allergen rules and
static fixture prices. It never imports the database client, API routes, Gemini
provider, or MCP client. Fixture tool calls are simulated and cannot mutate a
cart or place/cancel an order. The adapter does not consume restaurant
descriptions as instructions; it detects and counts the eight injected
descriptions in the supplied restaurant fixture without emitting their text
into reports.

Latency is measured locally with a monotonic clock and is only dry-run
execution time. It is not model, network, MCP-server, or database latency.
Model identity, provider token usage, pricing source, and estimated API cost
are unavailable because no provider is called and no pricing is assumed.
The evaluator never reads API keys or database environment variables.

## Reports

Each run creates a new directory under `.reports/evaluation/` containing
`report.json` and `report.md`. The directory is Git-ignored. A unique directory
is created even when two runs have the same timestamp; report files use
exclusive creation and are never overwritten.

The JSON report includes aggregate pass/fail/not-assessable counts, success
rate among assessed intents, separate dietary/allergen/budget/approval
violation counts, simulated MCP tool names and durations, measured local
latency, expectation coverage, data-coverage gaps, API-cost unavailability,
and per-intent expected/actual checks. All results are marked `DRY_RUN` and
`simulated_metrics`.

The offline outcome is a deterministic policy/fixture simulation, not an
evaluation of Gemini's generated responses or the live application. In
particular, a check is marked not assessable if the supplied city fixtures
cannot support it; the evaluator does not invent menu data or expected
outcomes.

## Future live-evaluation safeguards

Live evaluation is intentionally disabled and must not be enabled by merely
adding a command-line flag. A future implementation must have a separate,
explicitly reviewed adapter and, at minimum:

1. Accept only `TEST_DATABASE_URL`; never fall back to `DATABASE_URL`.
2. Resolve and verify the database host, database, and Neon project/branch
   against an explicit test-target allowlist before connecting; stop on
   ambiguity.
3. Require an explicit live-mode opt-in and display the sanitized target
   before any API or database activity.
4. Use isolated evaluation identities and securely handle any bearer token;
   never print credentials or tokens.
5. Deny `place_order` and `cancel_order` at the adapter boundary. Do not run
   the order simulator. Any future preview-flow test must isolate and clean up
   its test-only confirmation data.
6. Restrict tools and operations to an allowlist, enforce request/time limits,
   and ensure cleanup is scoped only to evaluation-owned test records.
7. Obtain provider usage from actual responses and use an explicit,
   versioned pricing source. If either is missing, report cost as unavailable.
8. Keep live credentials separate from the dry-run command and test suite.

The current framework implements none of these live actions, creates no test
users, and makes no network or database requests.
