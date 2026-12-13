import type { Correlation } from '../../../../electron/correlation-ipc';
import type { ExperimentalEvidenceRow } from '../../../../electron/experimental-ipc';
import type { ProtectionAssessment } from './wifiProtection';

export const R13_SCOPE='Parecer observacional: compara o SSID na varredura concluída inteira e até 12 varreduras anteriores do mesmo adaptador nas últimas 24 horas da coleta. A ausência de indícios não garante segurança. Nenhuma evidência anunciada autentica o AP.';
export const CHANGE_LABELS:Record<Correlation['historical_changes'][number],string>={PROTOCOL:'protocolo',AUTHENTICATION:'autenticação',CIPHER:'cifra',BEACON_INTERVAL:'intervalo de Beacon',PMF:'PMF',TECHNICAL_PROFILE:'perfil técnico anunciado'};
export type Verdict={state:'INVESTIGATE'|'ATTENTION'|'COMPATIBLE'|'UNVERIFIED'|'INCONCLUSIVE';label:string;guidance:string};
const investigate=(label:string):Verdict=>({state:'INVESTIGATE',label,guidance:'Confirme a origem com o responsável pela rede. Evite conectar ou fornecer credenciais até esclarecer as diferenças.'});
const attention=(label:string):Verdict=>({state:'ATTENTION',label,guidance:'Examine as evidências e confirme a configuração esperada antes de usar a rede.'});
/** No probability or weighted score. One family cannot cancel another.
 * Persistence is descriptive (three distinct scans including current), not a calibrated threshold.
 * A lack of reference or SVM result is never a positive result. */
export function r13Decision(c:Correlation|null|undefined, protection:ProtectionAssessment, admin?:ExperimentalEvidenceRow):Verdict {
  const ref=admin?.reference?.status;
  const candidate=admin?.candidate?.analysis;
  const anomaly=candidate?.eligibility==='ELIGIBLE'&&candidate.results.one_class_svm?.state==='ANOMALY_INDICATION';
  const persist=admin?.reference_persistence;
  const weak=['OPEN','LEGACY','ENHANCED_OPEN','TRANSITION'].includes(protection.state);
  if(!c||c.quality!=='COMPARABLE')return {state:'INCONCLUSIVE',label:'Avaliação inconclusiva',guidance:'Atualize a varredura. Dados ausentes ou com qualidade insuficiente não permitem verificar a identidade.'};
  if(ref==='DIFFERENT'&&persist?.complete&&persist.prior_divergent>=2){
    if(admin?.reference?.reasons.includes('BSSID_NOT_IN_APPROVED_REFERENCE') && (c.peer_config_conflicts>0||weak))return investigate('Possível ameaça — investigar');
    return investigate('Divergência cadastral recorrente — investigar');
  }
  if(c.scope_complete&&c.peer_config_conflicts>0&&c.peer_conflict_scans>=3)return investigate('Configurações divergentes recorrentes — investigar');
  if(ref==='DIFFERENT')return investigate('Divergência cadastral — investigar');
  if(c.peer_config_conflicts>0||c.historical_changes.length>0||c.technical_comparison==='DIFFERENT')return attention('Diferenças observadas — verificar');
  if(weak)return attention('Atenção à proteção Wi-Fi');
  if(anomaly)return attention('Indício estatístico experimental');
  if(ref==='MATCH'&&c.scope_complete&&protection.state==='PROTECTED')return {state:'COMPATIBLE',label:'Compatível com referência cadastrada',guidance:'Identificadores anunciados e protocolo correspondem ao cadastro. A identidade não foi autenticada criptograficamente; a origem deve ser confirmada.'};
  if(!c.scope_complete||protection.state==='INCONCLUSIVE'||ref==='INSUFFICIENT_CONTEXT')return {state:'INCONCLUSIVE',label:'Avaliação inconclusiva',guidance:'Contexto incompleto. Confirme a origem por fonte independente e obtenha novas observações.'};
  return {state:'UNVERIFIED',label:'Legitimidade não verificada',guidance:'Não existe verificação independente suficiente. Confirme o nome e a origem da rede com o responsável.'};
}
