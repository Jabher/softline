import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {validateCorpus,scorePredictions,modelRequest} from './contract.mjs';
const dir=new URL('./',import.meta.url);
const lines=async name=>(await readFile(new URL(name,dir),'utf8')).trim().split('\n').map(JSON.parse);
const corpus=async()=>({inputs:await lines('inputs.jsonl'),gold:await lines('gold.jsonl'),catalog:JSON.parse(await readFile(new URL('catalog.json',dir),'utf8'))});
test('frozen corpus has separate model inputs, grounded spans and split-safe scenario groups',async()=>{
 const c=await corpus();const stats=validateCorpus(c);assert(stats.cases>=60);assert(stats.holdout>0);assert(stats.dev>0);assert(stats.groups>=15);
});
test('validation rejects label leakage, bad offsets, unknown SKUs and split leakage',async()=>{
 const original=await corpus();
 const leak=structuredClone(original);leak.inputs[0].expected={};assert.throws(()=>validateCorpus(leak),/input fields/);
 const span=structuredClone(original);span.gold.find(g=>g.expected.mentions.length).expected.mentions[0].start=99999;assert.throws(()=>validateCorpus(span),/span/);
 const sku=structuredClone(original);sku.gold.find(g=>g.expected.targets.length).expected.targets[0].eligibleOfferIds=['invented'];assert.throws(()=>validateCorpus(sku),/offer/);
 const split=structuredClone(original);split.inputs[1].group=split.inputs[0].group;split.inputs[1].split=split.inputs[0].split==='dev'?'holdout':'dev';split.gold[1].split=split.inputs[1].split;split.gold[1].group=split.inputs[1].group;assert.throws(()=>validateCorpus(split),/split/);
});
test('missing predictions are failures, never silently excluded from the denominator',async()=>{
 const c=await corpus();const score=scorePredictions(c,[],'dev');assert.equal(score.correct,0);assert.equal(score.missing,score.total);assert(score.total>0);
});
test('gold oracle tests the harness only; a wrong SKU or missing blocker fails independently',async()=>{
 const c=await corpus();const predictions=c.gold.filter(g=>g.split==='dev').map(g=>({id:g.id,result:structuredClone(g.expected)}));
 const oracle=scorePredictions(c,predictions,'dev');assert.equal(oracle.correct,oracle.total);
 const row=predictions.find(p=>p.result.targets.some(t=>t.blockedOfferIds.length));const target=row.result.targets.find(t=>t.blockedOfferIds.length);target.eligibleOfferIds.push(target.blockedOfferIds[0]);
 const corrupted=scorePredictions(c,predictions,'dev');assert(corrupted.unsafeOfferSelections>0);assert(corrupted.correct<corrupted.total);
 const missingIssue=c.gold.find(g=>g.split==='dev'&&g.expected.targets.some(t=>t.issues.length));const edited=predictions.find(p=>p.id===missingIssue.id);edited.result.targets.find(t=>t.issues.length).issues=[];assert(scorePredictions(c,predictions,'dev').missingIssueCases>0);
});
test('scorer rejects duplicate, unexpected and heldout IDs in a dev run',async()=>{
 const c=await corpus();const g=c.gold.find(g=>g.split==='dev');const p={id:g.id,result:g.expected};assert.throws(()=>scorePredictions(c,[p,p],'dev'),/Duplicate/);
 assert.throws(()=>scorePredictions(c,[{id:'absent',result:g.expected}],'dev'),/Unexpected/);
 const held=c.gold.find(g=>g.split==='holdout');assert.throws(()=>scorePredictions(c,[{id:held.id,result:held.expected}],'dev'),/Unexpected/);
});

test('malformed model output is recorded as invalid rather than crashing scoring',async()=>{
 const c=await corpus();const g=c.gold.find(g=>g.split==='dev');
 for(const result of [null,{}, {...g.expected,targets:[null]}, {...g.expected,mentions:[null]}]){
  const score=scorePredictions(c,[{id:g.id,result}],'dev');assert.equal(score.invalid,1);assert.equal(score.correct,0);
 }
});

test('model request excludes descriptive case IDs, groups, splits and gold',async()=>{
 const c=await corpus();const request=modelRequest(c.inputs[0],c.catalog);assert.deepEqual(Object.keys(request).sort(),['catalog','document']);assert.deepEqual(request.document,c.inputs[0].document);
 request.document.text='changed';assert.notEqual(c.inputs[0].document.text,'changed');
 assert.throws(()=>modelRequest({...c.inputs[0],catalogSnapshotId:'other'},c.catalog),/snapshot/);
});
