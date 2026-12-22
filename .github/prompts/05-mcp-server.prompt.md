---
mode: agent
description: Implement and verify the remote authenticated MCP server.
---
Use the official MCP TypeScript SDK and Streamable HTTP at /mcp. Implement exactly eight tools: search_restaurants, get_menu, add_to_cart, view_cart, preview_order, place_order, track_order, cancel_order. Authenticate every request with bearer token, bind each MCP session to the resolved user, and call only shared commerce services. Add protocol smoke tests for initialize, tool listing, tool calls, unauthorized requests, cross-user session access, and session expiry/close.
