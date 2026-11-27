# @forge/worker

Background reactive worker (`@forge/reactive-core` + `@forge/reactive-pg`) draining pipeline tasks and scheduling morning report releases.

- Requires `DATABASE_URL`; supports `REPORT_TIMEZONE`, `REPORT_HOUR`, and `MAIL_MODE` environment settings.
- Scripts: `pnpm --filter @forge/worker build|typecheck|test|start`.
