export const datasetDir = new URL('./', import.meta.url);
export const datasetUrl = new URL('dataset.json', datasetDir);
export const baselineResultUrl = new URL('baseline-result.json', datasetDir);

export function resolveDatasetFile(relativePath) {
  return new URL(relativePath, datasetDir);
}
