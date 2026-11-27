import { resolve } from 'node:path';
import { performScan } from '../packages-pipeline/pipeline/dist/scan.js';
const root = resolve(import.meta.dirname, '..');
const result = await performScan({ config: {
 mode: 'static', sourceId: 'b2b-center', listingUrl: 'https://www.b2b-center.ru/search/industry/programmnoe-obespechenie-it/',
 catalogPath: 'unused', stateDir: 'outputs/custdev-v1/source', maxPages: 20, maxLinks: 200,
}, configDir: root, catalog: [] }, new Date().toISOString());
console.log(JSON.stringify({ datasetPath: result.datasetPath, records: result.procurements.length, coverage: result.coverage, errors: result.errors }));
