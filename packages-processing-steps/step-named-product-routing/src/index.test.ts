import test from 'node:test';
import assert from 'node:assert/strict';
import { EnvCapability } from '@here.build/arrival';
import {
  decisionSchema,
  executorSchema,
  extractionSchema,
  withWorkflow,
  type ExecuteModel,
} from '@forge/workflow-runtime';
import { loadNamedProductProgram } from './index.js';

const testCapability = EnvCapability.define('forge/test-named-product-routing', {
  configuration: { executeModel: executorSchema },
  symbols: (symbol, s) => {
    const context = s.dict({ text: s.string, revision: s.string, profile: s.string, position: s.integer });
    const decision = s.dict({ answer: s.string, probability: s.union([s.number, s.nil]) });
    const extraction = s.dict({
      value: s.union([s.string, s.number, s.dict({ amount: s.number, currency: s.union([s.string, s.nil]) }), s.nil]),
      quote: s.union([s.string, s.nil]),
    });
    const softwareItem = s.dict({ id: s.string, name: s.string });
    const software = s.union([s.list(softwareItem), s.vector(softwareItem)]);
    const match = s.dict({ id: s.string, name: s.string, decision });
    const matchOutput = [s.dict({ matches: s.list(match), unresolved: s.list(match), searchStatus: s.string, calls: s.integer })] as const;
    const runMatch = async (
      executeModel: ExecuteModel,
      source: { text: string; revision: string; profile: string; position: number },
      items: { id: string; name: string }[],
      label: string,
    ) => {
      const decisionVal = decisionSchema.parse(
        await executeModel({ operation: 'yesno', context: source, question: label }),
      );
      return {
        matches: items.map(item => ({ ...item, decision: decisionVal })),
        unresolved: [],
        searchStatus: 'complete',
        calls: 1,
      };
    };
    return {
      'sage/yesno': symbol.rosetta`sage/yesno: test stub`(
        { input: [context, s.string], output: [decision], cacheClass: 'view', provenance: 'source' },
        async function (source, question) {
          return decisionSchema.parse(await this.configuration.executeModel({ operation: 'yesno', context: source, question }));
        },
      ),
      'model/extraction': symbol.rosetta`model/extraction: test stub`(
        { input: [context, s.foldName, s.string], output: [extraction], cacheClass: 'view', provenance: 'source' },
        async function (source, type, question) {
          if (type !== 'text') throw new Error(`Unexpected extraction type: ${type}`);
          return extractionSchema.parse(await this.configuration.executeModel({ operation: 'extraction', context: source, type: 'text', question }));
        },
      ),
      'catalog/match-hybrid': symbol.rosetta`catalog/match-hybrid: test stub`(
        { input: [context, s.string, software, s.number], output: matchOutput, cacheClass: 'view', provenance: 'source' },
        async function (source, _name, items) {
          return runMatch(this.configuration.executeModel, source, items, 'match-hybrid');
        },
      ),
      'catalog/match-tags': symbol.rosetta`catalog/match-tags: test stub`(
        { input: [context, s.string, software, s.number], output: matchOutput, cacheClass: 'view', provenance: 'source' },
        async function (source, _name, items) {
          return runMatch(this.configuration.executeModel, source, items, 'match-tags');
        },
      ),
    };
  },
});

const job = {
  context: { text: 'Нужна лицензия Shield Test.', revision: 'r1', profile: 'test', position: 1 },
  software: [{ id: 'shield', name: 'Щит-Тест' }],
  threshold: 0.5,
};

test('loadNamedProductProgram loads hybrid (default), tags, choice, and linear modes', async () => {
  const defaultProgram = await loadNamedProductProgram();
  const hybridProgram = await loadNamedProductProgram('hybrid');
  const tagsProgram = await loadNamedProductProgram('tags');
  const choiceProgram = await loadNamedProductProgram('choice');
  const linearProgram = await loadNamedProductProgram('linear');

  assert.equal(defaultProgram, hybridProgram);
  assert.match(hybridProgram, /catalog\/match-hybrid/);
  assert.match(tagsProgram, /catalog\/match-tags/);
  assert.match(choiceProgram, /catalog\/match-names/);
  assert.match(linearProgram, /sage\/yesno/);
  assert.doesNotMatch(linearProgram, /catalog\/match-/);
});

test('named-product.scm routes capability-based, unknown, and named-product branches via workflow-runtime', async () => {
  const program = await loadNamedProductProgram('linear');
  const run = async (executeModel: ExecuteModel) => {
    let out: unknown;
    await withWorkflow(program, { capabilities: [testCapability], config: { executeModel } }, async fn => {
      out = await fn(job);
    });
    return out;
  };

  assert.deepEqual(await run(async () => ({ answer: 'no', probability: 0.1 })), { route: 'capability-based' });
  assert.deepEqual(await run(async () => ({ answer: 'unknown', probability: null })), { route: 'unknown' });
  const named = await run(async req =>
    req.operation === 'extraction' ? { value: 'Shield Test', quote: 'Shield Test' } : { answer: 'yes', probability: 0.9 },
  );
  assert.deepEqual(named, {
    route: 'named-product',
    name: { value: 'Shield Test', quote: 'Shield Test' },
    matches: [{ id: 'shield', name: 'Щит-Тест', decision: { answer: 'yes', probability: 0.9 } }],
    unresolved: [],
  });
});

test('named-product-hybrid.scm and named-product-tags.scm invoke their matching capabilities via workflow-runtime', async () => {
  for (const [mode, expectedQuestion] of [['hybrid', 'match-hybrid'], ['tags', 'match-tags']] as const) {
    const program = await loadNamedProductProgram(mode);
    const seenQuestions: string[] = [];
    let out: unknown;
    const executeModel: ExecuteModel = async req => {
      if (req.operation === 'yesno') seenQuestions.push(req.question);
      return req.operation === 'extraction' ? { value: 'Shield Test', quote: 'Shield Test' } : { answer: 'yes', probability: 0.9 };
    };
    await withWorkflow(program, { capabilities: [testCapability], config: { executeModel } }, async fn => {
      out = await fn(job);
    });
    assert.ok(seenQuestions.includes(expectedQuestion));
    assert.deepEqual(out, {
      route: 'named-product',
      name: { value: 'Shield Test', quote: 'Shield Test' },
      matches: [{ id: 'shield', name: 'Щит-Тест', decision: { answer: 'yes', probability: 0.9 } }],
      unresolved: [],
      'search-status': 'complete',
      'search-calls': 1,
    });
  }
});
