# @forge/artifacts

Content-addressed local artifact storage (`LocalArtifactStore`) for generated XLSX reports, PDF quotations, and attachment blobs.

- Validates single-component filenames and computes SHA-256 digests matching `@forge/domain` `Artifact` records.
- Scripts: `pnpm --filter @forge/artifacts build|typecheck|test`.
