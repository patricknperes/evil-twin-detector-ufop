import type { LabJob, LabOperation, LabSnapshot } from '../../../../electron/preload';
import type { Route } from '../../app/routes';

export const stages = [
  {id:'science',label:'Coleta científica'}, {id:'datasets',label:'Datasets'},
  {id:'training',label:'Treinamento'}, {id:'evaluation',label:'Avaliação'}, {id:'model',label:'Modelos'},
] as const satisfies ReadonlyArray<{id:Route;label:string}>;
export type Stage = typeof stages[number]['id'];
export const isLabStage = (route:Route):route is Stage => stages.some(s=>s.id===route);
export type Purpose = 'NORMAL_CAMPAIGN'|'CONTROLLED_LAB';
export type Selection = {dataset:string;release:string};
export const evaluationOps = ['evaluate-normal','evaluate-labeled','parity'] as const;
export const modelOps = ['prepare-release','pin'] as const;
export const operationLabel:Record<LabOperation,string> = {
  assemble:'Preparação do dataset',train:'Treinamento','evaluate-normal':'Teste normal independente',
  'evaluate-labeled':'Teste rotulado independente',parity:'Paridade numérica','prepare-release':'Preparar release revisada',pin:'Fixar release local',
};
export const jobStatus:Record<LabJob['status'],string> = {QUEUED:'Na fila',RUNNING:'Em execução',SUCCEEDED:'Concluída',FAILED:'Falhou / bloqueada',INTERRUPTED:'Interrompida'};
export const succeeded = (job:LabJob|undefined) => job?.status==='SUCCEEDED';
export const pending = (job:LabJob) => job.status==='RUNNING'||job.status==='QUEUED';
export const failed = (job:LabJob) => job.status==='FAILED'||job.status==='INTERRUPTED';
export const sessionsOf = (job:LabJob|undefined):string[] => {
  const ids=(job as (LabJob & {parameters?:{session_ids?:unknown}})|undefined)?.parameters?.session_ids;
  return Array.isArray(ids)?ids.filter((id):id is string=>typeof id==='string'&&/^[0-9a-f]{64}$/.test(id)):[];
};
export function lineage(jobs:readonly LabJob[], selection:Selection){
  const dataset=jobs.find(j=>j.operation==='assemble'&&j.id===selection.dataset);
  const trainings=dataset?jobs.filter(j=>j.operation==='train'&&j.dataset_id===dataset.id):[];
  const training=trainings.find(j=>j.id===selection.release);
  const related=training?jobs.filter(j=>j.release_id===training.id&&j.dataset_id===dataset?.id&&j.operation!=='train'&&j.operation!=='assemble'):[];
  const evaluation=related.filter(j=>(evaluationOps as readonly LabOperation[]).includes(j.operation));
  const models=related.filter(j=>(modelOps as readonly LabOperation[]).includes(j.operation));
  return {dataset,trainings,training,evaluation,models};
}
export function trainingPrerequisite(job:LabJob|undefined){
  if(!succeeded(job))return 'Selecione um dataset preparado.';
  if(job?.result?.dataset_purpose!=='NORMAL_CAMPAIGN')return 'Somente datasets de campanha normal podem ser usados no treinamento.';
  const split=job.result.split as {status?:string}|undefined;
  if(split?.status==='BLOCKED')return 'Particionamento bloqueado. Obtenha novas sessões independentes.';
  return '';
}
export const completedOnce = (jobs:readonly LabJob[], op:LabOperation) => jobs.filter(j=>j.operation===op&&succeeded(j)).length===1;
export function operationBlock(op:LabOperation, jobs:readonly LabJob[], selection:Selection){
  const chain=lineage(jobs,selection);
  if(op==='assemble')return '';
  const requirement=trainingPrerequisite(chain.dataset);
  if(requirement)return requirement;
  if(op==='train'){
    // Receipts may exist even when a test job failed; backend remains authoritative.
    if(jobs.some(j=>j.dataset_id===selection.dataset&&['evaluate-normal','evaluate-labeled'].includes(j.operation)&&succeeded(j)))return 'Teste independente já registrado. Novo treinamento deste dataset bloqueado.';
    return '';
  }
  if(!succeeded(chain.training))return 'Selecione um treinamento concluído deste dataset.';
  if(op==='evaluate-normal'||op==='evaluate-labeled'){
    if(jobs.some(j=>j.dataset_id===selection.dataset&&j.release_id!==selection.release&&['evaluate-normal','evaluate-labeled'].includes(j.operation)&&succeeded(j)))return 'Teste independente já registrado para outro candidato deste dataset.';
  }
  if(chain.evaluation.concat(chain.models).some(j=>j.operation===op&&succeeded(j)))return 'Esta operação já possui uma execução concluída.';
  if(op==='prepare-release'&&!evaluationOps.every(o=>completedOnce(chain.evaluation,o)))return 'São necessárias as três avaliações independentes registradas, sem duplicatas.';
  if(op==='pin'&&!completedOnce(chain.models,'prepare-release'))return 'É necessária exatamente uma release revisada registrada.';
  return '';
}
export type StageState={label:string;tone:'neutral'|'info'|'warning'|'success'|'danger'};
const state=(label:string,tone:StageState['tone']='neutral'):StageState=>({label,tone});
function executionState(j:LabJob|undefined,empty:StageState,done:StageState):StageState{
  if(!j)return empty;
  if(pending(j))return state(jobStatus[j.status],'info');
  if(failed(j))return state(jobStatus[j.status],'warning');
  return done;
}
export function stageStates(snapshot:LabSnapshot|null,selection:Selection,sessionCount:number):Record<Stage,StageState>{
  if(!snapshot||!snapshot.enabled)return Object.fromEntries(stages.map(s=>[s.id,state(snapshot?'Indisponível':'Não consultada')])) as Record<Stage,StageState>;
  const c=lineage(snapshot.jobs,selection);
  const evaluationDone=evaluationOps.every(o=>completedOnce(c.evaluation,o));
  const pinDone=completedOnce(c.models,'pin');
  return {
    science:state(c.dataset?'Origem registrada':sessionCount?'Sessões selecionadas':'Selecionar sessões'),
    datasets:executionState(c.dataset,state(sessionCount?'Pronta para preparar':'Não iniciada'),state(succeeded(c.training)?'Revisão validada no treino':trainingPrerequisite(c.dataset)?'Preparado / restrito':'Revisão necessária',succeeded(c.training)?'success':'warning')),
    training:executionState(c.training,state(trainingPrerequisite(c.dataset)?'Requisitos pendentes':'Revisão a confirmar'),state('Candidato congelado','success')),
    evaluation:c.evaluation.some(pending)?state('Em execução','info'):evaluationDone?state('Testes registrados','success'):c.evaluation.some(failed)?state('Revisar execução','warning'):state(succeeded(c.training)?'Testes pendentes':'Aguardando treino'),
    model:c.models.some(pending)?state('Em execução','info'):pinDone?state('Fixado / reinício necessário','warning'):completedOnce(c.models,'prepare-release')?state('Release revisada','success'):c.models.some(failed)?state('Revisar execução','warning'):state(evaluationDone?'Revisão a confirmar':'Aguardando avaliação'),
  };
}
