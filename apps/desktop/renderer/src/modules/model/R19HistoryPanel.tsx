import { useState, useRef, useEffect } from 'react';
import type { WifiObservation } from '@etd/contracts';
import type { NetworkDetails } from '../../../../electron/preload';
import type { ExperimentalEvidenceRow } from '../../../../electron/experimental-ipc';
import { Button } from '../../ui/design-system/actions';
import { MonitoringNotice, MonitoringSection } from '../../ui/design-system/monitoring';
import { replayLocal, R19_SCOPE, hasResearchBundle, RESEARCH_BUNDLE_UNAVAILABLE } from '../../shared/utils/r19Research';
import { dateTime } from '../../shared/utils/formatters';

// This is a bounded replay of records already stored in the active profile.
// It never executes an active inference route, creates a reference, writes a DB,
// or contributes to the network verdict. The operator must verify authorization and placement.
function usable(o:WifiObservation){return o.is_cached===false&&o.quality_flags.length===0&&typeof o.signal_dbm==='number'&&Number.isFinite(o.signal_dbm)&&o.signal_dbm>=-140&&o.signal_dbm<0&&Number.isFinite(Date.parse(o.captured_at_utc));}
function sameScope(a:WifiObservation,b:WifiObservation){return Boolean(a.ssid&&a.bssid&&a.frequency_mhz!==null&&a.interface_id&&a.collector_version&&a.ssid===b.ssid&&a.bssid===b.bssid&&a.frequency_mhz===b.frequency_mhz&&a.interface_id===b.interface_id&&a.platform===b.platform&&a.collector_version===b.collector_version);}
function validEvidence(e:ExperimentalEvidenceRow|undefined){return e?.correlation?.quality==='COMPARABLE'&&e.reference?.status==='MATCH'&&Boolean(e.reference.reference_id&&e.reference.reference_version)&&['SCORED','INELIGIBLE','NOT_LOADED','NOT_ANALYZED'].includes(e.candidate_state??'');}
export function R19HistoryPanel({details}:{details:NetworkDetails}){
  const [consent,setConsent]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const [result,setResult]=useState<{report:ReturnType<typeof replayLocal>;count:number}|null>(null);
  const live=useRef(false);useEffect(()=>{live.current=true;return()=>{live.current=false;};},[]);
  async function run(){
    const evidence=window.etd.experimental?.evidence;
    if(!hasResearchBundle()||!consent||busy||typeof evidence!=='function')return;
    setBusy(true);setError('');setResult(null);
    try{
      const o=details.observation,t=Date.parse(o.captured_at_utc);
      if(!usable(o)||!sameScope(o,o))throw new Error('Observação atual sem qualidade, atualidade ou escopo comparável.');
      const rows=[...details.matching_observations.filter(p=>sameScope(o,p)&&Date.parse(p.captured_at_utc)<t&&t-Date.parse(p.captured_at_utc)<=86400000),o].sort((a,b)=>Date.parse(a.captured_at_utc)-Date.parse(b.captured_at_utc));
      if(rows.length>21||new Set(rows.map(p=>p.scan_id)).size!==rows.length||new Set(rows.map(p=>p.observation_id)).size!==rows.length)throw new Error('Histórico contém varreduras repetidas ou ambíguas.');
      const ev=new Map<string,ExperimentalEvidenceRow>();
      for(let i=0;i<rows.length;i+=20){
        const batch=rows.slice(i,i+20),reply=await evidence({observation_ids:batch.map(r=>r.observation_id)});
        if(!live.current)return;
        if(reply.items.length!==batch.length||!reply.items.every((e,j)=>e.observation_id===batch[j].observation_id&&e.scan_id===batch[j].scan_id))throw new Error('Identidade da consulta não corresponde.');
        for(const e of reply.items)ev.set(e.observation_id,e);
      }
      const last=ev.get(o.observation_id);
      if(!validEvidence(last))throw new Error('Cadastre somente um AP autorizado e uma referência vigente conferida independentemente; realize novas varreduras comparáveis.');
      // Contiguous suffix only: do not bridge invalid records, changed reference or large gaps.
      const chosen:WifiObservation[]=[];
      for(let i=rows.length-1;i>=0;i--){const p=rows[i],e=ev.get(p.observation_id),next=chosen[0];
        if(!usable(p)||!validEvidence(e)||e?.reference?.reference_id!==last?.reference?.reference_id||e?.reference?.reference_version!==last?.reference?.reference_version||(next&&(Date.parse(next.captured_at_utc)-Date.parse(p.captured_at_utc)>300000||Date.parse(next.captured_at_utc)<=Date.parse(p.captured_at_utc))))break;
        chosen.unshift(p);
      }
      if(chosen.length<6)throw new Error(`Histórico comparável insuficiente: ${chosen.length} registro(s) consecutivo(s). Faça pelo menos seis novas varreduras após o cadastro confiável (mesmo local, adaptador e frequência, intervalo máximo de 5 min).`);
      const report=replayLocal(chosen.map(p=>({time:Date.parse(p.captured_at_utc),rssi:p.signal_dbm as number})));
      if(live.current)setResult({report,count:chosen.length});
    }catch(e){if(live.current)setError(e instanceof Error?e.message:'Consulta não confirmada.');}
    finally{if(live.current)setBusy(false);}
  }
  if(!hasResearchBundle())return <MonitoringSection title="Avaliação experimental do histórico local"><MonitoringNotice kind="info">{RESEARCH_BUNDLE_UNAVAILABLE}</MonitoringNotice><p>{R19_SCOPE}</p></MonitoringSection>;
  const tail=result?.report.results.at(-1);
  return <MonitoringSection title="Avaliação experimental do histórico local">
    <p><strong>Random Forest · avaliação experimental de rádio</strong></p>
    <p>Analisa desvios do sinal em registros anteriores. Não altera o parecer da rede.</p>
    <details className="etd-r20-disclosure"><summary>Como funciona e quais são os limites</summary><p>{R19_SCOPE} Usa somente registros já armazenados nesta sessão administrativa. A referência de sinal é construída a partir dos cinco primeiros registros da sequência retornada; não há cadastro automático nem alteração do histórico.</p></details>
    <p>Escolha apenas rede própria ou autorizada, com origem conferida, cadastro vigente e coletas do mesmo monitor, frequência e posição. A comparação do cadastro não autentica fisicamente o AP.</p>
    <label className="flex items-center gap-2"><input type="checkbox" checked={consent} disabled={busy} onChange={e=>{setConsent(e.target.checked);setResult(null);setError('');}}/> Confirmo a autorização, a origem da referência e as condições comparáveis das coletas.</label>
    <Button variant="secondary" type="button" disabled={!consent||busy} onClick={()=>void run()}>{busy?'Consultando histórico…':'Reproduzir histórico autorizado'}</Button>
    {error&&<MonitoringNotice kind="warning">{error} Não avaliado.</MonitoringNotice>}
    {result&&<div aria-live="polite" className="grid gap-2">
      <MonitoringNotice kind={tail?.alert===true?'warning':'info'}>{tail?.alert===null||tail===undefined?'Não avaliado — contexto insuficiente.':tail.alert?'Indício experimental de alteração de rádio.':'Sem indício experimental de alteração de rádio. A identidade permanece não comprovada.'}</MonitoringNotice>
      <p>{result.count} registros comparáveis: 5 para referência, {result.count-5} posteriores; {result.report.results.filter(r=>r.score!==null).length} avaliados, {result.report.results.filter(r=>r.alert===true).length} sinalizados.</p>
      <p>Mediana inicial {result.report.anchor.median.toFixed(1)} dBm · MAD {result.report.anchor.mad.toFixed(1)} dB. Último escore: {tail?.score==null?'Indisponível':tail.score.toFixed(6)} / limiar 0,5. Escore não é probabilidade de ataque.</p>
      <details><summary>Registros avaliados</summary>{result.report.results.map(r=><p key={r.time}>{dateTime(new Date(r.time).toISOString())}: {r.alert===null?'Não avaliado':r.alert?'Indício de rádio':'Sem indício pelo modelo'}{r.score!==null?` · escore ${r.score.toFixed(6)}`:''}{r.persistent?' · três avisos consecutivos (diagnóstico exploratório)':''}</p>)}</details>
    </div>}
    <p className="etd-monitor-hint">Os dados locais não foram usados para treinar esse modelo. Esta reprodução tem cadência e coletor diferentes do conjunto de treinamento; não deve ser usado como decisão operacional, nem para afirmar legitimidade ou ataque.</p>
  </MonitoringSection>;
}
