import { readFile } from 'node:fs/promises';

export const datasetDir = new URL('./', import.meta.url);
export const inputsUrl = new URL('inputs.jsonl', datasetDir);
export const goldUrl = new URL('gold.jsonl', datasetDir);
export const manifestUrl = new URL('manifest.json', datasetDir);

function parseJsonl(text) {
  return text.trim().split('\n').filter(Boolean).map(line => JSON.parse(line));
}

export async function loadRealAnnotatedEval() {
  const [inputsRaw, goldRaw, manifestRaw] = await Promise.all([
    readFile(inputsUrl, 'utf8'),
    readFile(goldUrl, 'utf8'),
    readFile(manifestUrl, 'utf8'),
  ]);
  return {
    inputs: parseJsonl(inputsRaw),
    gold: parseJsonl(goldRaw),
    manifest: JSON.parse(manifestRaw),
  };
}
