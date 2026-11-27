import test from 'node:test';
import assert from 'node:assert/strict';
import { diagnose, episode, clusterEpisodes } from './diagnostics.mjs';
const request={operation:'extraction',type:'integer',question:'Сколько отдельных позиций?',context:{text:'Нужно ПО.',revision:'1',profile:'test',position:0}};
test('literal evidence failures are diagnosed without repairing or accepting the answer',()=>{
 assert.equal(diagnose(request,{value:1,quote:'нужно ПО.'},'Extraction quote absent from source').cluster,'quote-case-only');
 assert.equal(diagnose(request,{value:1,quote:'Другое ПО'},'Extraction quote absent from source').cluster,'quote-not-in-source');
 assert.equal(diagnose(request,{value:null,quote:null},'Position count unknown or outside budget').cluster,'count-returned-null');
 assert.equal(diagnose(request,{value:50,quote:'Нужно ПО.'},'Position count unknown or outside budget').cluster,'count-outside-budget');
 assert.equal(diagnose(request,{value:999,quote:'Нужно ПО.'},null).verdict,'semantic-unreviewed');
});
test('two Qwen models are one family; controls and repeated documents do not create independent evidence',()=>{
 const row={value:{value:null,quote:null},error:'Position count unknown or outside budget'};
 const a=episode(request,row,'qwen3.8-flash','cache'),b=episode(request,row,'qwen4-max','cache');
 assert.equal(a.intent.declaredBy,'host');
 const one=clusterEpisodes([a,b])[0];assert.equal(one.uniqueDocuments,1);assert.equal(one.families.length,1);assert.equal(one.signal,'within-family-observation');
 assert.equal(clusterEpisodes([a,b,episode(request,row,'gigachat','cache')])[0].signal,'cross-family-contract-mismatch');
});

test('successful validator output can still expose a blind spot without rewriting the verdict',()=>{
 const e=episode(request,{value:{value:1,quote:''},error:null},'gigachat','cache');
 assert.equal(e.cluster,'passed-contract');assert.equal(e.verdict,'semantic-unreviewed');assert.deepEqual(e.auditFlags,['empty-evidence-accepted-by-validator']);
});

test('elision and repeated residual discovery remain separate observable failures',()=>{
 assert.equal(diagnose(request,{value:1,quote:'Нужно...'},'Extraction quote absent from source').cluster,'quote-elision-suspected');
 assert.equal(diagnose(request,{},'Discovery repeated a requirement').cluster,'residual-repeated');
});

test('Sage remains a separate actor rather than inheriting the pipeline LLM family',()=>{
 const e=episode({...request,operation:'yesno'},{value:{answer:'unknown',probability:null},error:null},'levanto-sage-2','cache');
 assert.equal(e.family,'sage');assert.equal(e.verdict,'semantic-unreviewed');
});
