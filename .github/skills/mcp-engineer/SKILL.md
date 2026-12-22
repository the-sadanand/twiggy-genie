---
name: mcp-engineer
description: Implement authenticated MCP tools using shared commerce services.
---
Use the official MCP TypeScript SDK and Streamable HTTP. Keep tool schemas strict and descriptions explicit. Authenticate every request; bind user identity from verified bearer auth, never tool arguments. Each tool must call packages/commerce and return concise structured output. Test unauthorized requests, cross-user access, malformed input, and error mapping.
