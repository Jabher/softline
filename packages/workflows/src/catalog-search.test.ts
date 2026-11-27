import { z } from 'zod';
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { searchCatalog } from './catalog-search.js';
import { completeSageChoice } from './sage-choice.js';
import { withWorkflow } from './harness.js';
import { procurementCapability } from './capability.js';
import { inputSchema, type ModelRequest, type ExecuteModel } from './contracts.js';
const source = { text: 'Нужна лицензия Щит.', revision: 'choice-test', profile: 'choice-v1', position: 1 };
const yes = { answer: 'yes', probability: 0.9 }, no = { answer: 'no', probability: 0.1 };
const catalog = [{id:'a',name:'Щит'}, {id:'b',name:'Другой продукт'}];
function chosen(request: Extract<ModelRequest, {operation:'choice'}>, id: string | null) {
  return { chosen:id, probability: id === null ? null : 0.9, abstained: id === null, probabilities:request.options.map(o=>({option:o.option,probability:1/request.options.length})) };
}
test('negative catalog gate replaces all individual comparisons; empty catalog makes no requests', async()=>{
  let calls=0;
  assert.deepEqual(await searchCatalog(source,'Щит',catalog,0.5,async request=>{calls++;assert.equal(request.operation,'yesno');return no;}),{matches:[],unresolved:[],searchStatus:'complete',calls:1});
  await searchCatalog(source,'Щит',[],0.5,async()=>{throw new Error('Empty catalog call');});assert.equal(calls,1);
});
test('choice ranking is verified and remaining aliases survive reordering', async()=>{
  const products=[{id:'a',name:'Щит'},{id:'b',name:'Shield'}];
  const execute:ExecuteModel=async r=>r.operation==='choice'?chosen(r,'p0'):yes;
  const a=await searchCatalog(source,'Щит',products,0.5,execute),b=await searchCatalog(source,'Щит',[...products].reverse(),0.5,execute);
  assert.deepEqual(a,b);assert.equal(a.matches.length,2);assert.equal(a.calls,5);assert.equal(a.searchStatus,'complete');
});
test('batches use all 256 product options and find a candidate beyond option 256', async()=>{
  const products=Array.from({length:300},(_,i)=>({id:String(i).padStart(3,'0'),name:i===299?'TARGET':`Other ${i}`}));
  let largest=0;
  const result=await searchCatalog(source,'TARGET',products,0.5,async r=>{
    if(r.operation==='choice'){largest=Math.max(largest,r.options.length);const target=r.options.find(o=>o.description==='TARGET');assert.ok(target);return chosen(r,target.option);}
    if(r.operation!=='yesno')throw new Error('Unexpected operation');
    return r.question.startsWith('Обозначают')||r.question.includes('"TARGET"')?yes:no;
  });
  assert.equal(result.matches[0]?.id,'299');assert.equal(result.matches.length,1);assert.ok(largest<=256);assert.equal(result.calls,5);
});
test('native abstention and low-confidence gate retain unresolved candidates without authorizing a match', async()=>{
  for(const id of [null]){
    const r=await searchCatalog(source,'Щит',catalog,0.5,async q=>q.operation==='choice'?chosen(q,id):yes);
    assert.equal(r.matches.length,0);assert.equal(r.unresolved.length,2);assert.equal(r.searchStatus,'unknown');assert.equal(r.calls,2);
  }
  const r=await searchCatalog(source,'Щит',catalog,0.5,async()=>({answer:'yes',probability:0.5}));assert.equal(r.calls,1);assert.equal(r.searchStatus,'unknown');
});
test('malformed choice fails closed and bounded search exposes unvisited tail', async()=>{
  await assert.rejects(searchCatalog(source,'Щит',catalog,0.5,async q=>q.operation==='choice'?{chosen:'foreign',probability:1,probabilities:[{option:'foreign',probability:1}]}:yes),/option IDs/);
  const products=Array.from({length:10},(_,i)=>({id:String(i),name:'Щит'}));
  const r=await searchCatalog(source,'Щит',products,0.5,async q=>q.operation==='choice'?chosen(q,'p0'):yes);
  assert.equal(r.searchStatus,'budget-exhausted');assert.equal(r.matches.length,8);assert.equal(r.unresolved.length,2);
});
test('choice adapter preserves nullable chosen and sends native Sage options',async()=>{
  const request={operation:'choice',context:source,question:'Выбери продукт',options:[{option:'a',description:'Щит'},{option:'b',description:'Другой продукт'}]} satisfies Extract<ModelRequest,{operation:'choice'}>;
  const response=await completeSageChoice(request,{apiKey:'test',fetchImpl:async(url,init)=>{
    assert.equal(url,'https://api.levanto.ai/decide');const body=JSON.parse(String(init?.body));assert.equal(body.question.kind,'choice');assert.deepEqual(body.question.options,request.options);
    return Response.json({result:chosen(request,null)});
  }});assert.equal(response.value.chosen,null);
});
test('Arrival choice branch exports a normal async callable and exposes search outcome',async()=>{
  const program=await readFile(new URL('../programs/named-product-choice.scm',import.meta.url),'utf8');
  const input=inputSchema.parse({context:source,software:catalog,categories:[],threshold:0.5,maxPositions:30,discoveryLimit:8,extractUncovered:true});
  const execute:ExecuteModel=async r=>{
    if(r.operation==='extraction')return {value:'Щит',quote:'Щит'};
    if(r.operation==='choice')return chosen(r,'p0');
    if(r.operation==='yesno')return r.question.startsWith('Есть')&&!r.question.includes('"Щит"')?no:yes;
    throw new Error('Unexpected operation');
  };
  await withWorkflow(program,{capabilities:[procurementCapability],config:{workflowInput:input,executeModel:execute}},async fn=>{
    const result=z.object({ 'search-status': z.string(), 'search-calls': z.number(), matches: z.array(z.object({id:z.string()})) }).parse(await fn(input));assert.equal(result['search-status'],'complete');assert.equal(result.matches.length,1);assert.equal(result.matches[0].id,'a');assert.equal(result['search-calls'],4);
  });
});

test('a full batch sends exactly 256 options containing only products',async()=>{
 const products=Array.from({length:256},(_,i)=>({id:String(i),name:`Product ${i}`}));
 await searchCatalog(source,'Product',products,0.5,async r=>{
   if(r.operation==='choice'){assert.equal(r.options.length,256);return chosen(r,null);}return yes;
 });
});
