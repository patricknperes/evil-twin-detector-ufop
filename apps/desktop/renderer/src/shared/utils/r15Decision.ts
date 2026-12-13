import type { Correlation } from '../../../../electron/correlation-ipc';
import type { ExperimentalEvidenceRow } from '../../../../electron/experimental-ipc';
import type { ProtectionAssessment } from './wifiProtection';
import { r13Decision, type Verdict, CHANGE_LABELS } from './r13Decision';
import { R15_POLICY, type AttentionPolicy } from './r15Policy';

export const R15_SCOPE='Indicação híbrida de risco (experimental): proteção, identidade, contexto e rádio. Não é probabilidade de ataque, não confirma Evil Twin nem garante segurança.';
export type RiskFamily={family:'Identidade'|'Configuração e histórico'|'Rádio'; findings:string[]};
export type R15Verdict=Verdict & {kind:'IDENTITY_AND_CONFIGURATION'|'IDENTITY'|'CONFIGURATION'|'RADIO'|'NONE'|'INSUFFICIENT'; families:RiskFamily[]; radioState:'ORIGINAL_ALERT'|'ATTENTION_BAND'|'BELOW_THRESHOLDS'|'UNAVAILABLE'|'NOT_CALIBRATED'; attentionThreshold:number|null};
export function r15Decision(c:Correlation|null|undefined,p:ProtectionAssessment,admin?:ExperimentalEvidenceRow,policy:AttentionPolicy=R15_POLICY):R15Verdict {
  const base=r13Decision(c,p,admin);
  const families:RiskFamily[]=[];
  const identity:string[]=[],configuration:string[]=[],radio:string[]=[];
  const calibrated=policy.model==='0.2.0-candidate' && policy.originalThreshold===3.4316514739359705 && policy.scope==='R10_DECLARED_NORMAL_VALIDATION_P90' && policy.attentionThreshold!==null && Number.isFinite(policy.attentionThreshold) && policy.attentionThreshold<policy.originalThreshold;
  const threshold=calibrated?policy.attentionThreshold:null;
  let radioState:R15Verdict['radioState']='UNAVAILABLE';
  if(!c || c.quality!=='COMPARABLE')return {...base,kind:'INSUFFICIENT',families,radioState,attentionThreshold:threshold};
  const ref=admin?.reference;
  if(ref?.status==='DIFFERENT') {
    if(ref.reasons.includes('BSSID_NOT_IN_APPROVED_REFERENCE')) identity.push('BSSID diverge da referência aprovada.');
    if(ref.reasons.includes('SECURITY_DIFFERS_FROM_APPROVED_REFERENCE')) configuration.push('Proteção diverge da referência aprovada.');
    if(!identity.length&&!configuration.length)identity.push('Divergência cadastral observada.');
  }
  const persist=admin?.reference_persistence;
  if(ref?.status==='DIFFERENT'&&persist?.complete&&persist.prior_divergent>=2)identity.push('Divergência cadastral recorrente em varreduras distintas.');
  if(c.peer_config_conflicts>0)configuration.push('APs com o mesmo nome anunciam configurações diferentes; isso também pode ser legítimo.');
  if(c.historical_changes.length)configuration.push('Mudanças históricas: '+c.historical_changes.map(k=>CHANGE_LABELS[k]).join(', ')+'.');
  if(c.technical_comparison==='DIFFERENT')configuration.push('Perfil técnico anunciado difere do anterior.');
  if(['OPEN','LEGACY','ENHANCED_OPEN','TRANSITION'].includes(p.state))configuration.push(p.explanation);
  const a=admin?.candidate?.analysis;
  if(a?.eligibility==='ELIGIBLE'&&a.version===policy.model&&a.feature_profile==='radio_frequency_v1'&&a.scientific_approved===false&&a.production_approved===false){
    const s=a.results.one_class_svm;
    if(s&&Number.isFinite(s.score)&&s.threshold===policy.originalThreshold&&a.thresholds.one_class_svm===policy.originalThreshold&&s.state===(s.score>s.threshold?'ANOMALY_INDICATION':'NO_ALERT')){
      if(s.score>s.threshold){radioState='ORIGINAL_ALERT';radio.push('SVM: escore acima do limiar experimental original.');}
      else if(threshold!==null&&s.score>threshold){radioState='ATTENTION_BAND';radio.push('SVM: escore na faixa adicional de atenção, sem alterar o resultado original.');}
      else radioState=threshold===null?'NOT_CALIBRATED':'BELOW_THRESHOLDS';
    }
  }
  // RSSI and SVM share radio information. Never treat their agreement as independent proof.
  if(c.rssi_samples>=5&&c.rssi_deviation_db!==null&&c.rssi_mad_db!==null&&Number.isFinite(c.rssi_deviation_db)&&Number.isFinite(c.rssi_mad_db)&&c.rssi_mad_db>=0&&Math.abs(c.rssi_deviation_db)>=Math.max(15,6*c.rssi_mad_db))radio.push('Variação de RSSI relevante para revisão (regra descritiva; pode decorrer de mobilidade ou ambiente).');
  if(identity.length)families.push({family:'Identidade',findings:identity});
  if(configuration.length)families.push({family:'Configuração e histórico',findings:configuration});
  if(radio.length)families.push({family:'Rádio',findings:radio});
  // Explicit identity mismatch plus configuration divergence: possible imitation, never a confirmation.
  const possible=ref?.status==='DIFFERENT'&&ref.reasons.includes('BSSID_NOT_IN_APPROVED_REFERENCE')&&configuration.length>0&&c.scope_complete;
  let verdict:Verdict=base;
  if(possible)verdict={state:'INVESTIGATE',label:'Suspeita de imitação — verificar origem',guidance:'Confirme o AP com o responsável pela rede. Evite conectar ou fornecer credenciais até esclarecer as divergências. Não é confirmação de Evil Twin.'};
  else if(radioState==='ATTENTION_BAND'&&base.state!=='INVESTIGATE'&&base.state!=='ATTENTION')verdict={state:'ATTENTION',label:'Atenção — indício estatístico',guidance:'Escore na faixa experimental de atenção. Confirme a origem da rede; uma anomalia de rádio não identifica um ataque.'};
  const kind:R15Verdict['kind']=possible?'IDENTITY_AND_CONFIGURATION':identity.length?'IDENTITY':configuration.length?'CONFIGURATION':radioState==='ATTENTION_BAND'||radioState==='ORIGINAL_ALERT'?'RADIO':verdict.state==='INCONCLUSIVE'?'INSUFFICIENT':'NONE';
  return {...verdict,kind,families,radioState,attentionThreshold:threshold};
}
