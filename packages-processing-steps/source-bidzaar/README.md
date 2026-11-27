# @forge/source-bidzaar

Bidzaar `SourcePlugin` (`bidzaar`) normalizing public buy listings and direct cards from embedded SSR state (`script#bidzaar-state`).

- Synchronous HTML parser without network I/O; rejects pages missing SSR state.
- Scripts: `pnpm --filter @forge/source-bidzaar build|typecheck|test`.
- Contract: [source-contract README](../../packages-common/source-contract/README.md).
