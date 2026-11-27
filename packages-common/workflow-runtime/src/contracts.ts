import { z } from 'zod';

export const featureSchema = z.object({ id: z.string(), question: z.string(), expected: z.boolean() });
export const categorySchema = z.object({ id: z.string(), description: z.string(), features: z.array(featureSchema) });
export const contextSchema = z.object({ text: z.string(), revision: z.string(), profile: z.string(), position: z.number().int().nonnegative() });
export const decisionSchema = z.object({ answer: z.enum(['yes', 'no', 'unknown']), probability: z.number().min(0).max(1).nullable() });
export const extractionSchema = z.object({ value: z.union([z.string(), z.number().finite(), z.object({ amount: z.number().finite(), currency: z.string().nullable() }), z.null()]), quote: z.string().refine(value => value.trim().length > 0, "Evidence quote must not be blank").nullable() });
export const requirementSchema = z.object({ scope: z.enum(['product', 'supplier', 'commercial']), text: z.string().min(1), quote: z.string().min(1) });
export const discoverySchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('requirement'), requirement: requirementSchema }),
  z.object({ kind: z.literal('done'), signal: z.literal('agent__void') }),
]);
export const productKnowledgeSchema = z.object({ description: z.string().min(1), capabilities: z.array(requirementSchema) });
export const tupleModeSchema = z.enum([
  'lot',
  'named-position',
  'functional-position',
  'uncovered-position',
]);
export const tupleResultSchema = z.object({
  positionCount: extractionSchema,
  productName: extractionSchema,
  quantity: extractionSchema,
  unit: extractionSchema,
  total: extractionSchema,
  licenseTerm: extractionSchema,
  supportTerm: extractionSchema,
  requirements: z.array(requirementSchema),
  fieldErrors: z.array(z.string()).default([]),
});
export type TupleMode = z.infer<typeof tupleModeSchema>;
export type TupleResult = z.infer<typeof tupleResultSchema>;

export const inputSchema = z.object({ context: contextSchema, categories: z.array(categorySchema), software: z.array(z.object({ id: z.string().min(1), name: z.string().min(1) })).default([]), threshold: z.number().min(0).max(1), maxPositions: z.number().int().positive().max(1000), discoveryLimit: z.number().int().positive().max(100), extractUncovered: z.boolean() });
export const tagsResultSchema = z.object({ tags: z.array(z.object({ id: z.string(), probability: z.number().min(0).max(1), applies: z.boolean().nullable().optional() })).min(1).max(120) });
export const choiceResultSchema = z.object({ chosen: z.string().nullable(), probability: z.number().min(0).max(1).nullable(), abstained: z.boolean().nullable().optional(), probabilities: z.array(z.object({ option: z.string(), probability: z.number().min(0).max(1) })).min(1).max(256) });
export const requestSchema = z.discriminatedUnion('operation', [
  z.object({ operation: z.literal('tags'), context: contextSchema, question: z.string(), tags: z.array(z.object({ id: z.string().min(1), name: z.string() })).min(1).max(120) }),
  z.object({ operation: z.literal('choice'), context: contextSchema, question: z.string(), options: z.array(z.object({ option: z.string().min(1), description: z.string() })).min(2).max(256) }),
  z.object({ operation: z.literal('yesno'), context: contextSchema, question: z.string() }),
  z.object({ operation: z.literal('extraction'), context: contextSchema, type: z.enum(['integer', 'decimal', 'money', 'duration', 'text']), question: z.string() }),
  z.object({ operation: z.literal('tuple'), context: contextSchema, mode: tupleModeSchema, known: z.array(z.string()).default([]), maxRequirements: z.number().int().positive().max(100).default(8) }),
  z.object({ operation: z.literal('discover'), context: contextSchema, known: z.array(z.string()), collected: z.array(requirementSchema) }),
  z.object({ operation: z.literal('position'), context: contextSchema }),
  z.object({ operation: z.literal('product'), context: contextSchema }),
]);
export type ModelRequest = z.infer<typeof requestSchema>;
export type ExecuteModel = (request: ModelRequest) => Promise<unknown>;
export type WorkflowInput = z.infer<typeof inputSchema>;
export const executorSchema = z.custom<ExecuteModel>((value) => typeof value === 'function');
