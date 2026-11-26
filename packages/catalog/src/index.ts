import { productSchema, type Product } from '@forge/domain';

/** Catalog imports remain explicitly sourced; unknown price and VAT stay null. */
export function parseCatalog(input: unknown): Product[] {
  const products = productSchema.array().parse(input);
  const ids = new Set<string>();
  const skus = new Set<string>();
  for (const product of products) {
    if (ids.has(product.id) || skus.has(product.sku)) throw new Error(`Duplicate catalog id or SKU: ${product.sku}`);
    ids.add(product.id); skus.add(product.sku);
  }
  return products;
}

export function catalogById(products: readonly Product[]): Map<string, Product> { return new Map(products.map((product) => [product.id, product])); }
