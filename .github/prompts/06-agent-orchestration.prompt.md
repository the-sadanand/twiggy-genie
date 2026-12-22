---
mode: agent
description: Harden the provider-configurable food ordering agent.
---
Use the OpenAI-compatible chat completions adapter configured by LLM_BASE_URL, LLM_API_KEY, and LLM_MODEL. Keep tool execution server-side. Require explicit user approval before place_order and an additional explicit approval before previewing carts above ₹2,000. Preserve conversation context without trusting model-supplied user IDs. Never invent delivery ETAs; require customer coordinates for the current straight-line estimate or return null.
