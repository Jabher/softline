import { searchCatalogTags } from './catalog-tags.js';
import { searchCatalog } from './catalog-search.js';
import { EnvCapability } from '@here.build/arrival';
import { decisionSchema, discoverySchema, extractionSchema, executorSchema, inputSchema, productKnowledgeSchema, requirementSchema } from './contracts.js';

/** Configuration supplies the transport; source/profile versions are explicit call arguments. */
export const procurementCapability = EnvCapability.define('forge/procurement', {
  configuration: { executeModel: executorSchema, workflowInput: inputSchema },
  symbols: (symbol, s) => {
    const context = s.dict({ text: s.string, revision: s.string, profile: s.string, position: s.integer });
    const feature = s.dict({ id: s.string, question: s.string, expected: s.boolean });
    const category = s.dict({ id: s.string, description: s.string, features: s.union([s.list(feature), s.vector(feature)]) });
    const decision = s.dict({ answer: s.string, probability: s.union([s.number, s.nil]) });
    const extraction = s.dict({ value: s.union([s.string, s.number, s.dict({ amount: s.number, currency: s.union([s.string, s.nil]) }), s.nil]), quote: s.union([s.string, s.nil]) });
    const requirement = s.dict({ scope: s.union([s.literal("product"), s.literal("supplier"), s.literal("commercial")]), text: s.string, quote: s.string });
    const input = s.dict({ context, categories: s.list(category), software: s.list(s.dict({ id: s.string, name: s.string })), threshold: s.number, maxPositions: s.integer, discoveryLimit: s.integer, extractUncovered: s.boolean });
    return {
      'workflow/input': symbol.rosetta`workflow/input: Read the host input snapshot; never memoized across configurations`(
        { input: [], output: [input] }, function () { return this.configuration.workflowInput; }),
      'position/context': symbol.rosetta`position/context: Focus a document on a one-based procurement position`(
        { input: [context, s.integer], output: [context], cacheClass: 'pure' },
        function (source, position) { return { ...source, position }; }),
      'catalog/match-names': symbol.rosetta`catalog/match-names: Gate catalog batches, choose and verify identities; preserve ambiguity and exhaustion`(
        { input: [context, s.string, s.union([s.list(s.dict({ id: s.string, name: s.string })), s.vector(s.dict({ id: s.string, name: s.string }))]), s.number], output: [s.dict({ matches: s.list(s.dict({ id: s.string, name: s.string, decision })), unresolved: s.list(s.dict({ id: s.string, name: s.string, decision })), searchStatus: s.string, calls: s.integer })], cacheClass: 'view', provenance: 'source' },
        async function (source, name, software, threshold) { return searchCatalog(source, name, software, threshold, this.configuration.executeModel); }),
      'catalog/match-tags': symbol.rosetta`catalog/match-tags: Gate catalog, evaluate up to 120 independent tags per batch and verify positives`(
        { input: [context, s.string, s.union([s.list(s.dict({ id: s.string, name: s.string })), s.vector(s.dict({ id: s.string, name: s.string }))]), s.number], output: [s.dict({ matches: s.list(s.dict({ id: s.string, name: s.string, decision })), unresolved: s.list(s.dict({ id: s.string, name: s.string, decision })), searchStatus: s.string, calls: s.integer })], cacheClass: 'view', provenance: 'source' },
        async function (source, name, software, threshold) { return searchCatalogTags(source, name, software, threshold, this.configuration.executeModel); }),
      'sage/yesno': symbol.rosetta`sage/yesno: Evaluate a Russian question in the explicit document and position scope`(
        { input: [context, s.string], output: [decision], cacheClass: 'view', provenance: 'source' },
        async function (source, question) {
          return decisionSchema.parse(await this.configuration.executeModel({ operation: 'yesno', context: source, question }));
        }),
      'model/extraction': symbol.rosetta`model/extraction: Extract one typed mention; absence remains null`(
        { input: [context, s.foldName, s.string], output: [extraction], cacheClass: 'view', provenance: 'source' },
        async function (source, type, question) {
          const parsedType = extractionType(type);
          const result = extractionSchema.parse(await this.configuration.executeModel({ operation: 'extraction', context: source, type: parsedType, question }));
          if (result.quote !== null && !source.text.includes(result.quote)) throw new Error('Extraction quote absent from source');
          if (result.value !== null && result.quote === null) throw new Error('Extraction value needs evidence');
          if (result.value !== null && (parsedType === 'integer' || parsedType === 'decimal') && (typeof result.value !== 'number' || (parsedType === 'integer' && !Number.isSafeInteger(result.value)))) throw new Error('Invalid numeric extraction');
          return result;
        }),
      'positions/numbers': symbol.rosetta`positions/numbers: Validate the extracted count and produce bounded one-based position numbers`(
        { input: [extraction, s.integer], output: [s.list(s.integer)], cacheClass: 'pure' },
        function (result, limit) {
          if (typeof result.value !== 'number' || !Number.isSafeInteger(result.value) || result.value < 0 || result.value > limit) throw new Error('Position count unknown or outside budget');
          return Array.from({ length: result.value }, (_, index) => index + 1);
        }),
      'categories/select': symbol.rosetta`categories/select: Choose maximum P(yes) strictly above threshold; unknown decisions do not compete`(
        { input: [s.union([s.list(s.dict({ category, decision })), s.vector(s.dict({ category, decision }))]), s.number], output: [s.union([category, s.booleanFalse])], cacheClass: 'pure' },
        function (rows, threshold) {
          const eligible = rows.filter(row => row.decision.answer !== 'unknown' && row.decision.probability !== null && row.decision.probability > threshold);
          eligible.sort((a, b) => (b.decision.probability ?? 0) - (a.decision.probability ?? 0) || a.category.id.localeCompare(b.category.id));
          return eligible[0]?.category ?? false;
        }),
      'features/status': symbol.rosetta`features/status: Conjoin known checks without converting uncertainty to rejection`(
        { input: [s.union([s.list(s.dict({ feature, decision })), s.vector(s.dict({ feature, decision }))])], output: [s.string], cacheClass: 'pure' },
        function (rows) {
          if (rows.some(({ feature, decision }) => decision.answer !== 'unknown' && (decision.answer === 'yes') !== feature.expected)) return 'fail';
          return rows.some(row => row.decision.answer === 'unknown') ? 'unknown' : 'pass';
        }),
      'agent/next-requirement': symbol.rosetta`agent/next-requirement: Discover one residual requirement or explicit agent__void; repeat and citation guards live here`(
        { input: [context, s.union([s.list(s.string), s.vector(s.string)]), s.list(requirement)], output: [s.union([requirement, s.booleanFalse])], cacheClass: 'view', provenance: 'source' },
        async function (source, known, collected) {
          const result = discoverySchema.parse(await this.configuration.executeModel({ operation: 'discover', context: source, known, collected }));
          if (result.kind === 'done') return false;
          const next = result.requirement;
          if (!source.text.includes(next.quote)) throw new Error('Requirement quote absent from source');
          if (collected.some(item => item.scope === next.scope && item.text === next.text)) throw new Error('Discovery repeated a requirement');
          return next;
        }),
      'agent/position': symbol.rosetta`agent/position: Extract requirements of a position outside the software catalog`(
        { input: [context], output: [s.list(requirement)], cacheClass: 'view', provenance: 'source' },
        async function (source) {
          const result = requirementSchema.array().parse(await this.configuration.executeModel({ operation: 'position', context: source }));
          if (result.some(item => !source.text.includes(item.quote))) throw new Error('Position quote absent from source');
          return result;
        }),
      'agent/product': symbol.rosetta`agent/product: Compile product description and evidence-backed capabilities`(
        { input: [context], output: [s.dict({ description: s.string, capabilities: s.list(requirement) })], cacheClass: 'view', provenance: 'source' },
        async function (source) {
          const result = productKnowledgeSchema.parse(await this.configuration.executeModel({ operation: 'product', context: source }));
          if (result.capabilities.some(item => !source.text.includes(item.quote))) throw new Error('Product quote absent from source');
          return result;
        }),
    };
  },
});

function extractionType(type: string): 'integer' | 'decimal' | 'money' | 'duration' | 'text' {
  switch (type) {
    case 'integer': case 'decimal': case 'money': case 'duration': case 'text': return type;
    default: throw new Error(`Unsupported extraction type: ${type}`);
  }
}
