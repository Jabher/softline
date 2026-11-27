export const datasetDir = new URL('./', import.meta.url);
export const snapshot20261126Url = new URL('2026-11-26.json', datasetDir);
export const latestSnapshotUrl = snapshot20261126Url;

export function resolveDatasetFile(relativePath) {
  return new URL(relativePath, datasetDir);
}
