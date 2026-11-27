import { z } from 'zod';

const nonblank = z.string().min(1).refine(value => value.trim().length > 0, 'Must not be blank');
export const blockRefSchema = z.object({ sourceId: nonblank, blockId: nonblank }).strict();
export type BlockRef = z.infer<typeof blockRefSchema>;
export const sourceBlockSchema = blockRefSchema.extend({ text: nonblank });
export type SourceBlock = z.infer<typeof sourceBlockSchema>;
export const documentSchema = z.object({
  id: nonblank,
  revision: nonblank,
  blocks: z.array(sourceBlockSchema).min(1),
  sourceCoverage: z.discriminatedUnion('status', [
    z.object({ status: z.literal('complete') }).strict(),
    z.object({ status: z.literal('partial'), reasons: z.array(nonblank).min(1) }).strict(),
  ]),
}).strict().superRefine((document, ctx) => {
  const seen = new Set<string>();
  document.blocks.forEach((block, index) => {
    const key = blockKey(block);
    if (seen.has(key)) ctx.addIssue({ code: 'custom', path: ['blocks', index], message: 'Duplicate source/block identity' });
    seen.add(key);
  });
});
export type ExtractionDocument = z.infer<typeof documentSchema>;

// Typed boundary for the Scheme-authored wire shape; local checks additionally reject blank IDs.
export const routingSchema = z.object({
  positions: z.array(z.object({ id: nonblank, name: nonblank, blocks: z.array(blockRefSchema).min(1) }).strict()),
  sharedBlocks: z.array(blockRefSchema),
  unresolvedBlocks: z.array(blockRefSchema),
}).strict();
export type Routing = z.infer<typeof routingSchema>;
export type PositionDescriptions = {
  documentId: string;
  revision: string;
  attribution: 'model-proposed';
  sourceCoverage: ExtractionDocument['sourceCoverage'];
  positions: { id: string; name: string; blocks: SourceBlock[]; description: string }[];
  sharedBlocks: SourceBlock[];
  unresolvedBlocks: SourceBlock[];
  unassignedBlocks: SourceBlock[];
};

export function blockKey(ref: BlockRef): string {
  return JSON.stringify([ref.sourceId, ref.blockId]);
}
