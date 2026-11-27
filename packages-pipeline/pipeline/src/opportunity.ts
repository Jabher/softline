import {assessOpportunity} from '@forge/step-opportunity-assessment';
import {Engine,jsonSchema} from '@forge/reactive-core';

/** One key per procurement/offer; updates do not invalidate unrelated offers. */
export function registerOpportunityAssessment(engine: Engine): void {
  engine.computed('opportunity.assessment', (ctx,key) => {
    if(typeof key!=='string')throw new Error('Opportunity key must be a string');
    const input=ctx.get('opportunity.inputs',key);
    if(input===undefined)throw new Error(`Missing opportunity input: ${key}`);
    return jsonSchema.parse(assessOpportunity(input,ctx.get('opportunity.resolutions',key)??[]));
  });
}
