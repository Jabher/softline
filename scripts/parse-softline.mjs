import { readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { normalizeHtml } from '../packages-processing-steps/source-softline/dist/index.js';
const [url, htmlPath, outputPath] = process.argv.slice(2);
if (!url || !htmlPath || !outputPath) throw new Error('Usage: node scripts/parse-softline.mjs <source-url> <saved.html> <output.json>');
const observation = normalizeHtml({ url, html: await readFile(htmlPath, 'utf8'), artifactUri: resolve(htmlPath), observedAt: new Date().toISOString(), provenance: 'replay' });
await writeFile(outputPath, JSON.stringify(observation, null, 2));
console.log(JSON.stringify({ output: resolve(outputPath), records: observation.records.length, issues: observation.issues }));
