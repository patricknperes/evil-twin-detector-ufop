import { ContextualAlerts } from '../../ui/design-system/feedback';
import { PAGE_SIZE as LIMIT } from '../../shared/constants/pagination';
import { DetailWorkspace, WorkspaceTabs, useRememberedState, useWorkspaceEnabled } from '../../ui/design-system/workspace';
import { FloatingAddButton , BackIconButton} from '../../ui/design-system/actions';
import { EmptyState } from '../../ui/design-system/surfaces';
import { FilterDialog } from '../../ui/design-system/filters';
import { OperationNotice } from '../../ui/design-system/feedback';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import type {HistoricalImportJob,ImportResult,ImportResultStatus,ImportSourceField} from '@etd/contracts';
import {FileDown,FileText} from 'lucide-react';
import { RefreshButton,Button} from '../../ui/design-system/actions';
import {Input,Select} from '../../ui/design-system/fields';
import {DataTable,Pagination,TableSearch} from '../../ui/design-system/tables';
import {ProgressBar} from '../../ui/design-system/loading';
import {ConfirmDialog} from '../../ui/design-system/overlays';
import {MonitoringHeader as PageHeader,MonitoringSection as Section,MonitoringNotice as Notice,MonitoringEmpty as Empty,MonitoringLoading as LoadingState} from '../../ui/design-system/monitoring';
import {StateTag} from '../../ui/components/StateTag/StateTag';
import {errorMessage} from '../../shared/utils/errorMessage';
import {importRows,importColumns,resultRows,resultColumns} from './importColumns';

const fields:ImportSourceField[]=['ssid','bssid','captured_at_utc','platform','interface_id',
 'signal_dbm','channel','frequency_mhz','security_protocol','authentication_type','cipher'];
const required=new Set<ImportSourceField>(['ssid','bssid','captured_at_utc','platform','interface_id']);
const statuses:ImportResultStatus[]=['INVALID','SEM_ANOMALIA','SUSPEITA','CONTEXTO_INSUFICIENTE','ERRO'];


export function HistoricalImportsPage(){
 const workspace=useWorkspaceEnabled();
 const [items,setItems]=useState<HistoricalImportJob[]>([]);
 const [total,setTotal]=useState(0);
 const [listLoading,setListLoading]=useState(true);
 const [listError,setListError]=useState('');
 const [resultsLoading,setResultsLoading]=useState(false);
 const [resultsError,setResultsError]=useState('');
 const [offset,setOffset]=useRememberedState('offset',0);
 const [search,setSearch]=useRememberedState('import-search','');
 const [busy,setBusy]=useState(false);
 const acting=useRef(false);
 const [confirmCancel,setConfirmCancel]=useState(false);
 const [cancelError,setCancelError]=useState('');
 const [message,setMessage]=useState('');
 const [error,setError]=useState('');
 const [selectionRevision,setSelectionRevision]=useState(0);
 const [selected,setSelected]=useState<HistoricalImportJob|null>(null);
 const [mapping,setMapping]=useState<Partial<Record<ImportSourceField,string>>>({});
 const [referenceId,setReferenceId]=useState('');
 const [modelVersion,setModelVersion]=useState('');
 const [modelAvailable,setModelAvailable]=useState(false);
 const [references,setReferences]=useState<Array<{reference_id:string;ssid:string;context_id:string;version:string}>>([]);
 const [rows,setRows]=useState<ImportResult[]>([]);
 const [rowOffset,setRowOffset]=useState(0);
 const [rowTotal,setRowTotal]=useState(0);
 const [filter,setFilter]=useState<ImportResultStatus|''>('');
 const [draftFilter,setDraftFilter]=useState<ImportResultStatus|''>('');
 const listRequest=useRef(0);
 const refresh=useCallback(async()=>{
   const request=++listRequest.current;
   setListLoading(true);setListError('');
   try{let list=await window.etd.imports.list({limit:LIMIT,offset:search.trim()?0:offset});
     if(search.trim()){
       const collected=[...list.items];let cursor=list.items.length;
       while(cursor<list.total){if(request!==listRequest.current)return;const next=await window.etd.imports.list({limit:LIMIT,offset:cursor});if(!next.items.length)break;collected.push(...next.items);cursor+=next.items.length;}
       const query=search.trim().toLocaleLowerCase('pt-BR');const matched=[...new Map(collected.map(item=>[item.import_id,item])).values()].filter(item=>item.original_filename.toLocaleLowerCase('pt-BR').includes(query));
       list={...list,total:matched.length,items:matched.slice(offset,offset+LIMIT)};
     }
     if(request!==listRequest.current)return;
     setItems(list.items);setTotal(list.total);
     setSelected(old=>old?list.items.find(item=>item.import_id===old.import_id)||old:old);
   }catch(e){if(request===listRequest.current)setListError(errorMessage(e));}finally{if(request===listRequest.current)setListLoading(false);}
 },[offset,search]);
 useEffect(()=>{void refresh();return()=>{listRequest.current++;};},[refresh]);
 useEffect(()=>{
   void Promise.all([window.etd.modelState(),window.etd.referenceHistory()]).then(([model,refs])=>{
     setModelAvailable(model.available);setModelVersion(model.model_version||'');
     setReferences(refs.filter(r=>r.frozen));
   }).catch(e=>setError(errorMessage(e)));
 },[]);
 useEffect(()=>{
   if(!selected || !['RUNNING','QUEUED'].includes(selected.status))return;
   const timer=window.setInterval(()=>{
     void window.etd.imports.details({import_id:selected.import_id}).then(job=>{
       setSelected(old=>old?.import_id===job.import_id?job:old);
       void refresh().catch(()=>undefined);
     }).catch(e=>setError(errorMessage(e)));
   },5000);
   return()=>window.clearInterval(timer);
 },[selected?.import_id,selected?.status,refresh]);
 useEffect(()=>{
   if(!selected)return;
   let mounted=true;setResultsLoading(true);setResultsError('');
   void window.etd.imports.results({import_id:selected.import_id,limit:LIMIT,offset:rowOffset,
     ...(filter?{status:filter}:{})}).then(page=>{
       if(mounted){setRows(page.items);setRowTotal(page.total);setResultsLoading(false);}
     }).catch(e=>{if(mounted){setResultsError(errorMessage(e));setResultsLoading(false);}});
   return()=>{mounted=false;};
 },[selected?.import_id,selected?.processed_count,selected?.status,rowOffset,filter,selectionRevision]);
 function choose(job:HistoricalImportJob){
   setConfirmCancel(false);setCancelError('');setSelectionRevision(v=>v+1);setSelected(job);setMapping(job.field_mapping);setReferenceId(job.reference_id||'');
   setRowOffset(0);setFilter('');setRows([]);setRowTotal(0);setResultsError('');setResultsLoading(true);setError('');setMessage('');
 }
 useEffect(()=>{if(!busy&&confirmCancel&&(!selected||selected.cancel_requested||!['STAGED','QUEUED','RUNNING'].includes(selected.status))){setConfirmCancel(false);setCancelError('');}},[selected?.status,selected?.cancel_requested,busy,confirmCancel]);
 const mappedColumns=Object.values(mapping).filter(Boolean);
 const duplicateMapping=new Set(mappedColumns).size!==mappedColumns.length;
 const canStart=useMemo(()=>!!selected&&selected.status==='STAGED'&&modelAvailable&&!!modelVersion&&references.some(ref=>ref.reference_id===referenceId)&&
   !duplicateMapping&&fields.filter(field=>required.has(field)).every(field=>Boolean(mapping[field])),
   [selected,modelAvailable,modelVersion,referenceId,mapping,references,duplicateMapping]);
 async function upload(){
   if(acting.current)return;
   acting.current=true;setBusy(true);setError('');setMessage('');
   try{const result=await window.etd.imports.upload();
     if(result){choose(result);setMessage(`Arquivo recebido: ${result.preview.row_count} registros; mapeie as colunas.`);
       await refresh();}
   }catch(e){setError(errorMessage(e));}finally{acting.current=false;setBusy(false);}
 }
 async function start(){
   if(!selected||!canStart||acting.current)return;
   acting.current=true;setBusy(true);setError('');setMessage('');
   try{const job=await window.etd.imports.start({import_id:selected.import_id,field_mapping:mapping,
     reference_id:referenceId,model_version:modelVersion});choose(job);await refresh();
   }catch(e){setError(errorMessage(e));}finally{acting.current=false;setBusy(false);}
 }
 async function cancel(){
   if(!selected||acting.current||!confirmCancel||selected.cancel_requested||!['STAGED','QUEUED','RUNNING'].includes(selected.status))return;
   acting.current=true;setBusy(true);setError('');setMessage('');setCancelError('');
   try{choose(await window.etd.imports.cancel({import_id:selected.import_id}));await refresh();}
   catch(e){setCancelError(errorMessage(e));}finally{acting.current=false;setBusy(false);}
 }
 async function exportReport(format:'CSV'|'PDF'){
   if(!selected||acting.current)return;
   acting.current=true;setBusy(true);setError('');setMessage('');
   try{const result=await window.etd.imports.export({import_id:selected.import_id,format,
     ...(filter?{status:filter}:{})});
     if(result.saved)setMessage(`Relatório ${format} salvo.`);
   }catch(e){setError(errorMessage(e));}finally{acting.current=false;setBusy(false);}
 }
 const resultFilters=<FilterDialog disabled={busy} count={Number(Boolean(filter))} onResetDraft={()=>setDraftFilter(filter)} onApply={e=>{e.preventDefault();setFilter(draftFilter);setRowOffset(0);}} onClearDraft={()=>setDraftFilter('')} onClearApplied={()=>{setDraftFilter('');setFilter('');setRowOffset(0);}}><Select label="Filtrar estado" disabled={busy} value={draftFilter} onChange={e=>setDraftFilter(e.target.value as ImportResultStatus|'')}>
        <option value="">Todos</option>{statuses.map(status=><option key={status} value={status}>{status}</option>)}</Select></FilterDialog>;
 const policyBlocked=listError===errorMessage(new Error("IMPORT_DISABLED_BY_POLICY"));
 const jobRows=importRows(items);
 const results=resultRows(rows);
 const listContent=<>
   <PageHeader title="Importações históricas" information="Acesso exclusivo de administradores com conexão e autenticação em dois fatores. A importação não treina o modelo nem altera referências. Os resultados históricos não comprovam ataques. Sem evidência temporal verificada, a análise é inconclusiva e não gera pontuação."
     actions={policyBlocked||listLoading||listError||!items.length?<RefreshButton label="Atualizar" disabled={busy} loading={listLoading} onClick={()=>void refresh()} />:undefined}/>
   {error&&<Notice kind="error">{error}</Notice>}
   <OperationNotice message={message}/>
   <Section title="Arquivos importados" flat={workspace}>
    {policyBlocked?<EmptyState kind="permission" title="Importações desativadas" description="A importação histórica está desativada nas configurações globais. Consulte um administrador autorizado."/>:
      <DataTable serverPage pagination={<Pagination total={total} offset={offset} limit={LIMIT} onChange={setOffset}/>} toolbar toolbarContent={<><TableSearch label="Pesquisar importações" placeholder="Pesquisar importações..." value={search} onSearch={value=>{setOffset(0);setSearch(value);}}/><RefreshButton label="Atualizar" disabled={busy} loading={listLoading} onClick={()=>void refresh()}/></>} total={total} label="Arquivos importados" rows={listLoading||listError?[]:jobRows} loading={listLoading} error={listError||undefined} onRetry={()=>void refresh()} empty={<EmptyState illustration={search.trim()?"search":"history"} title={search.trim()?"Nenhuma importação corresponde à pesquisa":"Nenhuma importação nesta conta."}/>} rowKey={row=>row.id} columns={importColumns(id=>{const job=items.find(item=>item.import_id===id);if(job&&!acting.current)choose(job);},busy)}/>}
    {!policyBlocked&&<FloatingAddButton aria-label="Selecionar CSV/JSON" disabled={busy||listLoading||Boolean(listError)} onClick={()=>void upload()}>Nova importação</FloatingAddButton>}
   </Section>
 </>;
 const detailContent=selected?<>
   {workspace&&error&&<Notice kind="error">{error}</Notice>}
   <WorkspaceTabs key={selected.import_id} featured={workspace?{title:selected.original_filename,eyebrow:"Detalhes da importação",information:"A importação não treina o modelo nem altera referências. Resultados históricos não comprovam ataques. Sem evidência temporal verificada, a análise é inconclusiva e não gera pontuação.",status:<StateTag status={selected.status}/>,metrics:[{label:"Registros processados",value:`${selected.processed_count} / ${selected.source_rows}`}],actions:<BackIconButton disabled={busy} onClick={closeImport}/>} :undefined} label="Importação" disabled={busy} tabs={[{id:'configuration',label:selected.status==='STAGED'?'Configuração':'Resumo',content:<Section title={`Arquivo: ${selected.original_filename}`} flat={workspace}>
     {!workspace&&<div className="etd-import-status"><StateTag status={selected.status}/><span>{selected.processed_count} / {selected.source_rows} registros processados</span></div>}
     {selected.source_rows>0&&<ProgressBar label="Progresso da importação" value={selected.processed_count} max={selected.source_rows}/>}
     <div className="etd-import-counts">{[
       ['Invalidados',selected.invalid_count],['Sem anomalia',selected.normal_count],['Suspeitos',selected.suspicious_count],['Inconclusivos',selected.inconclusive_count],['Erros',selected.error_count]
     ].map(([label,value])=><div key={label} className="etd-import-count"><span>{label}</span><strong>{value}</strong></div>)}</div>
     <details className="etd-import-details"><summary>Identificação e rastreabilidade</summary>
       <dl className="etd-monitor-details">
        <dt>Identificador</dt><dd className="etd-technical">{selected.import_id}</dd>
        <dt>Hash SHA-256</dt><dd className="etd-technical">{selected.file_sha256}</dd>
        <dt>Formato</dt><dd>{selected.format}</dd><dt>Linhas</dt><dd>{selected.source_rows}</dd>
        <dt>Tamanho (bytes)</dt><dd>{selected.file_bytes}</dd>
        <dt>Modelo</dt><dd className="etd-technical">{selected.model_version||'Não selecionado'}</dd>
        <dt>Referência</dt><dd className="etd-technical">{selected.reference_id||'Não selecionada'}</dd>
        <dt>Hash do artefato</dt><dd className="etd-technical">{selected.artifact_sha256||'—'}</dd>
        <dt>Versão das características</dt><dd>{selected.feature_schema_version||'—'}</dd>
       </dl>
     </details>
     {selected.error_code&&<Notice kind="error">Código: {selected.error_code}</Notice>}
     {selected.status==='STAGED'&&<>
       <h3>Mapeamento de colunas</h3>
       <p className="etd-monitor-hint">Associe explicitamente cada campo. Valores ausentes permanecem ausentes; não há conversões presumidas.</p>
       <div className="etd-import-fields">{fields.map(field=><Select key={field} label={field} required={required.has(field)} disabled={busy} value={mapping[field]||''} onChange={e=>setMapping(old=>({...old,[field]:e.target.value||undefined}))}>
           <option value="">Não informado</option>{selected.column_names.map(name=><option key={name} value={name}>{name}</option>)}
         </Select>)}</div>
       <div className="etd-import-fields"><Input label="Modelo local ativo" readOnly value={modelVersion||'Modelo indisponível'}/>
         <Select label="Referência confiável" disabled={busy} required value={referenceId} onChange={e=>setReferenceId(e.target.value)}>
             <option value="">Selecione uma referência</option>
             {references.map(r=><option key={r.reference_id} value={r.reference_id}>{r.ssid} ({r.context_id}, v{r.version})</option>)}</Select></div>
       {duplicateMapping&&<Notice kind="warning">Uma coluna de origem não pode ser associada a mais de um campo.</Notice>}
       {!modelAvailable&&<Notice>Análise bloqueada: nenhum modelo científico aprovado está ativo.</Notice>}
       <div className="etd-monitor-actions"><Button disabled={!canStart||busy} onClick={()=>void start()}>Iniciar análise</Button></div>
     </>}
     <div className="etd-monitor-actions">{['STAGED','QUEUED','RUNNING'].includes(selected.status)&&
       <Button variant="secondary" disabled={busy||selected.cancel_requested} onClick={()=>{setCancelError('');setConfirmCancel(true);}}>
         {selected.cancel_requested?'Cancelamento solicitado':'Cancelar importação'}</Button>}
       <Button variant="secondary" disabled={busy} icon={<FileDown size={20} aria-hidden="true"/>} onClick={()=>void exportReport('CSV')}>Exportar CSV</Button>
       <Button variant="secondary" disabled={busy} icon={<FileDown size={20} aria-hidden="true"/>} onClick={()=>void exportReport('PDF')}>Exportar PDF</Button></div>
     <p className="etd-monitor-hint">Os relatórios respeitam o filtro de estado dos resultados e podem conter SSIDs. Salve-os somente em destino autorizado. A gravação usa o seletor de arquivo existente.</p>
     <ConfirmDialog open={confirmCancel} onOpenChange={v=>{if(!busy){setConfirmCancel(v);setCancelError('');}}} title="Cancelar importação" description="Confirme a solicitação de cancelamento desta importação. O serviço determina o estado final." confirmLabel="Confirmar cancelamento" destructive busy={busy} error={cancelError} onConfirm={()=>void cancel()}/>
    </Section>},{id:'results',label:'Resultados',content:<Section title="Resultados por registro">
      
      {resultsError&&<Notice kind="error">{resultsError}</Notice>}
      <DataTable serverPage pagination={!resultsLoading&&!resultsError&&<Pagination total={rowTotal} offset={rowOffset} limit={LIMIT} onChange={setRowOffset}/>} toolbar toolbarContent={<>{resultFilters}<ContextualAlerts items={[{id:"import-result-caution",title:"Sobre os resultados históricos",tone:"warning",message:"BSSIDs mascarados na interface. Sem anomalia não significa segurança comprovada. Os resultados históricos não comprovam ataques. Sem evidência temporal verificada, a análise é inconclusiva e não gera pontuação."}]}/></>} total={rowTotal} loading={resultsLoading} label="Resultados por registro" rows={resultsError?[]:results} rowKey={row=>String(row.id)} columns={resultColumns} empty={resultsError?<span/>:<Empty illustration={filter?"search":"history"}>Nenhum resultado para os filtros atuais.</Empty>}/>

    </Section>}]}/>
 </>:null;
 function closeImport(){if(!acting.current){setSelected(null);setRows([]);setError('');setMessage('');setConfirmCancel(false);}}
 return <div className="etd-monitor etd-imports" aria-label="Importações históricas"><DetailWorkspace list={listContent} detail={detailContent} label="Detalhes da importação" ownHeader busy={busy} onBack={closeImport}/></div>;
}
