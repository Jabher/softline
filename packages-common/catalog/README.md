# @forge/catalog

Catalog validation (`parseCatalog`) and lookup helpers (`catalogById`) over `@forge/domain` `Product` records.

- Rejects duplicate product IDs or SKUs; keeps unknown prices and VAT as `null`.
- Scripts: `pnpm --filter @forge/catalog build|typecheck|test`.
