---
mode: agent
description: Prepare production-like deployment and smoke checks.
---
Review the Render API/MCP blueprint and Vercel web setup. Use Neon Postgres or another managed PostgreSQL provider. Configure API and MCP with the same DATABASE_URL; configure LLM provider secrets only on API. Set WEB_ORIGIN and NEXT_PUBLIC_API_URL/NEXT_PUBLIC_MCP_URL. Run migration, seed, health checks, bearer token issuance, MCP initialize/tool-list, and one safe search. Report free-tier sleep/cold-start limitations and never claim deployment success without a live URL and successful smoke tests.
