import { z } from 'zod';
import { blockKey, blockRefSchema, documentSchema, type PositionDescriptions } from './contracts.js';

export const evalCaseSchema = z.object({
  id: z.string().min(1),
  split: z.enum(['development', 'regression']),
  note: z.string(),
  input: documentSchema,
  expected: z.object({
    positions: z.array(z.object({
      nameIncludes: z.string().min(1), anchor: blockRefSchema,
      required: z.array(blockRefSchema).min(1), forbidden: z.array(blockRefSchema),
    })),
    shared: z.array(blockRefSchema),
    unresolved: z.array(blockRefSchema),
    forbiddenAssignments: z.array(blockRefSchema),
    noProcurement: z.boolean().default(false),
  }),
});
export type EvalCase = z.infer<typeof evalCaseSchema>;
export type ExtractionScore = {
  passed: boolean;
  expectedPositions: number;
  actualPositions: number;
  matchedPositions: number;
  unmatchedExpectedPositions: number;
  extraActualPositions: number;
  requiredLinks: number;
  foundLinks: number;
  forbiddenLinks: number;
  assessedForbiddenLinks: number;
  leakedLinks: number;
  sharedRequired: number;
  sharedFound: number;
  unresolvedRequired: number;
  unresolvedFound: number;
  forbiddenAssignments: number;
  noProcurementCorrect: boolean;
};

/** Gold anchors and names match positions one-to-one; one merged result cannot satisfy two gold positions. */
export function scoreExtraction(testCase: EvalCase, result: PositionDescriptions): ExtractionScore {
  const gold = testCase.expected;
  const shared = new Set(result.sharedBlocks.map(blockKey));
  const unresolved = new Set(result.unresolvedBlocks.map(blockKey));
  const contexts = result.positions.map(position => new Set([...position.blocks.map(blockKey), ...shared]));
  const candidates = gold.positions.map(expected => result.positions.flatMap((position, index) =>
    position.name.toLocaleLowerCase().includes(expected.nameIncludes.toLocaleLowerCase()) && position.blocks.some(block => blockKey(block) === blockKey(expected.anchor)) ? [index] : []));
  const owners = new Map<number, number>();
  function match(goldIndex: number, visited: Set<number>): boolean {
    for (const index of candidates[goldIndex]) {
      if (visited.has(index)) continue;
      visited.add(index);
      const previous = owners.get(index);
      if (previous === undefined || match(previous, visited)) { owners.set(index, goldIndex); return true; }
    }
    return false;
  }
  gold.positions.forEach((_, index) => match(index, new Set()));
  const matches = new Map([...owners].map(([actual, expected]) => [expected, actual]));
  let foundLinks = 0;
  let leakedLinks = 0;
  let assessedForbiddenLinks = 0;
  gold.positions.forEach((expected, index) => {
    const actual = matches.get(index);
    if (actual === undefined) return;
    const context = contexts[actual];
    assessedForbiddenLinks += expected.forbidden.length;
    foundLinks += expected.required.filter(ref => context.has(blockKey(ref))).length;
    leakedLinks += expected.forbidden.filter(ref => context.has(blockKey(ref))).length;
  });
  const requiredLinks = gold.positions.reduce((sum, position) => sum + position.required.length, 0);
  const sharedFound = gold.shared.filter(ref => shared.has(blockKey(ref))).length;
  const unresolvedFound = gold.unresolved.filter(ref => unresolved.has(blockKey(ref))).length;
  const forbiddenAssignments = gold.forbiddenAssignments.filter(ref => contexts.some(context => context.has(blockKey(ref)))).length;
  const noProcurementCorrect = !gold.noProcurement || (result.positions.length === 0 && shared.size === 0 && unresolved.size === 0);
  return {
    passed: matches.size === gold.positions.length && result.positions.length === gold.positions.length && foundLinks === requiredLinks && leakedLinks === 0 && sharedFound === gold.shared.length && unresolvedFound === gold.unresolved.length && forbiddenAssignments === 0 && noProcurementCorrect,
    expectedPositions: gold.positions.length, actualPositions: result.positions.length, matchedPositions: matches.size,
    unmatchedExpectedPositions: gold.positions.length - matches.size, extraActualPositions: result.positions.length - matches.size,
    requiredLinks, foundLinks, forbiddenLinks: gold.positions.reduce((sum, p) => sum + p.forbidden.length, 0), assessedForbiddenLinks, leakedLinks,
    sharedRequired: gold.shared.length, sharedFound, unresolvedRequired: gold.unresolved.length, unresolvedFound,
    forbiddenAssignments, noProcurementCorrect,
  };
}
