import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Engine,MemoryStore,jsonSchema} from '@forge/reactive-core';
import {opportunityInputSchema} from '@forge/domain';
import {opportunityInputDigest} from '@forge/step-opportunity-assessment';
import {registerOpportunityAssessment} from './opportunity.js';
test('review events recompute the relevant offer and survive engine restart without model calls',async()=>{
 const store=new MemoryStore(),engine=new Engine(store);registerOpportunityAssessment(engine);
 const row=JSON.parse(readFileSync(new URL('../../../packages-datasets/opportunity-evals/inputs.jsonl',import.meta.url),'utf8').split('\n')[0]);const input=opportunityInputSchema.parse(row.input);input.facts=[];
 await engine.put('opportunity.inputs','medical',jsonSchema.parse(input));await engine.put('opportunity.inputs','ordinary',jsonSchema.parse({...input,offerId:'ordinary'}));
 await engine.observe('opportunity.assessment','medical');await engine.observe('opportunity.assessment','ordinary');const initial=await engine.outcome('opportunity.assessment','medical'),ordinary=await engine.outcome('opportunity.assessment','ordinary');
 const resolution={inputDigest:opportunityInputDigest(input),id:'r',opportunityId:input.opportunityId,offerId:input.offerId,conditionId:'medical',revision:'r1',actor:'manager',at:'2026-11-26T12:00:00Z',action:'confirm',evidence:[{documentId:'facts',quote:input.documents[1].text}],comment:''};
 await engine.put('opportunity.resolutions','medical',[resolution]);const updated=await engine.outcome('opportunity.assessment','medical');assert.notDeepEqual(updated,initial);assert.deepEqual(await engine.outcome('opportunity.assessment','ordinary'),ordinary);
 assert(updated.status==='ready'&&typeof updated.value==='object'&&updated.value!==null&&!Array.isArray(updated.value));assert.equal(updated.value.status,'ready');
 const revision=(await store.read()).revision;await engine.put('opportunity.resolutions','medical',[resolution]);assert.equal((await store.read()).revision,revision);
 const restarted=new Engine(store);registerOpportunityAssessment(restarted);assert.deepEqual(await restarted.outcome('opportunity.assessment','medical'),updated);
 input.revision='r2';await restarted.put('opportunity.inputs','medical',jsonSchema.parse(input));const changed=await restarted.outcome('opportunity.assessment','medical');assert(changed.status==='ready'&&typeof changed.value==='object'&&changed.value!==null&&!Array.isArray(changed.value));assert.equal(changed.value.status,'needs-review');
});
