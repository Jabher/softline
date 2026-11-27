import {writeFile} from 'node:fs/promises';
import assert from 'node:assert/strict';
const dir=new URL('./',import.meta.url);
const definitions=[
 ['medical','licensee.activity','eq','healthcare','Медицинская деятельность','Предоставить сведения о деятельности лицензиата','Льготный тариф','Тариф предоставляется только медицинским организациям.','retail'],
 ['ownership','licensee.ownership','eq','state','Государственный статус','Предоставить подтверждение государственного статуса','Льготный тариф','Тариф предоставляется только государственным организациям.','private'],
 ['renewal','license.baseActive','eq',true,'Действующая базовая лицензия','Предоставить действующий лицензионный сертификат','Применимость продления','Продление доступно только при наличии действующей базовой лицензии.',false],
 ['support','license.supportMonths','gte',36,'Поддержка на три года','Подтвердить срок поддержки','Соответствие сроку поддержки','Поддержка должна действовать не менее 36 месяцев.',12],
 ['metric','license.metric','eq','concurrent','Конкурентная метрика','Подтвердить метрику лицензии','Количество требуемых лицензий','Нужны конкурентные лицензии, учитывающие одновременную работу.','named'],
 ['dependency','customer.baseInstalled','eq',true,'Установленная базовая система','Предоставить сведения об установленной базовой системе','Работоспособность модуля','Модуль может применяться только при установленной базовой системе.',false],
 ['quantity','license.capacity','gte',100,'Покрытие ста устройств','Подтвердить количество покрываемых устройств','Покрытие позиции','Лицензия должна покрывать не менее 100 устройств.',99],
 ['delivery','offer.deliveryDays','lte',5,'Поставка за пять дней','Подтвердить срок поставки','Срок исполнения','Поставка требуется не позднее чем через 5 дней.',6],
 ['platform','license.platform','eq','server','Серверная лицензия','Подтвердить право серверного использования','Совместимость лицензии','Права должны разрешать серверное использование.','desktop'],
 ['edition','license.edition','eq','certified','Сертифицированное исполнение','Предоставить сведения об исполнении лицензии','Соответствие редакции','Требуется исполнение certified, не обычное исполнение.','standard']
];
const inputs=[],gold=[],modelInputs=[];
for(const [family,key,operator,wanted,label,nextAction,impact,requirement,wrong] of definitions){
 for(let product=1;product<=6;product++){
 const group=`${family}-${product}`,split=['platform','edition'].includes(family)?'holdout':'dev';
 for(const variant of ['pass','missing','contradiction']){
 const id=`${group}-${variant}`,value=variant==='contradiction'?wrong:wanted;
 const display={healthcare:'медицинская деятельность',retail:'розничная торговля',state:'государственная организация',private:'частная организация',concurrent:'одновременные пользователи',named:'именные пользователи',server:'серверное использование',desktop:'только рабочая станция',certified:'certified',standard:'standard'};
 const shown=typeof value==='boolean'?(value?'подтверждено':'отсутствует'):typeof value==='number'?String(value):display[value]??value;
 const source=variant==='missing'?'Подтверждающий документ отсутствует.':`Сведения из документа заказчика: ${label} — ${shown}.`;
 const documents=[{id:'terms',text:`Условный продукт ${product}. ${requirement}`,read:true},{id:'facts',text:source,read:true},{id:'price',text:'Подтверждена цена 12500 копеек за пакет.',read:true}];
 const condition={id:family,fact:key,label,operator,expected:wanted,nextAction,impact};
 const input={opportunityId:group,offerId:`sku-${product}-${family}`,revision:'r1',asOf:'2026-11-26',policyStatus:'reviewed',minConfidence:.8,documents,
 facts:variant==='missing'?[]:[{key,status:'known',value,confidence:1,evidence:[{documentId:'facts',quote:source}]}],
 rule:{kind:'condition',condition},quantity:21,packSize:10,price:{kind:'confirmed',amountKopecksPerPack:12500,validThrough:'2026-12-31',evidence:[{documentId:'price',quote:'Подтверждена цена 12500 копеек за пакет.'}]}};
 inputs.push({id,group,split,provenance:'synthetic',input});
 gold.push({id,group,split,expected:{status:variant==='pass'?'ready':variant==='missing'?'needs-review':'blocked',eligibility:variant==='pass'?'pass':variant==='missing'?'unknown':'fail',totalKopecks:variant==='pass'?37500:null,questions:variant==='missing'?[{conditionId:family,reason:'missing-evidence',blocks:[input.offerId],nextAction,impact}]:[]}});
 // No normalized facts or expected verdict in the model-facing input.
 modelInputs.push({id,group,split,documents,condition,offerId:input.offerId});
 }
 }
}
assert.equal(new Set(inputs.map(r=>r.id)).size,180);
for(const group of new Set(inputs.map(r=>r.group)))assert.equal(new Set(inputs.filter(r=>r.group===group).map(r=>r.split)).size,1);
for(const [file,rows] of [['inputs.jsonl',inputs],['gold.jsonl',gold],['model-inputs.jsonl',modelInputs]])await writeFile(new URL(file,dir),rows.map(r=>JSON.stringify(r)).join('\n')+'\n');
await writeFile(new URL('manifest.json',dir),JSON.stringify({cases:180,baseScenarios:60,ruleFamilies:10,dev:144,holdout:36,provenance:'synthetic',note:'Six product contexts per rule family are related parametrizations, not independent real purchases.'},null,2)+'\n');
console.log('180 cases / 60 base scenarios / 10 rule families; dev 144, holdout 36');
