# @forge/api

HTTP API service exposing reactive report requests, source scans, and artifact queries backed by `@forge/pipeline` and `@forge/reactive-pg`.

- Requires `DATABASE_URL`; configures mail via `MAIL_MODE` / `createMailTransportFromEnv`.
- Scripts: `pnpm --filter @forge/api build|typecheck|start`.
