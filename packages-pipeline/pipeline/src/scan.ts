import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { parseCatalog } from '@forge/catalog';
import { productSchema, type FeatureDefinition, type Procurement } from '@forge/domain';
import { scanB2bStatic } from './b2b-static.js';

export const scanConfigSchema = z.object({
  mode: z.literal('static'),
  sourceId: z.literal('b2b-center'),
  listingUrl: z.url(),
  catalogPath: z.string().min(1),
  stateDir: z.string().min(1),
  maxLinks: z.number().int().min(1).max(200).optional(),
  maxPages: z.number().int().min(1).max(20).default(2),
});
export type ScanConfig = z.infer<typeof scanConfigSchema>;
export const scanInputSchema = z.object({ config: scanConfigSchema, configDir: z.string(), catalog: z.array(productSchema) });
export type ScanInput = z.infer<typeof scanInputSchema>;

async function jsonFile(path: string): Promise<unknown> { return JSON.parse(await readFile(path, 'utf8')); }

/** Freeze config and catalog before the graph receives a request. */
export async function loadScanInput(configPath: string): Promise<ScanInput> {
  const path = resolve(configPath);
  const config = scanConfigSchema.parse(await jsonFile(path));
  const configDir = dirname(path);
  const catalog = parseCatalog(await jsonFile(resolve(configDir, config.catalogPath)));
  return scanInputSchema.parse({ config, configDir, catalog });
}

function schemaForProcurements(procurements: readonly Procurement[]): FeatureDefinition[] {
  const definitions = new Map<string, FeatureDefinition>();
  for (const procurement of procurements) for (const feature of procurement.features) {
    const id = feature.featureId;
    const value = feature.value;
    const type = id === 'fixed.deadline' || id === 'fixed.publishedAt' || id === 'fixed.quoteValidUntil' ? 'date' : id === 'fixed.amountKopecks' || id.endsWith('.quantity') ? 'number' : typeof value === 'boolean' ? 'boolean' : typeof value === 'number' ? 'number' : 'text';
    definitions.set(id, { id, label: id, type, unit: id === 'fixed.amountKopecks' ? 'коп.' : null });
  }
  return [...definitions.values()].sort((a, b) => a.id.localeCompare(b.id));
}

export async function performScan(raw: unknown, observedAt: string): Promise<{ schema: FeatureDefinition[]; procurements: Procurement[]; products: ReturnType<typeof parseCatalog>; coverage: Awaited<ReturnType<typeof scanB2bStatic>>['coverage'][]; snapshotPath: string; datasetPath: string; mode: 'static'; errors: Awaited<ReturnType<typeof scanB2bStatic>>['errors'] }> {
  const input = scanInputSchema.parse(raw);
  const { config } = input;
  const stateDir = resolve(input.configDir, config.stateDir);
  const products = parseCatalog(input.catalog);
  const result = await scanB2bStatic({ listingUrl: config.listingUrl, stateDir, maxPages: config.maxPages, maxLinks: config.maxLinks ?? 10 }, observedAt);
  const dataset = { schema: schemaForProcurements(result.procurements), procurements: result.procurements, products, coverage: [result.coverage] };
  const datasetPath = resolve(stateDir, 'dataset.json');
  await writeFile(datasetPath, JSON.stringify(dataset, null, 2));
  return { ...dataset, datasetPath, snapshotPath: result.snapshotPath, mode: 'static', errors: result.errors };
}
