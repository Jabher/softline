import { readFile } from 'node:fs/promises';

export type NamedProductMode = 'hybrid' | 'tags' | 'choice' | 'linear';

/** Load the Arrival Scheme program for routing a procurement position by named product vs capabilities. */
export async function loadNamedProductProgram(mode: NamedProductMode = 'hybrid'): Promise<string> {
  const path =
    mode === 'hybrid'
      ? '../programs/named-product-hybrid.scm'
      : mode === 'tags'
        ? '../programs/named-product-tags.scm'
        : mode === 'choice'
          ? '../programs/named-product-choice.scm'
          : '../programs/named-product.scm';
  return readFile(new URL(path, import.meta.url), 'utf8');
}
