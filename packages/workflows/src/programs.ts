import { readFile } from 'node:fs/promises';

/** Compose shared Scheme code once; each invocation still receives its own input snapshot. */
export async function loadProcurementProgram(identitySearch: 'linear' | 'choice' | 'tags' = 'tags'): Promise<string> {
  const [namedProduct, procurement] = await Promise.all([
    readFile(new URL(identitySearch === 'tags' ? '../programs/named-product-tags.scm' : identitySearch === 'choice' ? '../programs/named-product-choice.scm' : '../programs/named-product.scm', import.meta.url), 'utf8'),
    readFile(new URL('../programs/procurement.scm', import.meta.url), 'utf8'),
  ]);
  return `(define route-named-product (begin ${namedProduct}\n))\n${procurement}`;
}
