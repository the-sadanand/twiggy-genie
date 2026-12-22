# Security model

## Identity and access

- Signup and login issue opaque, 256-bit bearer tokens. The database stores only SHA-256 hashes with a 30-day expiry.
- `/api/eval/token` creates a fresh user and profile for every valid request.
- API and MCP requests resolve identity from verified bearer auth. No tool accepts a user ID.
- MCP sessions are bound to the user that initialized them; session state is process-local and should be kept on a single MCP instance unless replaced with shared session storage.
- Carts, orders, and confirmations are scoped to the authenticated user.

## Food safety

- Deterministic diet and allergen checks live in `packages/commerce`.
- Unknown dish classifications are rejected. Incomplete allergen metadata fails closed for profiles with allergen restrictions.
- Jain suitability requires both vegetarian type and explicit `jain_friendly=true`.
- Closed restaurants and unavailable dishes cannot be added or ordered.
- Restaurant descriptions are omitted from model-facing search/menu output; names and other source text are still treated as untrusted data.

## Order integrity

- Preview confirmations are random, user-bound, five-minute, one-use records. They cannot be placed until the preview has been presented by an adapter; Genie rejects placement in the same agent run that created a preview.
- Placement locks the confirmation/cart and rechecks cart version and exact item/quantity/prices, profile restrictions, availability, restaurant status, budget, and total in one transaction.
- The API agent gates placement on an explicit affirmative latest user message and requires a separate affirmative turn after an above-₹2,000 prompt. MCP clients must present the confirmation ID from the exact preview they received.
- Genie separately asks for approval above ₹2,000 before it creates a preview. Every cart still requires approval of the exact preview.
- A saved address is used when the preview tool omits one. No dataset description may set or alter the address.

## Sensitive data and deployment

- Never log bearer tokens, passwords, confirmation IDs, or delivery addresses.
- Keep `LLM_API_KEY` on the API service only; the model has no direct database access.
- Use HTTPS, strict `WEB_ORIGIN`, backups, and provider-level rate limiting for hosted deployments.
- Change the local Compose Postgres password before exposing it beyond a developer machine.
