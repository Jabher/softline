import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { z } from 'zod';
import { extractPositionDescriptions, PROMPT_VERSION } from './index.js';
import { evalCaseSchema, scoreExtraction } from './evaluation.js';

const cases = z.array(evalCaseSchema).parse(JSON.parse(await readFile(new URL('../fixtures/cases.json', import.meta.url), 'utf8')));
const selected = process.argv.slice(2);
const tests = cases.filter(testCase => !selected.length || selected.includes(testCase.id));
if (!tests.length || selected.some(id => !cases.some(testCase => testCase.id === id))) throw new Error('Unknown or empty eval case selection');
const useOpenRouter = process.env.POSITION_EVAL_PROVIDER === 'openrouter';
const hasExplicitKey = Boolean(process.env.SCHEMATRON_API_KEY?.trim());
const endpoint = useOpenRouter
  ? (process.env.OPENROUTER_ENDPOINT ?? 'https://openrouter.ai/api/v1')
  : (process.env.SCHEMATRON_ENDPOINT ??
    (hasExplicitKey ? (process.env.OPENROUTER_ENDPOINT ?? 'https://openrouter.ai/api/v1') : 'http://127.0.0.1:1234/v1'));
const apiKey = useOpenRouter
  ? (process.env.OPENROUTER_API_KEY ?? process.env.SCHEMATRON_API_KEY)
  : (process.env.SCHEMATRON_API_KEY ?? (endpoint.includes('openrouter.ai') ? process.env.OPENROUTER_API_KEY : undefined));
if ((useOpenRouter || endpoint.includes('openrouter.ai')) && !apiKey?.trim()) {
  throw new Error('OPENROUTER_API_KEY or SCHEMATRON_API_KEY is required when using OpenRouter');
}
const model = process.env.SCHEMATRON_MODEL ?? process.env.OPENROUTER_MODEL ?? 'schematron-8b';
const directory = resolve(process.env.POSITION_EVAL_OUTPUT ?? new URL(`../../../outputs/position-extraction/${new Date().toISOString().replaceAll(':', '-')}/`, import.meta.url).pathname);
await mkdir(directory, { recursive: true });
await writeFile(resolve(directory, 'manifest.json'), JSON.stringify({ profile: PROMPT_VERSION, provider: useOpenRouter || endpoint.includes('openrouter.ai') ? 'openrouter' : 'local', model, endpoint, cases: tests, createdAt: new Date().toISOString() }, null, 2));
const summaries = [];
for (const testCase of tests) {
  const run = await extractPositionDescriptions(testCase.input, { endpoint, model, ...(apiKey ? { apiKey } : {}) });
  const score = run.status === 'ok' ? scoreExtraction(testCase, run.extraction) : null;
  await writeFile(resolve(directory, `${testCase.id}.json`), JSON.stringify({ testCase, run, score }, null, 2));
  const summary = { id: testCase.id, split: testCase.split, status: run.status, error: run.status === 'error' ? run.error : null, elapsedMs: run.trace.elapsedMs, score };
  summaries.push(summary);
  await writeFile(resolve(directory, 'summary.json'), JSON.stringify(summaries, null, 2));
  console.log(JSON.stringify(summary));
}
const valid = summaries.flatMap(summary => summary.score ? [summary.score] : []);
const aggregate = {
  total: summaries.length, valid: valid.length, errors: summaries.length - valid.length,
  passed: valid.filter(score => score.passed).length,
  requiredLinks: tests.reduce((sum, c) => sum + c.expected.positions.reduce((n, p) => n + p.required.length, 0), 0),
  foundLinks: valid.reduce((sum, score) => sum + score.foundLinks, 0),
  leakedLinks: valid.reduce((sum, score) => sum + score.leakedLinks, 0),
  assessedForbiddenLinks: valid.reduce((sum, score) => sum + score.assessedForbiddenLinks, 0),
  forbiddenLinks: tests.reduce((sum, c) => sum + c.expected.positions.reduce((n, p) => n + p.forbidden.length, 0), 0),
  unmatchedExpectedPositions: tests.reduce((sum, c) => sum + c.expected.positions.length, 0) - valid.reduce((sum, score) => sum + score.matchedPositions, 0),
  extraActualPositions: valid.reduce((sum, score) => sum + score.extraActualPositions, 0),
  forbiddenAssignments: valid.reduce((sum, score) => sum + score.forbiddenAssignments, 0),
};
await writeFile(resolve(directory, 'aggregate.json'), JSON.stringify(aggregate, null, 2));
console.log(JSON.stringify({ directory, ...aggregate }));
if (aggregate.errors) process.exitCode = 1;
