# @forge/mail

Mail transport abstraction (`MailTransport`) with file outbox (`FileMailTransport`) and Postbox/SMTP delivery (`createMailTransportFromEnv`).

- Uses idempotency keys (`intentId`) and a persistent delivery journal to distinguish pending, sent, and rejected sends.
- Scripts: `pnpm --filter @forge/mail build|typecheck|test`.
