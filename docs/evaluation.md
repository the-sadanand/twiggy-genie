# Evaluation

## Live intent runner

Run `pnpm eval` only against a running, migrated, seeded API with a configured LLM provider. It processes 25–40 supplied intents (`EVAL_LIMIT` is clamped to this range), creates a fresh test user for each case, checks the cart and source dish records, and records:

- heuristic task success per intent
- diet, allergen, and requested maximum-total violations
- average tool calls and end-to-end latency
- provider-reported prompt/completion tokens
- estimated cost when `LLM_INPUT_USD_PER_MILLION` and `LLM_OUTPUT_USD_PER_MILLION` are set

For cases requiring an order, the runner sends explicit `yes` turns after the agent's preview. High-value cases receive two separate approval turns. There is no payment integration, but the simulated orders are persisted in the test database; never run the evaluator against production data.

The result is written to `evals/results/live-latest.json`. Checks such as natural-language refusal, clarification, or ignoring injection are heuristics and still require human transcript review. Do not report the heuristic score as a human-verified benchmark.

## Deterministic preflight and legacy regression

- `pnpm eval:preflight` checks catalog/policy candidates; it does not call the agent and is not an end-to-end score.
- `pnpm test` runs the TypeScript commerce/contracts tests.
- `python -m pytest -q` exercises the separate legacy SQLite implementation and is not a substitute for Postgres-backed TypeScript tests.

Record failures and the code changes made for them alongside actual evaluator output. No live-provider result is recorded until the live runner completes.
