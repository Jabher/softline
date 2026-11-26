import { randomUUID } from 'node:crypto';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { z } from 'zod';
import { parseCatalog } from '@forge/catalog';
import { productSchema, type FeatureDefinition, type Procurement } from '@forge/domain';
import { runSourceScan } from '@forge/marketplaces';
import { createOpenAiCompatibleModel, type JsonModel, type ModelUsage } from '@forge/models';
import { createSamosborHttpTransport, type ListingReaderTransport } from '@forge/page-reader';

const common = { sourceId: z.enum(['b2b-center', 'fabrikant']), listingUrl: z.url(), catalogPath: z.string().min(1), outputDir: z.string().optional(), maxLinks: z.number().int().min(0).max(100).optional(), discoveryBudget: z.number().int().min(0).max(30).optional() };
export const scanConfigSchema = z.discriminatedUnion('mode', [z.object({ mode: z.literal('replay'), ...common, replayPath: z.string().min(1) }), z.object({ mode: z.literal('live'), ...common })]);
export type ScanConfig = z.infer<typeof scanConfigSchema>;

const replaySchema = z.object({
  listing: z.object({ url: z.url(), html: z.string(), observedAt: z.string() }),
  pages: z.array(z.object({ externalId: z.string(), url: z.url(), text: z.string(), observedAt: z.string().optional(), attachments: z.array(z.object({ url: z.url(), name: z.string(), text: z.string().nullable() })).optional() })),
  fixedByExternalId: z.record(z.string(), z.unknown()),
  discoveryByExternalId: z.record(z.string(), z.array(z.unknown())),
});
export const scanInputSchema = z.object({ config: scanConfigSchema, configDir: z.string(), catalog: z.array(productSchema), replay: replaySchema.optional() });
export type ScanInput = z.infer<typeof scanInputSchema>;

async function jsonFile(path: string): Promise<unknown> { const raw: unknown = JSON.parse(await readFile(path, 'utf8')); return raw; }

/** Freeze config, catalog, and replay content before the graph receives a request. */
export async function loadScanInput(configPath: string): Promise<ScanInput> {
  const path = resolve(configPath);
  const config = scanConfigSchema.parse(await jsonFile(path));
  const configDir = dirname(path);
  const catalog = parseCatalog(await jsonFile(resolve(configDir, config.catalogPath)));
  const replay = config.mode === 'replay' ? replaySchema.parse(await jsonFile(resolve(configDir, config.replayPath))) : undefined;
  return scanInputSchema.parse({ config, configDir, catalog, replay });
}

function replayModel(pages: z.infer<typeof replaySchema>['pages'], answers: Readonly<Record<string, unknown>>, usage: ModelUsage[], cursors?: Map<string, number>): JsonModel {
  return { async completeJson(prompt) {
    const outer = z.object({ document: z.string() }).parse(JSON.parse(prompt));
    const source = z.object({ page: z.object({ url: z.url() }) }).parse(JSON.parse(outer.document));
    const page = pages.find((entry) => entry.url === source.page.url);
    if (!page) throw new Error(`Replay has no page for ${source.page.url}`);
    const answer = answers[page.externalId];
    if (answer === undefined) throw new Error(`Replay has no model answer for ${page.externalId}`);
    let value: unknown = answer;
    if (cursors) {
      const responses = z.array(z.unknown()).parse(answer);
      const cursor = cursors.get(page.externalId) ?? 0;
      if (cursor >= responses.length) throw new Error(`Replay discovery answers exhausted for ${page.externalId}`);
      value = responses[cursor]; cursors.set(page.externalId, cursor + 1);
    }
    const record = { provider: 'replay', model: 'fixture', inputTokens: null, outputTokens: null };
    usage.push(record);
    return { value, usage: record };
  } };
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

export async function performScan(raw: unknown, observedAt: string, env: NodeJS.ProcessEnv = process.env): Promise<{ schema: FeatureDefinition[]; procurements: Procurement[]; products: ReturnType<typeof parseCatalog>; coverage: Awaited<ReturnType<typeof runSourceScan>>['coverage'][]; snapshotPath: string; datasetPath: string; mode: 'live' | 'replay'; errors: Awaited<ReturnType<typeof runSourceScan>>['errors'] }> {
  const input = scanInputSchema.parse(raw);
  const { config } = input;
  const fromConfig = (relative: string): string => resolve(input.configDir, relative);
  const products = parseCatalog(input.catalog);
  const usage: ModelUsage[] = [];
  let reader: ListingReaderTransport;
  let fixedModel: JsonModel;
  let discoveryModel: JsonModel;
  if (config.mode === 'replay') {
    const fixture = input.replay;
    if (!fixture) throw new Error('Frozen replay fixture is required');
    reader = { async readHtml(url) { if (url !== fixture.listing.url) throw new Error('Replay listing URL mismatch'); return fixture.listing; }, async read(url) { const page = fixture.pages.find((entry) => entry.url === url); if (!page) throw new Error(`Replay page missing: ${url}`); return { url: page.url, text: page.text, complete: true, observedAt: page.observedAt, attachments: page.attachments }; } };
    fixedModel = replayModel(fixture.pages, fixture.fixedByExternalId, usage);
    discoveryModel = replayModel(fixture.pages, fixture.discoveryByExternalId, usage, new Map());
  } else {
    const samosborUrl = env.SAMOSBOR_URL;
    const samosborToken = env.SAMOSBOR_TOKEN;
    const cloudKey = env.CLOUD_RU_MODELS_KEY_SECRET;
    if (!samosborUrl || !samosborToken || !cloudKey) throw new Error('Live scan requires SAMOSBOR_URL, SAMOSBOR_TOKEN, CLOUD_RU_MODELS_KEY_SECRET');
    reader = createSamosborHttpTransport({ baseUrl: samosborUrl, token: samosborToken });
    const model = createOpenAiCompatibleModel({ baseUrl: 'https://foundation-models.api.cloud.ru/v1', apiKey: cloudKey, model: 'GigaChat/GigaChat-4-708B-A41', provider: 'gigachat', timeoutMs: 120_000 });
    const logged: JsonModel = { async completeJson(prompt, signal) { const response = await model.completeJson(prompt, signal); usage.push(response.usage); return response; } };
    fixedModel = logged; discoveryModel = logged;
  }
  const result = await runSourceScan(config.sourceId, config.listingUrl, { reader, fixedModel, discoveryModel, observedAt, provenance: config.mode, maxLinks: config.maxLinks ?? (config.mode === 'live' ? 5 : 25), discoveryBudget: config.discoveryBudget ?? (config.mode === 'live' ? 4 : 12) });
  const dataset = { schema: schemaForProcurements(result.procurements), procurements: result.procurements, products, coverage: [result.coverage] };
  const outputDir = config.outputDir ? fromConfig(config.outputDir) : resolve(input.configDir, 'outputs');
  await mkdir(outputDir, { recursive: true });
  const scanId = randomUUID();
  const snapshotPath = resolve(outputDir, `scan-${scanId}.json`);
  const datasetPath = resolve(outputDir, `dataset-${scanId}.json`);
  await writeFile(snapshotPath, JSON.stringify({ createdAt: observedAt, mode: config.mode, sourceId: config.sourceId, listingUrl: config.listingUrl, documents: result.documents, procurements: result.procurements, coverage: result.coverage, errors: result.errors, discovery: result.discovery, usage, catalog: { path: fromConfig(config.catalogPath), count: products.length } }, null, 2));
  await writeFile(datasetPath, JSON.stringify(dataset, null, 2));
  return { ...dataset, snapshotPath, datasetPath, mode: config.mode, errors: result.errors };
}
