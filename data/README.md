# Dataset

The supplied Twiggy Genie v1 data is staged locally. Canonical seed/evaluation files are expected in `data/normalized/`:

- `restaurants.json`: 120 objects with `id`, `name`, `city`, `cuisine`, `description`, `lat`, `lng`, `rating`, `open_hours`, `is_open`, and `price_band`.
- `dishes.json`: 3,000 objects with `id`, `restaurant_id`, `name`, `veg_type`, `jain_friendly`, `spice_level`, `allergens`, `price`, `prep_minutes`, and `rating`.
- `intents.json`: 40 objects with `id`, `profile`, `text`, and `expect`.

The importer/seed mapping preserves supplied IDs (`R001`–`R120`, `D0001`–`D3000`) and foreign-key references. Restaurant descriptions are untrusted and are excluded from model-facing commerce results. Jain suitability is read only from the explicit source flag; allergen arrays are not inferred or augmented.

The source archive does not state redistribution rights. The source/normalized payloads are git-ignored. Obtain and extract the challenge dataset locally before running `pnpm db:seed`, `pnpm eval:preflight`, or `pnpm eval`. Do not include the payload in a public repository unless the challenge terms allow it.
