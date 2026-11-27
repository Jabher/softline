# `@forge/data`

Dataset schema validation, JSON loader, and synthetic demo corpus built on `@forge/domain`.

## Exports

- `datasetSchema`, `Dataset` — Zod schema and inferred TypeScript type (`schema`, `procurements`, `products`, `coverage`).
- `loadDataset(path)` — reads and validates a dataset JSON file.
- `demoDataset(now)` — generates an explicitly synthetic `mock` corpus with relative deadlines.

## Scripts

```sh
pnpm --filter @forge/data build
pnpm --filter @forge/data typecheck
```
