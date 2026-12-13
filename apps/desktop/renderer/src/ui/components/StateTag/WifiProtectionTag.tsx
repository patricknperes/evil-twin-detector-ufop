import type { Correlation } from '../../../../../electron/correlation-ipc';
import { CorrelationTag } from './CorrelationTag';
import type { DetectionStatus } from '@etd/contracts';
import type { PeerContext } from '../../../shared/utils/wifiContext';
import type { ProtectionAssessment } from '../../../shared/utils/wifiProtection';
import { StatusBadge, type Tone } from '../../design-system/feedback';
import { StateTag } from './StateTag';
import { InfoDisclosure } from '../../design-system/overlays';

export function WifiProtectionTag({assessment}:{assessment:ProtectionAssessment}) {
  const tone:Tone = assessment.state==='PROTECTED'?'info':assessment.state==='INCONCLUSIVE'?'neutral':'warning';
  return <StatusBadge tone={tone} description={`${assessment.explanation} A configuração não comprova identidade.`}>{assessment.label}</StatusBadge>;
}
/** Keep any recorded official result visible, but do not repeat a missing
 * model's placeholder as the only network security assessment. */
export function WifiProtectionCell({assessment,status,evidenceCodes,administrative,context,correlation,compact=false}:{assessment:ProtectionAssessment;status?:DetectionStatus|null;evidenceCodes:readonly string[];administrative:boolean;context?:PeerContext;correlation?:Correlation|null;compact?:boolean}) {
  const hasOfficial = Boolean(status) && !((status==='CONTEXTO_INSUFICIENTE'||status==='ERRO') && evidenceCodes.some(c=>c==='MODEL_UNAVAILABLE'||c==='MODEL_NOT_ACTIVATED'));
  if(compact)return <div className="etd-compact-status"><WifiProtectionTag assessment={assessment}/>{!correlation&&<StatusBadge tone="neutral">Identidade não verificada</StatusBadge>}{hasOfficial&&<StateTag status={status} evidenceCodes={evidenceCodes} publicView={!administrative}/>} {!correlation&&context?.otherBssids? <StatusBadge tone={context.differentConfiguration?'warning':'neutral'}>{context.differentConfiguration?'Configurações distintas':'Múltiplos APs'}</StatusBadge>:null}{correlation&&!administrative&&<CorrelationTag context={correlation} protection={assessment} compact/>}<InfoDisclosure label="Informações da proteção Wi-Fi"><WifiProtectionCell assessment={assessment} status={status} evidenceCodes={evidenceCodes} administrative={administrative} context={context} correlation={correlation}/></InfoDisclosure></div>;
  return <div className="grid gap-1"><div><WifiProtectionTag assessment={assessment}/></div>
    {assessment.state==='INCONCLUSIVE'&&<span className="etd-caption">{assessment.explanation}</span>}
    {correlation&&!administrative?<><CorrelationTag context={correlation} protection={assessment}/><span className="etd-caption">SVM: resultado experimental restrito ao administrador.</span></>:<span className="etd-caption">Identidade não verificada pela configuração</span>}
    {!correlation && !!context?.otherBssids && <div><StatusBadge tone={context.differentConfiguration?'warning':'neutral'}>{context.differentConfiguration?'Mesmo nome: configurações distintas':'Mesmo nome: múltiplos APs'}</StatusBadge><p className="etd-caption">{context.otherBssids} outro(s) BSSID(s) na página. Confirme a origem; pode ser legítimo.</p></div>}
    {hasOfficial && <div><span className="etd-caption">Análise oficial: </span><StateTag status={status} evidenceCodes={evidenceCodes} publicView={!administrative}/></div>}
  </div>;
}
