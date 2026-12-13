import { EvidenceReport } from '../../ui/design-system/EvidenceIndicators';
import { networkEvidence } from '../../ui/components/StateTag/NetworkEvidenceIndicators';
import { Card, MetricCard } from '../../ui/design-system/surfaces';
import { SectionHeader } from '../../ui/design-system/SectionHeader';
import { InfoDisclosure } from '../../ui/design-system/overlays';
import { signalLevel } from '../../ui/components/SignalStrength/SignalStrength';
import { EvidencePanel } from '../../ui/design-system/patterns';
import type { NetworkDetails } from '../../../../electron/preload';
import type { ExperimentalEvidenceRow } from '../../../../electron/experimental-ipc';
import { ShieldCheck, ShieldAlert, CircleHelp, Signal, RadioTower, LockKeyhole } from 'lucide-react';
import { dateTime, maskedBssid, valueOrDash } from '../../shared/utils/formatters';
import { assessWifiProtection } from '../../shared/utils/wifiProtection';
import { r15Decision } from '../../shared/utils/r15Decision';
import { presentR20, presentRadio } from '../../shared/utils/r20Presentation';
import { StatusBadge } from '../../ui/design-system/feedback';
import { StateTag } from '../../ui/components/StateTag/StateTag';

/** The summary consumes the same validated response already used by EvidenceCell.
 * It never queries, scores, enrolls, or combines the offline research model with the network verdict. */
export function NetworkVerdictPanel({details,administrative,maskBssid,row,busy=false,failed=false,expanded=false}:{details:NetworkDetails;administrative:boolean;maskBssid:boolean;row?:ExperimentalEvidenceRow;busy?:boolean;failed?:boolean;expanded?:boolean}){
  const o=details.observation;
  const trusted=administrative&&!busy&&!failed&&row?.observation_id===o.observation_id&&row.scan_id===o.scan_id ? row : undefined;
  const complete=Boolean(trusted?.correlation&&trusted?.observed_configuration);
  // Match AdminCorrelationTag's inputs; missing admin fields are not a favorable result.
  const protection=assessWifiProtection(complete?trusted!.observed_configuration!:o);
  const v=complete?r15Decision(trusted!.correlation,protection,trusted):r15Decision(details.correlation,protection);
  const view=presentR20(v);
  const official=[...details.analyses].sort((a,b)=>Date.parse(b.analyzed_at_utc)-Date.parse(a.analyzed_at_utc))[0];
  const officialWarning=details.analyses.some(a=>a.status==='SUSPEITA');
  const tone=officialWarning?'warning':view.tone;
  const Icon=tone==='warning'?ShieldAlert:v.state==='COMPATIBLE'?ShieldCheck:CircleHelp;
  const identity=!complete?'Não verificada':trusted?.reference?.status==='MATCH'?'Correspondente ao cadastro':trusted?.reference?.status==='DIFFERENT'?'Divergente do cadastro':trusted?.reference?.status==='NO_REFERENCE'?'Sem referência ativa':'Comparação insuficiente';
  const indicators=networkEvidence(protection,complete?trusted!.correlation:details.correlation).map(item=>item.id==='identity'&&complete?{...item,status:identity,description:'Comparação com referência autorizada. O cadastro não autentica fisicamente o AP.',tone:trusted?.reference?.status==='DIFFERENT'?'warning' as const:trusted?.reference?.status==='MATCH'?'info' as const:'neutral' as const}:item);
  return <div className="etd-network-report"><section className="etd-card etd-r20-summary" aria-label="Parecer principal da rede">
    <div className="etd-r20-network"><div><h2>{o.ssid?.trim()||'Rede oculta'}</h2><p className="etd-monitor-hint">{valueOrDash(o.security_protocol)} · canal {valueOrDash(o.channel)} · {dateTime(o.captured_at_utc)}</p></div>{administrative&&<span className="etd-caption">BSSID: {maskedBssid(o.bssid,maskBssid)}</span>}</div>
    <SectionHeader title="Parecer da observação" information="Ausência de indícios não garante segurança. Divergências não confirmam ataque. Este parecer não substitui a análise oficial."/>
    <div className={`etd-r20-verdict etd-tone-${tone}`} aria-live="polite">
      <Icon size={36} aria-hidden="true"/>
      <div>{administrative&&!complete&&<span className="etd-caption">Consulta administrativa pendente ou indisponível</span>}
        <h2>{officialWarning?'Atenção — existe registro oficial de suspeita':view.title}</h2>
        {officialWarning&&<p><strong>Parecer da rede:</strong> {view.title}. Examine a análise oficial registrada antes de usar a rede.</p>}
        <p>{view.explanation}</p>
      </div>
    </div>
    {administrative&&!complete&&<p role="status" className="etd-monitor-hint">{busy?'Consultando evidências administrativas…':failed?'Consulta administrativa falhou. O parecer acima utiliza apenas dados observáveis.':'Parecer observacional provisório; consulte as evidências para verificar a referência e o SVM.'}</p>}
    <div className="etd-report-guidance"><strong>O que fazer?</strong><p>{v.guidance}</p></div>
    <div className="etd-r20-factors">
      <div><span className="etd-caption">Proteção Wi-Fi</span><strong>{protection.label}</strong><span>Classificação da configuração anunciada; confira os detalhes técnicos.</span></div>
      <div><span className="etd-caption">Identidade / referência</span><strong>{identity}</strong><span>{trusted?.reference&&complete?`Consulta: ${dateTime(trusted.reference.compared_at_utc)}. `:""}O cadastro não autentica fisicamente o AP.</span></div>
      <div><span className="etd-caption">Análise oficial</span>{official?<StateTag status={official.status} publicView={!administrative} evidenceCodes={official.evidence_codes}/>:<strong>Sem análise oficial registrada</strong>}<span>Não é substituída pelo parecer observacional.</span></div>
    </div>
    {v.families.length>0&&<EvidencePanel title="Evidências para revisão" items={v.families.flatMap(f=>f.findings)}/>}
    {administrative&&<div className="etd-r20-model"><div><span className="etd-caption">One-Class SVM · experimental</span><strong>{presentRadio(v)}</strong></div><div className="etd-experimental-tag"><InfoDisclosure label="Sobre a avaliação experimental">A Random Forest é uma avaliação experimental separada.</InfoDisclosure><StatusBadge tone={v.radioState==='ORIGINAL_ALERT'||v.radioState==='ATTENTION_BAND'?'warning':'neutral'}>Não é probabilidade de ataque</StatusBadge></div></div>}
  </section>{expanded&&<><section className="etd-report-section"><SectionHeader title="Evidências da rede" information="Características efetivamente observadas. Nenhum indicador isolado autentica a rede."/><EvidenceReport items={indicators} layout="cards"/></section><section className="etd-report-section"><SectionHeader title="Características da observação"/><div className="etd-report-metrics"><MetricCard icon={Signal} label="Intensidade do sinal" value={administrative&&o.signal_dbm!==null?`${o.signal_dbm} dBm`:signalLevel(o.signal_dbm)}/><MetricCard icon={RadioTower} label="Canal" value={valueOrDash(o.channel)}/><MetricCard icon={LockKeyhole} label="Segurança anunciada" value={valueOrDash(o.security_protocol)}/></div></section></>}</div>;
}
