import { EnvCapability } from '@here.build/arrival';
import {
  decisionSchema,
  discoverySchema,
  executorSchema,
  extractionSchema,
  inputSchema,
  locateGroundedQuote,
  normalizeCurrencyCode,
  requirementSchema,
  tagsResultSchema,
  tupleModeSchema,
  tupleResultSchema,
  type ExecuteModel,
  type ModelRequest,
  type TupleMode,
} from '@forge/workflow-runtime';
import { searchCatalogHybrid } from '@forge/step-catalog-matching-hybrid';
import { searchCatalogTags, SageTagsBudgetError, validateTagIds } from '@forge/step-catalog-matching-tags';
import { searchCatalog } from '@forge/step-catalog-matching-choice';
import { selectCategory } from '@forge/step-category-classification';
import { evaluateFeatureStatus, planPositionNumbers, validatePositionNumbers } from '@forge/step-requirement-discovery';
import { validateProductKnowledge } from '@forge/step-catalog-product-extraction';

const ISOLATABLE_CONTRACT_PATTERNS = [
  /Extraction quote must not be blank/i,
  /Extraction quote absent from source/i,
  /Extraction value needs evidence/i,
  /Invalid numeric extraction/i,
  /Invalid text extraction/i,
  /Invalid money extraction/i,
  /Requirement quote absent from source/i,
  /Discovery repeated a requirement/i,
  /Position quote absent from source/i,
  /Structured model finished early/i,
  /Structured model returned empty content/i,
  /ZodError/i,
  /"code"\s*:\s*"(too_small|invalid_type|invalid_format|invalid_value|unrecognized_keys)"/i,
];

/** Transport/interruption errors stay fatal and retryable; only model/quote contract errors isolate per position. */
export function isIsolatableContractError(message: string): boolean {
  return ISOLATABLE_CONTRACT_PATTERNS.some((pattern) => pattern.test(message));
}

function emptyExtraction() {
  return { value: null, quote: null };
}

function validateAndGroundExtraction(
  sourceText: string,
  parsedType: 'integer' | 'decimal' | 'money' | 'duration' | 'text',
  rawResult: unknown,
) {
  const result = extractionSchema.parse(rawResult);
  let groundedQuote = result.quote;
  if (result.quote !== null) {
    if (result.quote.trim().length === 0) throw new Error('Extraction quote must not be blank');
    const grounded = locateGroundedQuote(sourceText, result.quote);
    if (!grounded) throw new Error('Extraction quote absent from source');
    groundedQuote = grounded.quote;
  }
  if (result.value !== null && groundedQuote === null) throw new Error('Extraction value needs evidence');
  if (
    result.value !== null &&
    (parsedType === 'integer' || parsedType === 'decimal') &&
    (typeof result.value !== 'number' || (parsedType === 'integer' && !Number.isSafeInteger(result.value)))
  ) {
    throw new Error('Invalid numeric extraction');
  }
  if (result.value !== null && (parsedType === 'text' || parsedType === 'duration') && typeof result.value !== 'string') {
    throw new Error('Invalid text extraction');
  }
  if (result.value !== null && parsedType === 'money') {
    if (typeof result.value !== 'object' || result.value === null || !('amount' in result.value)) {
      throw new Error('Invalid money extraction');
    }
    const moneyVal = result.value as { amount: number; currency: string | null };
    return {
      value: { amount: moneyVal.amount, currency: normalizeCurrencyCode(moneyVal.currency) },
      quote: groundedQuote,
    };
  }
  return { value: result.value, quote: groundedQuote };
}

type CategoryRow = { id: string; description: string; features: { id: string; question: string; expected: boolean }[] };

async function evaluateCategoriesBatched(
  source: ModelRequest['context'],
  categories: readonly CategoryRow[],
  threshold: number,
  executeModel: ExecuteModel,
): Promise<CategoryRow | false> {
  if (categories.length === 0) return false;
  if (categories.length === 1) {
    const category = categories[0]!;
    const decision = decisionSchema.parse(
      await executeModel({
        operation: 'yesno',
        context: source,
        question: `Относится ли эта позиция к категории: ${category.description}?`,
      }),
    );
    return selectCategory([{ category, decision }], threshold);
  }

  const allRows: { category: CategoryRow; decision: ReturnType<typeof decisionSchema.parse> }[] = [];
  const batches = Array.from({ length: Math.ceil(categories.length / 120) }, (_, i) =>
    categories.slice(i * 120, (i + 1) * 120),
  );
  for (let index = 0; index < batches.length; index++) {
    const batch = batches[index]!;
    const tags = batch.map((c) => ({ id: c.id, name: c.description }));
    let raw;
    try {
      raw = await executeModel({
        operation: 'tags',
        context: source,
        question: 'Оцени истинность отнесения этой позиции к каждой из перечисленных категорий программного обеспечения.',
        tags,
      });
    } catch (error) {
      if (error instanceof SageTagsBudgetError && batch.length > 1) {
        const middle = Math.ceil(batch.length / 2);
        batches.splice(index, 1, batch.slice(0, middle), batch.slice(middle));
        index--;
        continue;
      }
      throw error;
    }
    const parsed = tagsResultSchema.parse(raw);
    validateTagIds(tags, parsed.tags);
    const byId = new Map(parsed.tags.map((t) => [t.id, t]));
    for (const category of batch) {
      const tag = byId.get(category.id)!;
      allRows.push({
        category,
        decision: {
          answer: tag.applies === true ? 'yes' : tag.applies === false ? 'no' : 'unknown',
          probability: tag.probability,
        },
      });
    }
  }
  return selectCategory(allRows, threshold);
}

/** Configuration supplies the transport; source/profile versions are explicit call arguments. */
export const procurementCapability = EnvCapability.define('forge/procurement', {
  configuration: { executeModel: executorSchema, workflowInput: inputSchema },
  symbols: (symbol, s) => {
    const context = s.dict({ text: s.string, revision: s.string, profile: s.string, position: s.integer });
    const feature = s.dict({ id: s.string, question: s.string, expected: s.boolean });
    const category = s.dict({ id: s.string, description: s.string, features: s.union([s.list(feature), s.vector(feature)]) });
    const decision = s.dict({ answer: s.string, probability: s.union([s.number, s.nil]) });
    const extraction = s.dict({
      value: s.union([s.string, s.number, s.dict({ amount: s.number, currency: s.union([s.string, s.nil]) }), s.nil]),
      quote: s.union([s.string, s.nil]),
    });
    const requirement = s.dict({
      scope: s.union([s.literal('product'), s.literal('supplier'), s.literal('commercial')]),
      text: s.string,
      quote: s.string,
    });
    const tupleOutput = s.dict({
      'position-count': extraction,
      'product-name': extraction,
      metrics: s.dict({
        quantity: extraction,
        unit: extraction,
        total: extraction,
        'license-term': extraction,
        'support-term': extraction,
      }),
      requirements: s.list(requirement),
      'field-errors': s.list(s.string),
    });
    const input = s.dict({
      context,
      categories: s.list(category),
      software: s.list(s.dict({ id: s.string, name: s.string })),
      threshold: s.number,
      maxPositions: s.integer,
      discoveryLimit: s.integer,
      extractUncovered: s.boolean,
    });
    return {
      'workflow/input': symbol.rosetta`workflow/input: Read the host input snapshot; never memoized across configurations`(
        { input: [], output: [input] },
        function () {
          return this.configuration.workflowInput;
        },
      ),
      'position/context': symbol.rosetta`position/context: Focus a document on a one-based procurement position`(
        { input: [context, s.integer], output: [context], cacheClass: 'pure' },
        function (source, position) {
          return { ...source, position };
        },
      ),
      'catalog/match-names': symbol.rosetta`catalog/match-names: Gate catalog batches, choose and verify identities; preserve ambiguity and exhaustion`(
        {
          input: [
            context,
            s.string,
            s.union([s.list(s.dict({ id: s.string, name: s.string })), s.vector(s.dict({ id: s.string, name: s.string }))]),
            s.number,
          ],
          output: [
            s.dict({
              matches: s.list(s.dict({ id: s.string, name: s.string, decision })),
              unresolved: s.list(s.dict({ id: s.string, name: s.string, decision })),
              searchStatus: s.string,
              calls: s.integer,
            }),
          ],
          cacheClass: 'view',
          provenance: 'source',
        },
        async function (source, name, software, threshold) {
          return searchCatalog(source, name, software, threshold, this.configuration.executeModel);
        },
      ),
      'catalog/match-hybrid': symbol.rosetta`catalog/match-hybrid: Prefilter catalog to top candidates, evaluate tags in one batch and verify positives`(
        {
          input: [
            context,
            s.string,
            s.union([s.list(s.dict({ id: s.string, name: s.string })), s.vector(s.dict({ id: s.string, name: s.string }))]),
            s.number,
          ],
          output: [
            s.dict({
              matches: s.list(s.dict({ id: s.string, name: s.string, decision })),
              unresolved: s.list(s.dict({ id: s.string, name: s.string, decision })),
              searchStatus: s.string,
              calls: s.integer,
            }),
          ],
          cacheClass: 'view',
          provenance: 'source',
        },
        async function (source, name, software, threshold) {
          return searchCatalogHybrid(source, name, software, threshold, this.configuration.executeModel);
        },
      ),
      'catalog/match-tags': symbol.rosetta`catalog/match-tags: Gate catalog, evaluate up to 120 independent tags per batch and verify positives`(
        {
          input: [
            context,
            s.string,
            s.union([s.list(s.dict({ id: s.string, name: s.string })), s.vector(s.dict({ id: s.string, name: s.string }))]),
            s.number,
          ],
          output: [
            s.dict({
              matches: s.list(s.dict({ id: s.string, name: s.string, decision })),
              unresolved: s.list(s.dict({ id: s.string, name: s.string, decision })),
              searchStatus: s.string,
              calls: s.integer,
            }),
          ],
          cacheClass: 'view',
          provenance: 'source',
        },
        async function (source, name, software, threshold) {
          return searchCatalogTags(source, name, software, threshold, this.configuration.executeModel);
        },
      ),
      'sage/yesno': symbol.rosetta`sage/yesno: Evaluate a Russian question in the explicit document and position scope`(
        { input: [context, s.string], output: [decision], cacheClass: 'view', provenance: 'source' },
        async function (source, question) {
          return decisionSchema.parse(await this.configuration.executeModel({ operation: 'yesno', context: source, question }));
        },
      ),
      'categories/evaluate': symbol.rosetta`categories/evaluate: Batch-evaluate categories with Sage tags when >=2 and select the highest above threshold`(
        {
          input: [context, s.union([s.list(category), s.vector(category)]), s.number],
          output: [s.union([category, s.booleanFalse])],
          cacheClass: 'view',
          provenance: 'source',
        },
        async function (source, categories, threshold) {
          return evaluateCategoriesBatched(source, [...categories], threshold, this.configuration.executeModel);
        },
      ),
      'model/extraction': symbol.rosetta`model/extraction: Extract one typed mention; absence remains null`(
        { input: [context, s.foldName, s.string], output: [extraction], cacheClass: 'view', provenance: 'source' },
        async function (source, type, question) {
          const parsedType = extractionType(type);
          const raw = await this.configuration.executeModel({ operation: 'extraction', context: source, type: parsedType, question });
          return validateAndGroundExtraction(source.text, parsedType, raw);
        },
      ),
      'model/tuple': symbol.rosetta`model/tuple: Extract a multi-field tuple for a lot or position with per-field quote grounding and depth-1 critical fallback`(
        {
          input: [context, s.foldName, s.union([s.list(s.string), s.vector(s.string)]), s.integer],
          output: [tupleOutput],
          cacheClass: 'view',
          provenance: 'source',
        },
        async function (source, modeRaw, knownRaw, maxRequirements) {
          const mode: TupleMode = tupleModeSchema.parse(modeRaw);
          const known = [...knownRaw];
          const tuple = tupleResultSchema.parse(
            await this.configuration.executeModel({
              operation: 'tuple',
              context: source,
              mode,
              known,
              maxRequirements,
            }),
          );
          const fieldErrors = [...tuple.fieldErrors];

          const groundSlot = async (
            slot: { value: unknown; quote: string | null },
            slotName: string,
            slotType: 'integer' | 'decimal' | 'money' | 'duration' | 'text',
            criticalQuestion?: string,
            strictLotCount = false,
          ) => {
            if (slot.value === null && slot.quote === null) {
              return emptyExtraction();
            }
            if (slot.quote === null || slot.quote.trim().length === 0) {
              const reason = slot.quote === null ? 'Extraction value needs evidence' : 'Extraction quote must not be blank';
              fieldErrors.push(`${slotName}: ${reason}`);
              if (criticalQuestion) {
                try {
                  const raw = await this.configuration.executeModel({
                    operation: 'extraction',
                    context: source,
                    type: slotType,
                    question: criticalQuestion,
                  });
                  return validateAndGroundExtraction(source.text, slotType, raw);
                } catch (err) {
                  if (strictLotCount) throw err;
                  fieldErrors.push(`${slotName} fallback: ${err instanceof Error ? err.message : String(err)}`);
                  return emptyExtraction();
                }
              }
              return emptyExtraction();
            }

            const grounded = locateGroundedQuote(source.text, slot.quote);
            if (!grounded) {
              fieldErrors.push(`${slotName}: Extraction quote absent from source`);
              if (criticalQuestion) {
                try {
                  const raw = await this.configuration.executeModel({
                    operation: 'extraction',
                    context: source,
                    type: slotType,
                    question: criticalQuestion,
                  });
                  return validateAndGroundExtraction(source.text, slotType, raw);
                } catch (err) {
                  if (strictLotCount) throw err;
                  fieldErrors.push(`${slotName} fallback: ${err instanceof Error ? err.message : String(err)}`);
                  return emptyExtraction();
                }
              }
              return emptyExtraction();
            }

            try {
              return validateAndGroundExtraction(source.text, slotType, { value: slot.value, quote: grounded.quote });
            } catch (err) {
              fieldErrors.push(`${slotName}: ${err instanceof Error ? err.message : String(err)}`);
              return emptyExtraction();
            }
          };

          const positionCount = await groundSlot(
            tuple.positionCount,
            'positionCount',
            'integer',
            mode === 'lot'
              ? 'Сколько отдельных товарных позиций в закупке? Считай позиции, а не единицы товара. Карточка и приложения могут описывать одни и те же позиции: объединяй повторные упоминания, не считай их дважды. Не считай примеры и инструкции новыми товарами.'
              : undefined,
            mode === 'lot',
          );
          const productName = await groundSlot(
            tuple.productName,
            'productName',
            'text',
            mode === 'named-position'
              ? 'Извлеки обозначение конкретного ПО, которое требуется приобрести, продлить или взять на поддержку в этой позиции: название продукта, бренд/редакцию, версию или каталожный номер/артикул (обязательно проверяй также подробные данные и характеристики КТРУ этой позиции).'
              : undefined,
            false,
          );
          const quantity = await groundSlot(tuple.quantity, 'quantity', 'decimal');
          const unit = await groundSlot(tuple.unit, 'unit', 'text');
          const total = await groundSlot(tuple.total, 'total', 'money');
          const licenseTerm = await groundSlot(tuple.licenseTerm, 'licenseTerm', 'duration');
          const supportTerm = await groundSlot(tuple.supportTerm, 'supportTerm', 'duration');

          const requirements: { scope: 'product' | 'supplier' | 'commercial'; text: string; quote: string }[] = [];
          const seenReqs = new Set<string>();
          for (const item of tuple.requirements) {
            if (requirements.length >= maxRequirements) break;
            const grounded = locateGroundedQuote(source.text, item.quote);
            if (!grounded) {
              fieldErrors.push(`requirements: Quote absent from source`);
              continue;
            }
            const key = `${item.scope}\0${item.text}`;
            if (seenReqs.has(key)) continue;
            seenReqs.add(key);
            requirements.push({ scope: item.scope, text: item.text, quote: grounded.quote });
          }

          return {
            'position-count': positionCount,
            'product-name': productName,
            metrics: {
              quantity,
              unit,
              total,
              'license-term': licenseTerm,
              'support-term': supportTerm,
            },
            requirements,
            'field-errors': fieldErrors,
          };
        },
      ),
      'positions/numbers': symbol.rosetta`positions/numbers: Validate the extracted count and produce bounded one-based position numbers`(
        { input: [extraction, s.integer], output: [s.list(s.integer)], cacheClass: 'pure' },
        function (result, limit) {
          return validatePositionNumbers(result, limit);
        },
      ),
      'positions/plan': symbol.rosetta`positions/plan: Plan bounded one-based position numbers, marking over-budget counts as truncated`(
        {
          input: [extraction, s.integer],
          output: [s.dict({ numbers: s.list(s.integer), totalCount: s.integer, truncated: s.boolean })],
          cacheClass: 'pure',
        },
        function (result, limit) {
          return planPositionNumbers(result, limit);
        },
      ),
      'error/isolatable?': symbol.rosetta`error/isolatable?: Return true only for model/quote contract errors safe to isolate per position`(
        { input: [s.string], output: [s.boolean], cacheClass: 'pure' },
        function (message) {
          return isIsolatableContractError(message);
        },
      ),
      'categories/select': symbol.rosetta`categories/select: Choose maximum P(yes) strictly above threshold; unknown decisions do not compete`(
        {
          input: [s.union([s.list(s.dict({ category, decision })), s.vector(s.dict({ category, decision }))]), s.number],
          output: [s.union([category, s.booleanFalse])],
          cacheClass: 'pure',
        },
        function (rows, threshold) {
          return selectCategory(rows, threshold);
        },
      ),
      'features/status': symbol.rosetta`features/status: Conjoin known checks without converting uncertainty to rejection`(
        {
          input: [s.union([s.list(s.dict({ feature, decision })), s.vector(s.dict({ feature, decision }))])],
          output: [s.string],
          cacheClass: 'pure',
        },
        function (rows) {
          return evaluateFeatureStatus(rows);
        },
      ),
      'agent/next-requirement': symbol.rosetta`agent/next-requirement: Discover one residual requirement or explicit agent__void; repeat and citation guards live here`(
        {
          input: [context, s.union([s.list(s.string), s.vector(s.string)]), s.list(requirement)],
          output: [s.union([requirement, s.booleanFalse])],
          cacheClass: 'view',
          provenance: 'source',
        },
        async function (source, known, collected) {
          const result = discoverySchema.parse(
            await this.configuration.executeModel({ operation: 'discover', context: source, known, collected }),
          );
          if (result.kind === 'done') return false;
          const next = result.requirement;
          const grounded = locateGroundedQuote(source.text, next.quote);
          if (!grounded) throw new Error('Requirement quote absent from source');
          const groundedNext = { ...next, quote: grounded.quote };
          if (collected.some((item) => item.scope === groundedNext.scope && item.text === groundedNext.text)) {
            throw new Error('Discovery repeated a requirement');
          }
          return groundedNext;
        },
      ),
      'agent/position': symbol.rosetta`agent/position: Extract requirements of a position outside the software catalog`(
        { input: [context], output: [s.list(requirement)], cacheClass: 'view', provenance: 'source' },
        async function (source) {
          const result = requirementSchema.array().parse(await this.configuration.executeModel({ operation: 'position', context: source }));
          return result.map((item) => {
            const grounded = locateGroundedQuote(source.text, item.quote);
            if (!grounded) throw new Error('Position quote absent from source');
            return { ...item, quote: grounded.quote };
          });
        },
      ),
      'agent/product': symbol.rosetta`agent/product: Compile product description and evidence-backed capabilities`(
        { input: [context], output: [s.dict({ description: s.string, capabilities: s.list(requirement) })], cacheClass: 'view', provenance: 'source' },
        async function (source) {
          return validateProductKnowledge(source, await this.configuration.executeModel({ operation: 'product', context: source }));
        },
      ),
    };
  },
});

function extractionType(type: string): 'integer' | 'decimal' | 'money' | 'duration' | 'text' {
  switch (type) {
    case 'integer':
    case 'decimal':
    case 'money':
    case 'duration':
    case 'text':
      return type;
    default:
      throw new Error(`Unsupported extraction type: ${type}`);
  }
}
