import { readFile } from 'node:fs/promises';
import { productKnowledgeSchema } from '@forge/workflow-runtime';

/** Load the Arrival Scheme program for extracting catalog product capabilities. */
export async function loadCatalogProductProgram(): Promise<string> {
  return readFile(new URL('../programs/catalog-product.scm', import.meta.url), 'utf8');
}

/** Validate product knowledge payload and verify every capability quote appears in source text. */
export function validateProductKnowledge(source: { text: string }, raw: unknown) {
  const result = productKnowledgeSchema.parse(raw);
  if (result.capabilities.some(item => !source.text.includes(item.quote))) {
    throw new Error('Product quote absent from source');
  }
  return result;
}
