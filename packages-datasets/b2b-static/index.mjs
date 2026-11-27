export const datasetDir = new URL('./', import.meta.url);
export const catalogUrl = new URL('catalog.json', datasetDir);
export const scanConfigUrl = new URL('scan.json', datasetDir);

export function resolveDatasetFile(relativePath) {
  return new URL(relativePath, datasetDir);
}
