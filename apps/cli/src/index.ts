import {resolve} from 'node:path';
import {randomUUID} from 'node:crypto';
import {z} from 'zod';
import {Pool} from 'pg';
import {Engine,MemoryStore} from '@forge/reactive-core';
import {PgStore} from '@forge/reactive-pg';
import {demoDataset,loadDataset} from '@forge/data';
import {registerPipeline,requestReport,reportArtifact} from '@forge/pipeline';
import {createMailTransportFromEnv} from '@forge/mail';
import {loadScanInput,performScan} from '@forge/pipeline/scan';

const root=resolve(import.meta.dirname,'../../..');
const command=process.argv[2]??'help';
if(command==='help'){
 console.log('forge demo | report <dataset.json> | scan <config.json> | migrate\nDemo uses mock data. scan supports explicit replay or live Cloud.ru + Samosbor configuration.');
}else{
 const pool=process.env.DATABASE_URL?new Pool({connectionString:process.env.DATABASE_URL}):null;
 try{
  const store=pool?new PgStore(pool):new MemoryStore();
  if(store instanceof PgStore)await store.migrate();
  if(command==='migrate'){
   if(!pool)throw new Error('DATABASE_URL is required for migrate');
   console.log('Runtime migrations applied');
  }else if(command==='demo'||command==='report'||command==='scan'){
   const now=new Date();
   const scan=command==='scan'?await loadScanInput(resolve(process.argv[3]??'')):null;
   const dataset=scan?{schema:[],procurements:[],products:[],coverage:[]}:command==='demo'?demoDataset(now):await loadDataset(resolve(process.argv[3]??''));
   const engine=new Engine(store);
   const mail=command!=='demo'&&process.env.MAIL_MODE&&process.env.MAIL_MODE!=='file'?createMailTransportFromEnv(resolve(root,process.env.MAIL_STATE_DIR??'outputs')):undefined;
   registerPipeline(engine,{artifactDir:resolve(root,process.env.ARTIFACT_DIR??'outputs/artifacts'),outboxDir:resolve(root,process.env.MAIL_OUTBOX_DIR??'outputs/mail'),mail,scan:performScan});
   const id=`${command}-${randomUUID()}`;
   await requestReport(engine,{id,createdAt:now.toISOString(),to:process.env.MAIL_TO||'manager@example.invalid',...dataset,...(scan?{scan}:{})});
   await engine.drain('cli',300);
   const artifact=await reportArtifact(engine,id);
   const scanOutcome=scan?await engine.outcome('source-scan',id):null;
   const scanDetails=scanOutcome?.status==='ready'?z.object({snapshotPath:z.string(),datasetPath:z.string(),errors:z.array(z.unknown())}).safeParse(scanOutcome.value):null;
   const mailOutcome=await engine.outcome('report-email',{requestId:id});
   console.log(JSON.stringify({requestId:id,artifact,scanSnapshot:scanDetails?.success?scanDetails.data.snapshotPath:null,datasetPath:scanDetails?.success?scanDetails.data.datasetPath:null,scanErrors:scanDetails?.success?scanDetails.data.errors:[],mode:scan?.config.mode??(command==='demo'?'mock':'dataset'),scanOutcome:scanOutcome?.status??null,outcome:mailOutcome},null,2));
   if(!artifact||mailOutcome.status!=='ready')process.exitCode=1;
  }else throw new Error(`Unknown command: ${command}`);
 }finally{await pool?.end();}
}
