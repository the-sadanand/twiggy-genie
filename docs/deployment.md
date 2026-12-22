# Deployment

## Local Compose

1. Ensure `data/normalized/restaurants.json` and `dishes.json` exist; seed data is not committed until its redistribution terms are confirmed.
2. Copy `.env.example` to `.env` and set `LLM_API_KEY` to enable chat. Never commit `.env`.
3. Run `docker compose up --build`. Compose starts PostgreSQL, the API applies the migration, and a one-shot seed container imports the catalog before MCP/web become ready.
4. Use `http://localhost:3000`, `http://localhost:4000/health`, and `http://localhost:4001/health`.

The Compose Postgres password default is for local development only. Set a strong `POSTGRES_PASSWORD` for any shared environment.

## Hosted services

1. Provision a managed PostgreSQL database and deploy `apps/api/Dockerfile` and `apps/mcp/Dockerfile` as separate services with the same `DATABASE_URL`.
2. The API container runs migrations before startup. Seed once from a trusted environment containing the data files using `pnpm db:seed`.
3. Configure `LLM_BASE_URL`, `LLM_API_KEY`, `LLM_MODEL`, and a strict `WEB_ORIGIN` on the API service. Keep the key server-side.
4. Deploy `apps/web` to Vercel or use `apps/web/Dockerfile`; set `NEXT_PUBLIC_API_URL` and `NEXT_PUBLIC_MCP_URL` at build time.
5. Check both `/health` endpoints, create an evaluation token, initialize the remote MCP server with `Authorization: Bearer <token>`, and call a safe search tool.
6. Run `pnpm eval` against a non-production seeded deployment. It may create simulated orders on its fresh evaluation users.

Do not report the application as live or production-ready until database migrations/seeding, authenticated MCP protocol tests, and a configured live-agent evaluation pass.
