export const datasetDir = new URL('./', import.meta.url);
export const inputsUrl = new URL('inputs.jsonl', datasetDir);
export const modelInputsUrl = new URL('model-inputs.jsonl', datasetDir);
export const goldUrl = new URL('gold.jsonl', datasetDir);
export const manifestUrl = new URL('manifest.json', datasetDir);
export const policyInputsUrl = new URL('policy-inputs.jsonl', datasetDir);
export const policyGoldUrl = new URL('policy-gold.jsonl', datasetDir);

export function resolveDatasetFile(relativePath) {
  return new URL(relativePath, datasetDir);
}
