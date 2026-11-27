import { readFile, writeFile } from 'node:fs/promises';
import { completeStructuredModel } from '../../../../packages-pipeline/workflows/dist/index.js';
const root=new URL('../../../../',import.meta.url),dir=new URL('outputs/custdev-v1/',root);
const corpus=JSON.parse(await readFile(new URL('outputs/qwen-comparison/requests.json',root),'utf8'));
const baseline=JSON.parse(await readFile(new URL('outputs/qwen-comparison/qwen3.8-flash-nothink.json',root),'utf8'));
const inputs=(await readFile(new URL('packages-datasets/named-product-evals/inputs.jsonl',root),'utf8')).trim().split('\n').map(JSON.parse);
// Previously exposed fixtures are a regression corpus, never a fresh holdout.
const cases=corpus.filter(c=>c.request.operation==='extraction'&&c.request.type==='integer'&&c.request.question.startsWith('Сколько отдельных')&&inputs.some(i=>i.document.text===c.request.context.text));
const rows=[];
for(let i=0;i<cases.length;i+=3){
 await Promise.all(cases.slice(i,i+3).map(async c=>{
  const item=inputs.find(i=>i.document.text===c.request.context.text);
  const expected=['multiple-lines','mixed-functional','mixed-hardware'].includes(item.id)?2:1;
  const before=baseline.rows.find(r=>r.id===c.id);
  try{
   const result=await completeStructuredModel(c.request,{apiKey:process.env.QWEN_TOKEN,endpoint:process.env.QWEN_ENDPOINT,model:'qwen3.8-flash',enableThinking:false,fetchImpl:async (url,init)=>{
    const body=JSON.parse(init.body),user=JSON.parse(body.messages[1].content);
    user.task='Вычисли число исходных позиций закупки, включая услуги и оборудование. Это операция счёта, а не извлечение явно написанного числа. Если явно указаны позиции или строки, сохрани их границы. Несколько продуктов внутри одной явно неделимой позиции считай одной позицией. Если список не размечен, считай отдельно перечисленные объекты приобретения. Один запрошенный объект, даже без точного названия или SKU, означает 1. Не считай установленную базу, свойства, сроки, запреты и единицы количества отдельными позициями. Нельзя вернуть null лишь потому, что количество позиций не написано цифрой или предмет описан общими словами. Null допустим только если текст не позволяет определить границы и число объектов. Верни целое value и точную непрерывную цитату quote из документа, показывающую перечисление или единственный предмет. Для действительно неопределённого результата оба поля null.';
    body.messages[1].content=JSON.stringify(user);
    return fetch(url,{...init,body:JSON.stringify(body)});
   }});
   const v=result.value;const grounded=v.quote!==null&&c.request.context.text.includes(v.quote);
   rows.push({id:item.id,expected,baseline:before?.value,variant:v,baselineCorrect:before?.value?.value===expected,variantCorrect:v.value===expected,grounded,usage:result.response.usage});
  }catch(error){rows.push({id:item.id,expected,baseline:before?.value,baselineCorrect:before?.value?.value===expected,variantCorrect:false,grounded:false,error:error.message});}
 }));
 await writeFile(new URL('count-ablation.json',dir),JSON.stringify({hypothesis:'Generic extraction absence rule conflicts with computed position count',change:'Only extraction task wording; schema, model and source unchanged',corpus:'previously-exposed regression fixtures, no fresh holdout',expected:cases.length,completed:rows.length,baselineCorrect:rows.filter(r=>r.baselineCorrect).length,variantCorrect:rows.filter(r=>r.variantCorrect).length,groundedCorrect:rows.filter(r=>r.variantCorrect&&r.grounded).length,rows},null,2));
 console.log(JSON.stringify({completed:rows.length,total:cases.length,baseline:rows.filter(r=>r.baselineCorrect).length,variant:rows.filter(r=>r.variantCorrect&&r.grounded).length}));
}
