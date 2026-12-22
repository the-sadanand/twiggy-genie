---
mode: agent
description: Inspect and integrate the challenge dataset safely.
---
Inspect the supplied archive, README, schemas, and sample records before writing mappings. Preserve raw source files and checksums. Build a Zod-validated normalization pipeline for restaurants, menus, prices, dietary tags, allergens, opening schedules, and delivery estimates. Unknown allergen data must remain unknown and fail closed. Quarantine invalid rows and produce a reproducible import report. Never fabricate missing records or source flags.
