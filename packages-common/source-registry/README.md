# @forge/source-registry

Application composition root (`sourceRegistry`) registering all `@forge/source-*` marketplace and catalog plugins via `@forge/source-contract`.

- Combines active adapters (`softline`, `b2b-center`, `bidzaar`, `roseltorg`, `fabrikant`) and prepared source stubs.
- Scripts: `pnpm --filter @forge/source-registry build|typecheck|test`.
- Plugin contract: [source-contract README](../source-contract/README.md).
