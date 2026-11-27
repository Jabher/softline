# @forge/reactive-pg

PostgreSQL `StateStore` implementation (`PgStore`) for `@forge/reactive-core`.

- Stores reactive graph state and facts in a single JSONB row (`forge_reactive_state`) with CAS revision updates.
- Scripts: `pnpm --filter @forge/reactive-pg build|typecheck|test` (PostgreSQL test runs when `DATABASE_URL` is set).
- Design notes: [reactive-core README](../reactive-core/README.md).
