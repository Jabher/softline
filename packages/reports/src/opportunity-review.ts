import ExcelJS from 'exceljs';
import {Readable} from 'node:stream';
import {createHash} from 'node:crypto';
import {managerResolutionSchema, type ManagerResolution, type OpportunityAssessment} from '@forge/domain';

/** Manager exchange is a projection of assessments; spreadsheet cells never overwrite source facts. */
export function appendOpportunityReview(workbook: ExcelJS.Workbook, assessments: readonly OpportunityAssessment[]): void {
  const pendingText: Record<string,string> = {'policy-review':'Проверить извлечённые условия программы','unread-document':'Прочитать вложение и проверить дополнительные требования','quantity':'Уточнить количество лицензий','price':'Запросить цену конкретного SKU','stale-price':'Подтвердить актуальность цены','resolution-conflict':'Разобрать противоречащие решения менеджера'};
  const summary=workbook.addWorksheet('Готовность КП');
  summary.addTable({name:'OpportunityReadiness',ref:'A1',headerRow:true,style:{theme:'TableStyleMedium2',showRowStripes:true},columns:['Закупка','Предложение','Готовность','Сумма, ₽','Открытые вопросы','Прочие блокировки','Версия','Отрицательные ответы / конфликты','Конфликты решений','Устаревшие решения','Принятые риски'].map(name=>({name,filterButton:true})),rows:assessments.map(a=>[a.opportunityId,a.offerId,a.status,a.totalKopecks===null?null:a.totalKopecks/100,a.questions.length,a.pending.map(p=>pendingText[p]??p).join('; '),a.revision,a.checks.filter(c=>c.status==='fail'||c.reason==='conflicting-evidence').map(c=>c.label).join('; '),a.resolutionConflicts.join('; '),a.staleResolutions.join('; '),a.acceptedRisks.join('; ')])});
  summary.getColumn(4).numFmt='#,##0.00';
  const sheet=workbook.addWorksheet('Уточнения');
  sheet.addTable({name:'OpportunityQuestions',ref:'A1',headerRow:true,style:{theme:'TableStyleMedium2',showRowStripes:true},columns:['Закупка','Предложение','Условие ID','Версия','Условие','Причина','Влияние','Что сделать','Основания','Решение','Документ ID','Цитата','Комментарий','Версия данных'].map(name=>({name,filterButton:true})),rows:assessments.flatMap(a=>a.questions.map(q=>[a.opportunityId,a.offerId,q.conditionId,a.revision,q.label,q.reason,q.impact,q.nextAction,q.evidence.map(e=>`${e.documentId}: ${e.quote}`).join('\n'),'','','','',a.inputDigest]))});
  for(const ws of [summary,sheet]){ws.views=[{state:'frozen',ySplit:1}];ws.columns.forEach((c,i)=>{c.width=i<4?23:42;});ws.eachRow(row=>{row.alignment={vertical:'top',wrapText:true};});}
  for(let row=2;row<=sheet.rowCount;row++)sheet.getCell(row,10).dataValidation={type:'list',allowBlank:true,formulae:['"Подтвердить,Отклонить,Принять риск"'],showErrorMessage:true,error:'Выберите решение из списка'};
}

export async function generateOpportunityReview(assessments: readonly OpportunityAssessment[]): Promise<Uint8Array> {
  const workbook=new ExcelJS.Workbook();appendOpportunityReview(workbook,assessments);
  return new Uint8Array(await workbook.xlsx.writeBuffer());
}

export async function importOpportunityReview(bytes: Uint8Array, current: readonly OpportunityAssessment[], actor: string, at: string): Promise<{resolutions:ManagerResolution[]; conflicts:{row:number;reason:string}[]}> {
  const workbook=new ExcelJS.Workbook();await workbook.xlsx.read(Readable.from([bytes]));
  const sheet=workbook.getWorksheet('Уточнения');if(!sheet)throw new Error('Missing review worksheet');
  const resolutions:ManagerResolution[]=[],conflicts:{row:number;reason:string}[]=[];
  const text=(row:number,col:number)=>{const value=sheet.getCell(row,col).value;if(value===null||value===undefined)return '';if(typeof value!=='string')throw new Error(`Expected plain text at row ${row}, column ${col}`);return value;};
  const headers=['Закупка','Предложение','Условие ID','Версия'];for(let i=0;i<headers.length;i++)if(text(1,i+1)!==headers[i])throw new Error('Review identity headers changed');
  for(let row=2;row<=sheet.rowCount;row++){
    const actionText=text(row,10);if(!actionText){if([11,12,13].some(col=>text(row,col)))conflicts.push({row,reason:'missing-action'});continue;}
    const opportunityId=text(row,1),offerId=text(row,2),conditionId=text(row,3),revision=text(row,4);
    const assessment=current.find(a=>a.opportunityId===opportunityId&&a.offerId===offerId);
    if(!assessment||!assessment.checks.some(c=>c.conditionId===conditionId)){conflicts.push({row,reason:'unknown-condition'});continue;}
    if(assessment.revision!==revision){conflicts.push({row,reason:'stale-revision'});continue;}
    if(assessment.inputDigest!==text(row,14)){conflicts.push({row,reason:'stale-input'});continue;}
    const action=actionText==='Подтвердить'?'confirm':actionText==='Отклонить'?'reject':actionText==='Принять риск'?'accept-risk':null;
    if(!action){conflicts.push({row,reason:'invalid-action'});continue;}
    const documentId=text(row,11),quote=text(row,12),comment=text(row,13);
    const fields={opportunityId,offerId,conditionId,revision,inputDigest:assessment.inputDigest,action,actor,evidence:documentId||quote?[{documentId,quote}]:[],comment};
    const id=createHash('sha256').update(JSON.stringify(fields)).digest('hex');
    const parsed=managerResolutionSchema.safeParse({...fields,id,at});
    if(!parsed.success){conflicts.push({row,reason:'missing-evidence-or-comment'});continue;}
    if(!resolutions.some(r=>r.id===id))resolutions.push(parsed.data);
  }
  return {resolutions,conflicts};
}
