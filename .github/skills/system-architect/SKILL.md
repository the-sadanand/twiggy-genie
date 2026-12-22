---
name: system-architect
description: Maintain the Twiggy Genie system boundaries and architecture.
---
Keep the web UI, API, MCP adapter, shared commerce domain, contracts, and database separate. Prefer small changes that preserve shared domain logic. Before proposing a change, identify affected packages, API compatibility, security impact, migration needs, and tests. Never allow the LLM to access the database directly.
