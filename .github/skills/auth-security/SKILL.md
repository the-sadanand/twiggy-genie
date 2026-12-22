---
name: auth-security
description: Authenticate opaque bearer tokens by hash, expiry, and revocation.
---
Authenticate opaque bearer tokens by hash, expiry, and revocation. Derive user identity from the token only. Ensure every query is user-scoped and every MCP session is bound to the authenticated user. Never trust userId supplied by a model.
