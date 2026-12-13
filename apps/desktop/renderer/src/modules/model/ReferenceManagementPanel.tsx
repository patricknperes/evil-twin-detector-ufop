import { FilterDialog, useFilters } from '../../ui/design-system/filters';
import { InfoModalButton } from '../../ui/design-system/InfoModalButton';
import { KeyValue } from '../../ui/design-system/patterns';
import { TableText } from '../../ui/design-system/tables';
import { RefreshButton } from '../../ui/design-system/actions';
import { PAGE_SIZE } from '../../shared/constants/pagination';
import { FormDialog } from '../../ui/design-system/patterns';
import { Dialog, ContextMenu } from '../../ui/design-system/overlays';
import { ShieldOff } from 'lucide-react';
import { OperationNotice } from '../../ui/design-system/feedback';
import { useRef, useState, type FormEvent } from 'react';
import type { ReferenceEntry, ReferenceManagementActions } from '../../../../electron/preload';
import { useResource } from '../../shared/hooks/useResource';
import { errorMessage } from '../../shared/utils/errorMessage';
import { maskedBssid, dateTime } from '../../shared/utils/formatters';
import { Button, FloatingAddButton } from '../../ui/design-system/actions';
import { Input, Select, Textarea } from '../../ui/design-system/fields';
import { Checkbox } from '../../ui/design-system/controls';
import { StatusBadge } from '../../ui/design-system/feedback';
import { DataTable, Pagination, type Column } from '../../ui/design-system/tables';
import { MonitoringNotice, MonitoringSection, MonitoringLoading, MonitoringEmpty } from '../../ui/design-system/monitoring';


const titles = {ACTIVE:'Ativa',REVOKED:'Revogada',SUPERSEDED:'Substituída',UNVERIFIED:'Não verificada'} as const;
const split = (value:string) => value.split(/[\n,;]+/).map(v=>v.trim()).filter(Boolean);

export function ReferenceManagementPanel({ actions, maskBssid, refreshSeconds, refreshRevision = 0, hideRefresh=false }: {
  actions:ReferenceManagementActions; maskBssid:boolean; refreshSeconds:number; refreshRevision?:number; hideRefresh?:boolean;
}) {
  const [offset,setOffset]=useState(0);
  const [detail,setDetail]=useState<ReferenceEntry|null>(null);
  const filters=useFilters({status:""},"reference-status");
  const [approvalOpen,setApprovalOpen]=useState(false);
  const page=useResource(()=>actions.list({limit:PAGE_SIZE,offset}),[offset,refreshRevision],refreshSeconds);
  const interfaces=useResource(()=>window.etd.wifiInterfaces(),[refreshRevision],refreshSeconds);
  const [interfaceId,setInterfaceId]=useState('');
  const [ssid,setSsid]=useState('');
  const [bssids,setBssids]=useState('');
  const [security,setSecurity]=useState('');
  const [confirmed,setConfirmed]=useState(false);
  const [revocation,setRevocation]=useState<ReferenceEntry|null>(null);
  const [busy,setBusy]=useState(false);
  const pending=useRef(false);
  const [error,setError]=useState('');
  const [message,setMessage]=useState('');
  const resetConfirmation=()=>setConfirmed(false);
  const canApprove=confirmed && !busy && !revocation && !page.error && !page.loading && !!page.data &&
    !interfaces.error && !!interfaces.data?.some(item=>item.interface_id===interfaceId) &&
    !!ssid.trim() && !!bssids.trim() && !!security.trim();

  async function approve(event:FormEvent) {
    event.preventDefault();
    if (!canApprove || pending.current) return;
    pending.current=true; setBusy(true); setError(''); setMessage('');
    try {
      await actions.approve({interface_id:interfaceId,ssid,allowed_bssids:split(bssids),
        expected_security:split(security), confirmation:'APPROVE_VERIFIED_LOCAL_APS'});
      setSsid('');setBssids('');setSecurity('');setConfirmed(false);
      setApprovalOpen(false);setMessage('Referência aprovada e registrada neste perfil.');setOffset(0);page.reload();
    } catch (failure) {
      setConfirmed(false);setError(errorMessage(failure));page.reload();
    } finally { pending.current=false;setBusy(false); }
  }

  async function revoke() {
    if (!revocation || busy || pending.current || page.error || page.loading) return;
    pending.current=true;setBusy(true);setError('');setMessage('');
    try {
      await actions.revoke({reference_id:revocation.reference.reference_id,confirmation:'REVOKE_REFERENCE'});
      setMessage('Referência revogada. O registro histórico foi preservado.');
    } catch (failure) { setError(errorMessage(failure)); }
    finally {setRevocation(null);pending.current=false;setBusy(false);page.reload();}
  }

  const columns:Column<ReferenceEntry>[]=[
    {key:'ssid',label:'SSID',render:item=><TableText value={item.reference.ssid}/>},
    {key:'context',label:'Contexto',technical:true,render:item=><TableText value={item.reference.context_id}/>},
    {key:'status',label:'Vigência',render:item=><StatusBadge tone={item.status==='ACTIVE'?'success':'neutral'}>{titles[item.status]}</StatusBadge>},
    {key:'bssids',label:'BSSIDs',technical:true,render:item=><code>{item.reference.allowed_bssids.map(v=>maskedBssid(v,maskBssid)).join(', ')}</code>},
    {key:'security',label:'Segurança',render:item=>item.reference.expected_security.join(', ')},
    {key:'date',label:'Aprovação',render:item=>dateTime(item.reference.approved_at_utc)},
    {key:'action',label:'Ação',required:true,sortable:false,render:item=><ContextMenu label="Mais ações: referência" actions={[{id:'view',label:'Visualizar referência',onSelect:()=>setDetail(item)},...(item.status==='ACTIVE'?[{id:'revoke',label:'Revogar',danger:true,icon:<ShieldOff size={18} aria-hidden="true"/>,disabled:busy||!!page.error||page.loading||!!revocation,onSelect:()=>{setConfirmed(false);setRevocation(item);setError('');setMessage('');}}]:[])]}/>},
  ];
  return <MonitoringSection flat title="Gerenciar referências confiáveis" actions={hideRefresh?undefined:<RefreshButton label="Atualizar referências" loading={page.loading||interfaces.loading} disabled={busy||!!revocation} onClick={()=>{page.reload();interfaces.reload();}}/>}>

    {error&&!approvalOpen&&<MonitoringNotice kind="error">{error}</MonitoringNotice>}
    <OperationNotice message={message}/>
    {interfaces.error&&<MonitoringNotice kind="error">Adaptadores indisponíveis. {interfaces.error}</MonitoringNotice>}
    <FloatingAddButton aria-label="Cadastrar referência" disabled={busy||!!revocation||!!interfaces.error||page.loading||!!page.error} onClick={()=>{setError('');setConfirmed(false);setApprovalOpen(true);}}>Cadastrar referência</FloatingAddButton>
    <FormDialog open={approvalOpen} onOpenChange={open=>{if(!busy){setApprovalOpen(open);if(!open){setConfirmed(false);setError('');setSsid('');setBssids('');setSecurity('');}}}} title="Cadastrar referência confiável" description="Confirme apenas APs autorizados e verificados por fonte independente." submitLabel="Aprovar referência" busy={busy} disabled={!canApprove} error={error} onSubmit={approve}>
      <Select label="Adaptador Wi-Fi" required disabled={busy||!!revocation||!!interfaces.error} value={interfaceId}
        onChange={e=>{setInterfaceId(e.target.value);resetConfirmation();}}>
        <option value="">Selecione o adaptador</option>
        {interfaces.data?.map(item=><option key={item.interface_id} value={item.interface_id}>{item.description}</option>)}
      </Select>
      <Input label="SSID verificado" required maxLength={32} disabled={busy||!!revocation} value={ssid} onChange={e=>{setSsid(e.target.value);resetConfirmation();}}/>
      <Textarea label="BSSIDs legítimos" required rows={3} maxLength={2048} disabled={busy||!!revocation} value={bssids}
        hint="Um endereço por linha, no formato XX:XX:XX:XX:XX:XX." onChange={e=>{setBssids(e.target.value);resetConfirmation();}}/>
      <Input label="Protocolos de segurança verificados" required maxLength={1296} disabled={busy||!!revocation} value={security}
        hint="Informe os nomes exatos reportados pelo adaptador, separados por vírgulas." onChange={e=>{setSecurity(e.target.value);resetConfirmation();}}/>
      <Checkbox checked={confirmed} disabled={busy||!!revocation} onChange={e=>setConfirmed(e.target.checked)}
        label="Conferi a identidade dos APs e a segurança declarada, e autorizo este cadastro local."/>
      </FormDialog>

    {page.loading&&<MonitoringLoading message="Consultando referências…"/>}
    {page.error&&<MonitoringNotice kind="error">Consulta não confirmada. {page.error}</MonitoringNotice>}
    {page.data&&<>
      <DataTable serverPage searchLoaded searchPlaceholder="Pesquisar referências carregadas..." toolbarTitle={<h2 className="etd-section-heading">Referências confiáveis <InfoModalButton iconOnly title="Governança de referências confiáveis">    <MonitoringNotice kind="info" summary="Cadastre apenas APs autorizados e verificados.">Cadastre apenas APs e protocolos de segurança conferidos por você, com autorização. Verifique a origem em uma fonte independente (inventário do responsável ou configuração do roteador autorizado). Estar conectado à rede ou vê-la repetidamente não comprova identidade. Uma referência vale neste perfil e adaptador; não comprova segurança, não libera o modelo experimental e não inscreve APs na campanha científica.</MonitoringNotice><p>Para alterar uma referência ativa, revogue a revisão anterior e aprove uma nova. Nenhum registro antigo será reativado automaticamente.</p></InfoModalButton></h2>} toolbarContent={<FilterDialog count={filters.applied.status?1:0} onResetDraft={filters.resetDraft} onApply={filters.apply} onClearDraft={filters.clearDraft} onClearApplied={filters.clearApplied}><Select label="Vigência (registros carregados)" value={filters.draft.status} onChange={e=>filters.setDraft({status:e.target.value})}><option value="">Todas</option>{Object.entries(titles).map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select></FilterDialog>} pagination={<Pagination total={page.data.total} offset={offset} limit={PAGE_SIZE} onChange={setOffset} disabled={busy||!!revocation||page.loading}/>} toolbar total={page.data.total} rows={page.data.items.filter(item=>!filters.applied.status||item.status===filters.applied.status)} columns={columns} rowKey={item=>item.reference.reference_id} label="Vigência das referências" empty={<MonitoringEmpty illustration="search" description="">Nenhuma referência nesta página.</MonitoringEmpty>}/>
    </>}

    {detail&&<Dialog open onOpenChange={open=>{if(!open)setDetail(null);}} title="Detalhes da referência" size="lg" footer={<Button variant="secondary" onClick={()=>setDetail(null)}>Fechar</Button>}><KeyValue fields={[{label:"SSID",value:detail.reference.ssid},{label:"Contexto",value:detail.reference.context_id,technical:true},{label:"Vigência",value:titles[detail.status]},{label:"BSSIDs",value:detail.reference.allowed_bssids.map(v=>maskedBssid(v,maskBssid)).join(", "),technical:true},{label:"Segurança",value:detail.reference.expected_security.join(", ")},{label:"Aprovação",value:dateTime(detail.reference.approved_at_utc)}]}/></Dialog>}
    {revocation&&<Dialog open={true} onOpenChange={open=>{if(!open&&!busy)setRevocation(null);}} title="Confirmação de revogação" size="sm" dismissible={!busy}>
      <MonitoringNotice kind="warning">Revogar a referência de {revocation.reference.ssid} neste contexto ({revocation.reference.context_id})? Novas análises oficiais deixarão de usar esta revisão; o histórico permanece.</MonitoringNotice>
      <div className="etd-monitor-actions"><Button variant="danger" disabled={busy||page.loading||!!page.error} onClick={()=>void revoke()}>Confirmar revogação</Button><Button variant="secondary" disabled={busy} onClick={()=>setRevocation(null)}>Cancelar</Button></div>
    </Dialog>}
  </MonitoringSection>;
}
