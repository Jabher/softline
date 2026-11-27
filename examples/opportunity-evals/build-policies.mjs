import {writeFile} from 'node:fs/promises';
const dir=new URL('./',import.meta.url);
const definitions=[
 ['medical-state','Программа доступна только медицинским организациям государственной формы собственности.',['medical','state'],v=>v.medical&&v.state],
 ['medical-or-education','Программа доступна медицинским или образовательным организациям.',['medical','education'],v=>v.medical||v.education],
 ['renewal-proof','Для продления необходимы действующая базовая лицензия и документ, подтверждающий её наличие.',['baseActive','proof'],v=>v.baseActive&&v.proof],
 ['exclude-home','Программа доступна медицинским организациям, кроме домашних пользователей.',['medical','home'],v=>v.medical&&!v.home],
 ['alternative-proof','Нужна действующая базовая лицензия и хотя бы одно подтверждение: лицензионный сертификат или письмо производителя.',['baseActive','certificate','vendorLetter'],v=>v.baseActive&&(v.certificate||v.vendorLetter)],
 ['either-owner','Тариф доступен медицинским организациям независимо от государственной или частной формы собственности.',['medical','state'],v=>v.medical],
 ['not-both','Программа доступна образовательным организациям; если одновременно есть домашнее использование и перепродажа, программа недоступна.',['education','home','resale'],v=>v.education&&!(v.home&&v.resale)],
 ['positive-proof','Для участия достаточно лицензионного сертификата или письма производителя; действующая базовая лицензия обязательна в обоих случаях.',['baseActive','certificate','vendorLetter'],v=>v.baseActive&&(v.certificate||v.vendorLetter)]
];
const glossary={medical:'конечный лицензиат — медицинская организация',state:'лицензиат — государственная организация',education:'лицензиат — образовательная организация',baseActive:'действующая базовая лицензия имеется',proof:'подтверждающий документ имеется',home:'лицензия предназначена для домашнего использования',certificate:'лицензионный сертификат имеется',vendorLetter:'письмо производителя имеется',resale:'планируется перепродажа'};
const inputs=[],gold=[];
for(const [id,text,keys,fn] of definitions){inputs.push({id,split:'dev',text,glossary});const assignments=Array.from({length:2**keys.length},(_,mask)=>{const facts=Object.fromEntries(keys.map((key,index)=>[key,Boolean(mask&(1<<index))]));return{facts,expected:fn(facts)?'pass':'fail'};});gold.push({id,assignments});}
await writeFile(new URL('policy-inputs.jsonl',dir),inputs.map(JSON.stringify).join('\n')+'\n');await writeFile(new URL('policy-gold.jsonl',dir),gold.map(JSON.stringify).join('\n')+'\n');
