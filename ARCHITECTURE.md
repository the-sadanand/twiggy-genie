# Architecture

```text
Next.js web app ── authenticated HTTP/SSE ──┐
                                            v
External MCP client ── Streamable HTTP ──> API adapters ──> packages/commerce ──> PostgreSQL
                                            │                     │
                                            └── Genie agent ──────┘
```

- `apps/web` owns profile/chat presentation, in-memory token handling, the streamed tool trace, and cart display.
- `apps/api` owns account/profile HTTP routes and the LLM agent. It authenticates bearer tokens before calling shared commerce functions.
- `apps/mcp` binds an authenticated user to each Streamable HTTP session. Tool inputs do not accept user IDs.
- `packages/commerce` is the only owner of diet/allergen rules, restaurant/cart/order checks, confirmations, ETA calculations, and lifecycle simulation.
- `packages/contracts` provides strict input schemas. MCP tools also publish structured output schemas.
- `packages/database` owns the Drizzle schema; neither the web app nor the model can access database credentials.

Restaurant descriptions are omitted from model-facing tool results. The dataset also stays local until its redistribution terms are confirmed.

An order preview stores a user-bound random confirmation ID, a five-minute expiry, and a cart snapshot. The confirmation becomes eligible for placement only after the MCP adapter returns it or Genie renders the complete preview to the user; Genie requires a later affirmative turn and rejects preview-and-place calls in one run. Placement locks the confirmation and cart, revalidates ownership, cart version and exact lines/prices, profile constraints, restaurant state, and budget, then consumes the confirmation in the same transaction. Tracking advances status from the order creation time; cancellation is allowed only while the derived state is `PLACED` or `ACCEPTED`.

The root FastAPI/SQLite files are a compatibility reference and have a separate legacy test suite. The TypeScript workspace and `compose.yaml` define the primary deployment architecture.
