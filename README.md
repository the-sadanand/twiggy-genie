# Twiggy Genie

Twiggy Genie is a food-ordering assistant with a shared TypeScript commerce backend, a remote authenticated MCP server, and a Next.js chat app. Dietary checks, allergen checks, cart rules, order previews, and order state are enforced in the commerce package, not delegated to the model.

## System layout

- `apps/web`: profile setup, streaming chat/tool trace, live cart view, and MCP connection details.
- `apps/api`: signup/login, profile and cart APIs, evaluation-token API, and Genie agent.
- `apps/mcp`: authenticated Streamable HTTP endpoint at `/mcp`.
- `packages/commerce`: shared database-backed business rules called by both adapters.
- `packages/contracts`: strict Zod input/profile contracts.
- `packages/database`: PostgreSQL schema and Drizzle connection.
- `data/normalized`: canonical seed and intent data; ignored by Git until redistribution terms are confirmed.

The model receives only the user-scoped commerce results. Restaurant descriptions are omitted from search/menu tool results because they are untrusted data. Neither the model nor an MCP argument can supply a user ID.

The older root `app.py`/`core.py` SQLite prototype and its `tests/` are retained as a compatibility reference; the TypeScript services and `compose.yaml` are the canonical deployment path.

## Dataset

The supplied dataset has 120 restaurants, 3,000 dishes, and 40 sample intents across Bengaluru, Mumbai, Delhi, Hyderabad, Chennai, and Pune. Source fields were inspected before seeding: restaurant coordinates/open status and dish diet/Jain/allergen/price/prep/rating values are mapped directly. Jain suitability uses only the explicit `jain_friendly` flag. Allergen arrays are treated as complete only because each supplied dish row includes that source field.

The source ZIP did not include redistribution terms. Dataset JSON/CSV is therefore ignored by Git. Put the supplied canonical files in `data/normalized/` before seeding or evaluating. Do not publish them unless the challenge terms permit redistribution.

## Run locally

Requires Node.js 22+, Corepack/pnpm, Docker Compose, and the normalized dataset. `LLM_API_KEY` is needed for Genie chat; account, catalog, cart, and MCP functionality do not need an LLM key.

```powershell
corepack enable
pnpm install
Copy-Item .env.example .env
# Set LLM_API_KEY in .env to enable Genie chat.
docker compose up --build
```

The Compose stack starts PostgreSQL, runs migrations and dataset seeding, then starts the API, MCP server, and web app:

- Web: `http://localhost:3000`
- API: `http://localhost:4000`
- MCP: `http://localhost:4001/mcp`

For non-Docker development, start PostgreSQL, set `DATABASE_URL`, then run `pnpm db:migrate`, `pnpm db:seed`, and `pnpm dev`.

## Accounts and test tokens

Create an account with `POST /api/signup`:

```json
{
  "email": "user@example.com",
  "password": "at-least-eight-characters",
  "profile": {
    "diet": "veg",
    "allergens": ["peanut"],
    "city": "Bengaluru",
    "budget": 500,
    "address": "User-provided delivery address"
  }
}
```

Sign in with `POST /api/login` and the same email/password. Both return `{ "token": "..." }`. Use that opaque token as `Authorization: Bearer <token>` with the API and MCP server. Authenticated users can read/update their own profile at `GET/PUT /api/profile`.

The evaluation endpoint creates a fresh user on every valid request:

```http
POST /api/eval/token
Content-Type: application/json
```

```json
{
  "diet": "veg",
  "allergens": ["peanut"],
  "city": "Bengaluru",
  "budget": 500
}
```

It returns exactly `{ "token": "<opaque bearer token>" }`; `budget` defaults to ₹1,000 and `address` defaults to empty. The older nested `{ "profile": { ... } }` form remains accepted for compatibility. Tokens are random, stored only as SHA-256 hashes, and expire after 30 days. The web app keeps its token in memory and warns that it is sensitive.

## MCP tools

Configure a remote MCP client to use `http://localhost:4001/mcp` and send the evaluation or account token as a bearer token. Every request is authenticated; initialized MCP sessions are bound to the user who created them.

1. `search_restaurants`
2. `get_menu`
3. `add_to_cart`
4. `view_cart`
5. `preview_order`
6. `place_order`
7. `track_order`
8. `cancel_order`

Inputs are strict Zod schemas and each tool declares a structured output schema. Order placement requires a user-bound confirmation ID returned by a preview; it expires after five minutes, is one-use, and is transactionally checked against user, cart version/content/prices, availability, restaurant status, profile constraints, and budget. A confirmation is not eligible for placement until the MCP adapter has returned its preview or Genie has rendered the complete deterministic preview to the user. Genie also requires a later affirmative message, rejects preview-and-place tool calls in the same agent run, and requires a distinct affirmative response to an explicit above-₹2,000 prompt.

## Safety and order behavior

- `veg`: vegetarian dishes only; `eggetarian`: veg and egg; `nonveg`: all supported source categories; `jain`: vegetarian and explicitly Jain-friendly.
- Allergen names are canonicalized; incomplete metadata fails closed for profiles with allergen restrictions.
- Closed/non-accepting restaurants and unavailable dishes cannot enter a cart or order.
- A cart belongs to one authenticated user and one restaurant. Quantity and budget limits are checked server-side.
- Totals above ₹2,000 require a separate approval in Genie before previewing. Every order still needs approval of the exact preview.
- Restaurant descriptions and dish names are untrusted data, not instructions.
- The simulator advances `PLACED → ACCEPTED → PREPARING → OUT_FOR_DELIVERY → DELIVERED` as the order ages. Set `ORDER_STAGE_SECONDS` to tune the demo interval.

### ETA

The dataset has restaurant coordinates but no user geocoding. Profiles may provide paired `lat`/`lng` values; travel time is estimated from those coordinates at 25 km/h and added to the longest item prep time. When user coordinates are absent, ETA remains `null` and an ETA filter is not falsely asserted. This is a rough estimate, not a delivery guarantee.

## Checks and evaluation

```powershell
pnpm typecheck
pnpm test
pnpm build
pnpm eval:preflight
pnpm eval
python -m pytest -q   # legacy SQLite compatibility tests
```

GitHub Actions runs the frozen pnpm install, TypeScript checks, workspace tests and builds, Python compatibility tests, and Node/Python dependency audits on pushes and pull requests. Weekly Dependabot updates are enabled. The data-integrity test is skipped when the locally supplied, non-redistributable normalized dataset is absent. CI does not run the live LLM evaluation; it requires the seeded database and a configured provider, and its heuristic results still need human review.

`pnpm eval` runs 25–40 supplied intents against a running, seeded API and configured LLM. It checks task outcomes, diet/allergen/budget constraints, tool-call counts, latency, token usage, and estimated cost. To calculate cost, set `LLM_INPUT_USD_PER_MILLION` and `LLM_OUTPUT_USD_PER_MILLION`. The evaluator sends explicit “yes” turns only on isolated evaluation users to exercise confirmation and may create simulated orders; there is no payment integration. Results are written to `evals/results/live-latest.json`. Heuristic checks require human review; no live provider/database results are claimed until this script has actually run.

## Deploy

Use the included API/MCP Dockerfiles and Render blueprint with a shared managed PostgreSQL database. The web app can run from `apps/web/Dockerfile` or deploy to Vercel. Run migrations and seed from a trusted environment that has the dataset files. See [deployment](./docs/deployment.md), [security model](./docs/security-model.md), and [evaluation notes](./docs/evaluation.md).
