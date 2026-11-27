export const datasetDir = new URL('./', import.meta.url);
export const catalogUrl = new URL('catalog.json', datasetDir);
export const inputsUrl = new URL('inputs.jsonl', datasetDir);
export const goldUrl = new URL('gold.jsonl', datasetDir);
export const manifestUrl = new URL('manifest.json', datasetDir);

export function resolveDatasetFile(relativePath) {
  return new URL(relativePath, datasetDir);
}
