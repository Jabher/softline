export const datasetDir = new URL('./', import.meta.url);
export const catalogUrl = new URL('catalog.json', datasetDir);
export const inputsUrl = new URL('inputs.jsonl', datasetDir);
export const casesUrl = new URL('cases.jsonl', datasetDir);

export function resolveDatasetFile(relativePath) {
  return new URL(relativePath, datasetDir);
}
