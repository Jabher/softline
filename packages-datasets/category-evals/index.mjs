export const datasetDir = new URL('./', import.meta.url);
export const categoriesUrl = new URL('categories.json', datasetDir);
export const inputsUrl = new URL('inputs.jsonl', datasetDir);
export const goldUrl = new URL('gold.jsonl', datasetDir);

export const v2Dir = new URL('v2/', datasetDir);
export const v2CategoriesUrl = new URL('categories.json', v2Dir);
export const v2InputsUrl = new URL('inputs.jsonl', v2Dir);
export const v2GoldUrl = new URL('gold.jsonl', v2Dir);
export const v2ManifestUrl = new URL('manifest.json', v2Dir);
export const v2PublicExcerptsUrl = new URL('public-excerpts.json', v2Dir);

export function resolveDatasetFile(relativePath) {
  return new URL(relativePath, datasetDir);
}
