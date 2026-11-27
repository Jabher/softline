import {readFile,writeFile} from 'node:fs/promises';
import {normalizeHtml} from '../../source-b2b-center/dist/index.js';
import {projectObservation} from '../../../packages-pipeline/pipeline/dist/normalized-projection.js';
const oldDataset=JSON.parse(await readFile('outputs/b2b-live/dataset.json','utf8'));
const state=JSON.parse(await readFile('outputs/b2b-live/state.json','utf8'));const procurements=[];const changes=[];
for(const e of Object.values(state.entries)){if(!e.observation)continue;const o=e.observation;try{const p=projectObservation(normalizeHtml({url:e.url,html:await readFile(o.rawArtifact.uri,'utf8'),observedAt:o.observedAt,provenance:'replay',artifactUri:o.rawArtifact.uri}));procurements.push(...p);changes.push({url:e.url,before:oldDataset.procurements.find(p=>p.url===e.url)?.items.length,after:p[0]?.items.length});}catch(error){changes.push({url:e.url,error:String(error)});}}
await writeFile('outputs/position-extraction/reparsed-real.json',JSON.stringify({procurements,changes},null,2));console.log(JSON.stringify(changes));
