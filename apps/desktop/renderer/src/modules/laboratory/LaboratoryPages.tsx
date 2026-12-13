import { RefreshButton } from '../../ui/design-system/actions';
import { InfoDisclosure } from '../../ui/design-system/overlays';
import { StatusBadge } from '../../ui/design-system/feedback';
import { EmptyState } from '../../ui/design-system/surfaces';
import { RowViewAction } from '../../ui/design-system/overlays';
import { BackIconButton } from '../../ui/design-system/actions';
import { DetailWorkspace, useWorkspaceEnabled } from '../../ui/design-system/workspace';
import { Select, Textarea } from '../../ui/design-system/fields';
import { Checkbox } from '../../ui/design-system/controls';
import { Accordion } from '../../ui/design-system/patterns';
import { useEffect, useState, type ReactNode } from 'react';
import { DataTable } from '../../ui/design-system/tables';
import { ArrowRight } from 'lucide-react';
import type { Route } from '../../app/routes';
import type { LabJobInput, LabSnapshot, LabOperation, LabJob } from '../../../../electron/preload';
import { Button } from '../../ui/design-system/actions';
import { MonitoringHeader, MonitoringSection, MonitoringNotice } from '../../ui/design-system/monitoring';

type Props = { onNavigate: (route: Route) => void };
const workflow = ['Coleta científica', 'Datasets', 'Treinamento', 'Avaliação', 'Modelos'];
const labels:Record<LabOperation,string> = {assemble:'Preparação do dataset',train:'Treinamento','evaluate-normal':'Teste normal independente','evaluate-labeled':'Teste rotulado independente',parity:'Paridade numérica','prepare-release':'Preparar release revisada',pin:'Fixar release local (reinício necessário)'};
const statuses = {QUEUED:'Na fila',RUNNING:'Em execução',SUCCEEDED:'Concluída',FAILED:'Bloqueada / falhou',INTERRUPTED:'Interrompida'};
function Workflow({current}: {current: string}) {
  return <nav aria-label="Fluxo científico"><ol className="etd-stepper etd-r2209-stepper flex flex-wrap items-center gap-3">{workflow.map((step,i)=><li className="etd-step flex items-center gap-2" key={step} aria-current={step===current?'step':undefined}><span className="etd-step-number" aria-hidden="true">{i+1}</span>{step}</li>)}</ol></nav>;
}
function Link({onNavigate,to,children}: Props & {to:Route;children:string}) {
  return <Button variant="secondary" icon={<ArrowRight size={20} aria-hidden="true"/>} onClick={()=>onNavigate(to)}>{children}</Button>;
}
function useLab() {
  const [snapshot,setSnapshot]=useState<LabSnapshot|null>(null), [error,setError]=useState(''), [sending,setSending]=useState(false);
  async function refresh(){try{setSnapshot(await window.etd.labList());setError('');}catch{setSnapshot(null);setError('Não foi possível consultar o laboratório. Verifique a autorização e o serviço local.');}}
  useEffect(()=>{void refresh();},[]);
  const running=!!snapshot?.jobs.some(j=>j.status==='QUEUED'||j.status==='RUNNING');
  // Explicit refresh only: every call requires live remote administrative authorization.
  async function start(input:LabJobInput){setSending(true);try{await window.etd.labStart(input);await refresh();}catch(e){setError(e instanceof Error?e.message:'Operação bloqueada');}finally{setSending(false);}}
  return {snapshot,error,running,sending,refresh,start};
}
type Lab = ReturnType<typeof useLab>;
function LabTools({lab}: {lab:Lab}) {
  const workspace=useWorkspaceEnabled();
  return <div className="etd-r2209-lab-tools"><InfoDisclosure label="Ambiente de pesquisa">{lab.snapshot?.workspace?<p className="break-all">Diretório privado: <code>{lab.snapshot.workspace}</code></p>:<p>Diretório ainda não consultado.</p>}</InfoDisclosure>{!workspace&&<RefreshButton label="Atualizar execuções" onClick={()=>void lab.refresh()}/>}</div>;
}
function Status({lab}: {lab:Lab}) {
  if(!lab.error&&!lab.running&&(!lab.snapshot||lab.snapshot.enabled))return null;
  return <div className="etd-r2209-lab-status">{lab.error&&<p role="alert">{lab.error}</p>}{lab.snapshot&&!lab.snapshot.enabled&&<MonitoringNotice kind="warning">O processamento científico está disponível somente na instalação com ferramentas de pesquisa.</MonitoringNotice>}{lab.running&&<p role="status">Uma execução está em andamento. Atualize para consultar o resultado. Não encerre a aplicação.</p>}</div>;
}
const ok = (lab:Lab,op:LabOperation)=>lab.snapshot?.jobs.filter(j=>j.operation===op&&j.status==='SUCCEEDED')??[];
function JobSelect({title,items,value,onChange}:{title:string;items:LabJob[];value:string;onChange:(v:string)=>void}) {
  return <Select label={title} className="etd-technical" value={value} onChange={e=>onChange(e.target.value)}><option value="">Selecione uma execução</option>{items.map(j=><option key={j.id} value={j.id}>{j.created_at.slice(0,19)} — {j.id}</option>)}</Select>;
}
function Confirm({checked,setChecked,children}:{checked:boolean;setChecked:(v:boolean)=>void;children:string}) {return <Checkbox checked={checked} onChange={e=>setChecked(e.target.checked)} label={children}/>}
export function ScientificMetrics({job}:{job:LabJob}) {
  if(!job.result||!['evaluate-normal','evaluate-labeled'].includes(job.operation))return null;
  const result=job.result, m=result.metrics as Record<string,unknown>|undefined;
  if(!m)return null;
  const fields:[string,unknown,boolean][] = job.operation==='evaluate-normal' ? [
    ['Observações elegíveis',m.eligible,false],['Cobertura',m.coverage,true],['Falsos alertas',m.normal_false_alerts,false],['Taxa de falsos alertas',m.false_alert_rate_eligible,true],['Grupos independentes',m.independent_group_count,false]
  ] : [['Observações elegíveis',result.eligible,false],['Cobertura',result.coverage,true],['Acurácia',m.accuracy,true],['Precisão',m.precision,true],['Recall',m.recall,true],['F1-score',m.f1,true],['FPR',m.normal_false_alert_rate,true],['VN',m.tn,false],['FP',m.fp,false],['FN',m.fn,false],['VP',m.tp,false]];
  return <dl className="etd-monitor-details">{fields.map(([label,value,ratio])=><div key={label}><dt>{label}</dt><dd>{typeof value==='number'?(ratio?`${(value*100).toLocaleString('pt-BR',{maximumFractionDigits:2})}%`:value.toLocaleString('pt-BR')):'Indisponível'}</dd></div>)}</dl>;
}
export function JobDetails({j}:{j:LabJob}) {return <><p className="break-all">ID: <code>{j.id}</code></p>{j.dataset_id&&<p>Dataset: <code>{j.dataset_id}</code></p>}{j.release_id&&<p>Modelo: <code>{j.release_id}</code></p>}{j.error&&<p role="alert">{j.error}</p>}{j.result&&<><p>Resultado registrado no histórico da execução. {j.operation!=='pin'&&<>Artefatos: <code>{j.id}/artifacts</code>.</>}</p><ScientificMetrics job={j}/><pre className="overflow-auto max-h-80 whitespace-pre-wrap break-all">{JSON.stringify(j.result,null,2)}</pre></>}</>;}
function LabWorkspace({lab,ops,configuration,extra,label}:{lab:Lab;ops:LabOperation[];configuration:ReactNode;extra?:ReactNode;label:string}){
  const workspace=useWorkspaceEnabled();
  const [selected,setSelected]=useState<string|null>(null);
  const jobs=lab.snapshot?.jobs.filter(j=>ops.includes(j.operation))??[];
  const job=jobs.find(j=>j.id===selected);
  const list=<section className="etd-r2211-list">{workspace?<DataTable toolbar toolbarTitle={<h2 className="etd-card-title">Execuções registradas</h2>} toolbarContent={<RefreshButton label="Atualizar lista de execuções" onClick={()=>void lab.refresh()}/>} label="Execuções registradas" loading={!lab.snapshot&&!lab.error} empty={<EmptyState illustration="search" kind={lab.error?"error":lab.snapshot&&!lab.snapshot.enabled?"permission":"initial"} title={lab.error?"Não foi possível consultar as execuções":lab.snapshot&&!lab.snapshot.enabled?"Processamento científico indisponível":"Nenhuma execução registrada nesta instalação."} description={lab.error||""}/>} rows={jobs} rowKey={j=>j.id} columns={[{key:'operation',label:'Operação',render:j=>labels[j.operation]},{key:'status',label:'Estado',render:j=><StatusBadge tone={j.status==='SUCCEEDED'?'success':j.status==='FAILED'?'warning':'neutral'}>{statuses[j.status]}</StatusBadge>},{key:'created',label:'Data',render:j=>{const value=new Date(j.created_at);return Number.isNaN(value.getTime())?j.created_at:value.toLocaleString('pt-BR');}},{key:'action',label:'Ação',render:j=><RowViewAction context={`Execução ${j.id}`} onSelect={()=>setSelected(j.id)}/>}]}/>:<><h2 className="etd-card-title">Execuções registradas</h2>{jobs.map(j=><Accordion key={j.id} className="etd-model-guidance" title={`${labels[j.operation]} — ${statuses[j.status]} — ${j.created_at.slice(0,19)}`}><JobDetails j={j}/></Accordion>)}</>}</section>;
  const listContent=<><div className="etd-r2211-lab-grid" aria-label={`Configuração: ${label}`} data-extra={extra?'true':undefined}><div className="etd-r2211-lab-config">{configuration}</div>{extra&&<aside className="etd-r2211-lab-side" aria-label="Requisitos e etapas relacionadas">{extra}</aside>}</div>{list}</>;
  return <DetailWorkspace list={listContent} ownHeader detail={selected?<MonitoringSection title={job?`${labels[job.operation]} — ${statuses[job.status]}`:'Execução indisponível'} actions={<BackIconButton disabled={lab.sending} onClick={()=>setSelected(null)}/>}>{job?<JobDetails j={job}/>:<p>Atualize as execuções para consultar este registro.</p>}</MonitoringSection>:null} label="Detalhes da execução" onBack={()=>setSelected(null)} busy={lab.sending}/>;
}
function disabled(lab:Lab){return !lab.snapshot?.enabled||lab.running||lab.sending;}
export function DatasetsPage({onNavigate}:Props) {
  const lab=useLab(),[sessions,setSessions]=useState(''),[confirm,setConfirm]=useState(false),[purpose,setPurpose]=useState<'NORMAL_CAMPAIGN'|'CONTROLLED_LAB'>('NORMAL_CAMPAIGN');
  const ids=sessions.trim().split(/\s+/).filter(Boolean);
  return <div className="etd-monitor etd-model etd-r2209-lab"><MonitoringHeader title="Datasets" actions={<LabTools lab={lab}/>}/><Workflow current="Datasets"/><Status lab={lab}/>
    <LabWorkspace lab={lab} ops={['assemble']} label="Datasets" configuration={<>    <MonitoringSection title="Preparar dataset" actions={<InfoDisclosure label="Preparação científica">Consolida exportações autenticadas de sessões fechadas, gera registros, qualidade, manifesto preliminar e tenta separar referência, treino, validação e teste por grupos. Não aprova normalidade.</InfoDisclosure>}><Select label="Finalidade do dataset" value={purpose} onChange={e=>{setPurpose(e.target.value as typeof purpose);setConfirm(false);}}><option value="NORMAL_CAMPAIGN">Campanha normal</option><option value="CONTROLLED_LAB">Laboratório controlado — somente revisão rotulada</option></Select><p className="etd-monitor-hint">{purpose==='NORMAL_CAMPAIGN'?'Somente sessões normais; pilotos e legados são excluídos.':'Gera labeled_records.jsonl e labeled_quality.json sem rótulos nem divisão de treino.'}</p><Textarea label="IDs pseudônimos das sessões exportadas (um por linha; obrigatório)" value={sessions} onChange={e=>{setSessions(e.target.value);setConfirm(false);}} rows={3}/><p className="etd-caption">{ids.length} sessão(ões) informada(s)</p><Confirm checked={confirm} setChecked={setConfirm}>Confirmo a seleção das sessões e a finalidade científica autorizada.</Confirm><Button disabled={disabled(lab)||!confirm||!ids.length||new Set(ids).size!==ids.length||ids.some(id=>!/^[0-9a-f]{64}$/.test(id))} onClick={()=>{setConfirm(false);void lab.start({operation:'assemble',session_ids:ids,dataset_purpose:purpose,confirm:true});}}>Preparar dataset</Button><p>É necessária a chave original ETD_DATASET_PSEUDONYM_KEY no ambiente do backend. Não a informe nesta tela.</p></MonitoringSection>
</>} extra={<>    <MonitoringSection title="Fontes de dados"><Link onNavigate={onNavigate} to="science">Abrir coleta científica</Link><Link onNavigate={onNavigate} to="imports">Abrir importações</Link><p className="etd-monitor-hint">Importações não integram automaticamente o treinamento.</p></MonitoringSection>
    <MonitoringSection title="Revisão independente"><p>Após a preparação, o revisor deve fornecer <code>manifest.json</code> e <code>approval.json</code> no diretório de artefatos do dataset, usando os esquemas existentes. O manifesto DRAFT não autoriza treinamento. Uma divisão bloqueada exige novas sessões independentes.</p><Link onNavigate={onNavigate} to="training">Consultar requisitos de treinamento</Link></MonitoringSection></>}/></div>;
}
export function TrainingPage({onNavigate}:Props) {
  const lab=useLab(),[dataset,setDataset]=useState(''),[confirm,setConfirm]=useState(false);
  return <div className="etd-monitor etd-model etd-r2209-lab"><MonitoringHeader title="Treinamento" actions={<LabTools lab={lab}/>}/><Workflow current="Treinamento"/><Status lab={lab}/><LabWorkspace lab={lab} label="Treinamento" ops={['train']} configuration={<><MonitoringSection title="Configurar treinamento"><JobSelect title="Dataset preparado" items={ok(lab,'assemble').filter(j=>j.result?.dataset_purpose==='NORMAL_CAMPAIGN')} value={dataset} onChange={v=>{setDataset(v);setConfirm(false);}}/><p className="etd-caption">Perfil: radio_frequency_v1</p><Confirm checked={confirm} setChecked={setConfirm}>Confirmo que a revisão independente e a separação dos conjuntos foram realizadas.</Confirm><Button disabled={disabled(lab)||!dataset||!confirm} onClick={()=>{setConfirm(false);void lab.start({operation:'train',dataset_id:dataset,profile:"radio_frequency_v1",target_far:0.05,confirm:true});}}>Iniciar treinamento</Button><p>O sistema verifica a integridade, as aprovações e a separação dos conjuntos. A confirmação acima não substitui a revisão. Nenhum modelo é ativado ao treinar.</p></MonitoringSection></>} extra={<><div className="etd-monitor-panels"><MonitoringSection title="Modelo primário"><strong>One-Class SVM</strong><p className="etd-caption">RSSI · Canal · Frequência</p><InfoDisclosure label="Comparadores">Isolation Forest e ablações são comparadores de desenvolvimento, sem acesso ao teste reservado. O perfil contextual não é permitido para estas coletas locais não atômicas.</InfoDisclosure></MonitoringSection><MonitoringSection title="Calibração"><strong>P95 · 5%</strong><p className="etd-caption">Taxa-alvo de falso alerta normal; não é desempenho observado.</p></MonitoringSection></div><MonitoringSection title="Etapas relacionadas"><Link onNavigate={onNavigate} to="datasets">Revisar datasets</Link><Link onNavigate={onNavigate} to="evaluation">Consultar avaliação</Link></MonitoringSection></>}/></div>;
}
export function EvaluationPage({onNavigate}:Props) {
  const lab=useLab(),[release,setRelease]=useState(''),[op,setOp]=useState<LabOperation>('evaluate-normal'),[confirm,setConfirm]=useState(false);
  const selected=ok(lab,'train').find(j=>j.id===release);
  return <div className="etd-monitor etd-model etd-r2209-lab"><MonitoringHeader title="Avaliação científica" actions={<LabTools lab={lab}/>}/><Workflow current="Avaliação"/><Status lab={lab}/><LabWorkspace lab={lab} label="Avaliação" ops={['evaluate-normal','evaluate-labeled','parity','prepare-release','pin']} configuration={<><MonitoringSection title="Execução independente"><JobSelect title="Modelo congelado" items={ok(lab,'train')} value={release} onChange={v=>{setRelease(v);setConfirm(false);}}/><Select label="Etapa" value={op} onChange={e=>{setOp(e.target.value as LabOperation);setConfirm(false);}}>{(['evaluate-normal','evaluate-labeled','parity','prepare-release','pin'] as const).map(o=><option key={o} value={o}>{labels[o]}</option>)}</Select><div className="etd-r2209-requirements"><strong>Documentação necessária</strong><p className="etd-caption">Diretório: <code>{release||'ID_DO_TREINAMENTO'}/review</code></p>{(op==='evaluate-normal'?['test_authorization.json']:op==='evaluate-labeled'?['labeled_records.jsonl','labeled_quality.json','labeled_review.json']:op==='prepare-release'?['desktop_review.json']:op==='pin'?['pin_review.json']:[]).map(file=><div key={file}><code>{file}</code></div>)}{op==='parity'&&<p>Paridade não exige novo documento.</p>}<p className="etd-caption">Nunca utilize joblib de terceiros.</p></div><Confirm checked={confirm} setChecked={setConfirm}>Autorizo esta etapa específica. Confio apenas no modelo produzido localmente e reconheço que o teste independente tem recibo de acesso único.</Confirm><Button disabled={disabled(lab)||!selected?.dataset_id||!confirm} onClick={()=>{if(!selected?.dataset_id)return;setConfirm(false);void lab.start({operation:op,dataset_id:selected.dataset_id,release_id:release,confirm:true});}}>Executar etapa selecionada</Button><details className="etd-r2209-technical"><summary>Limitações e requisitos de ativação</summary><p>Precisão, recall, F1-score e acurácia dependem de rótulos independentes. ROC-AUC e tempo de detecção não são produzidos por esta avaliação. Sem evidência, não há valor a apresentar. O modelo revisado não é ativado automaticamente. A seleção do modelo local exige revisão vinculada ao manifesto promovido, não substitui uma seleção existente e entra em vigor na próxima inicialização.</p></details></MonitoringSection></>} extra={<MonitoringSection title="Etapas relacionadas"><Link onNavigate={onNavigate} to="metrics">Abrir métricas e relatórios</Link><Link onNavigate={onNavigate} to="model">Abrir modelos</Link></MonitoringSection>}/></div>;
}
