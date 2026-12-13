import { LockKeyhole, Fingerprint, Network, History, Activity, RadioTower } from 'lucide-react';
import { EvidenceIndicators,type EvidenceIndicator } from '../../design-system/EvidenceIndicators';
import type { Correlation } from '../../../../../electron/correlation-ipc';
import type { ProtectionAssessment } from '../../../shared/utils/wifiProtection';
import type { PeerContext } from '../../../shared/utils/wifiContext';
import { CHANGE_LABELS } from '../../../shared/utils/r13Decision';
export function networkEvidence(protection:ProtectionAssessment, context?:Correlation|null, peers?:PeerContext):EvidenceIndicator[]{
 const c=context?.quality==='COMPARABLE'?context:null;
 const changes=c?.historical_changes??[];
 const peersConflict=c?c.peer_config_conflicts>0:!!peers?.differentConfiguration;
 const peerCount=c?.peer_bssids??peers?.otherBssids??0;
 const complete=Boolean(c?.scope_complete);
 const historical=Boolean(c&&c.comparable_ap_scans>0);
 const radio=Boolean(c&&c.rssi_samples>=5);
 const technical=c?.technical_comparison;
 const pmf=c?.pmf;
 const scope='Isso não confirma um ataque nem autentica a origem da rede.';
 return [
 {id:'protection',illustration:'protection',icon:LockKeyhole,title:'Proteção Wi-Fi',status:protection.label,description:protection.explanation,tone:protection.state==='PROTECTED'?'info':protection.state==='INCONCLUSIVE'?'neutral':'warning'},
 {id:'identity',illustration:'identity',icon:Fingerprint,title:'Identidade do ponto de acesso',status:'Origem não verificada',description:'Identificadores anunciados não autenticam o AP. Confirme a origem com o responsável pela rede.',tone:'neutral'},
 {id:'peers',illustration:'peers',icon:Network,title:'Pontos de acesso com o mesmo nome',status:peersConflict?'Configurações divergentes':complete?'Sem divergência registrada':'Contexto parcial ou indisponível',description:`${peerCount} outro(s) BSSID(s) comparáveis ${c?'no contexto da varredura':'nos registros disponíveis'}. Múltiplos APs podem ser legítimos. ${!complete?'O contexto não é completo. ':''}${scope}`,tone:peersConflict?'warning':complete?'info':'neutral'},
 {id:'history',illustration:'history',icon:History,title:'Comportamento histórico',status:changes.length?'Alterações observadas':historical&&complete?'Sem alteração registrada':'Dados insuficientes',description:changes.length?`Alterações: ${changes.map(v=>CHANGE_LABELS[v]).join(', ')}. ${scope}`:historical?`${c!.comparable_ap_scans} varredura(s) anteriores do AP comparáveis. ${scope}`:'Não há histórico comparável suficiente.',tone:changes.length?'warning':historical&&complete?'info':'neutral'},
 {id:'signal',illustration:'signal',icon:Activity,title:'Comportamento do sinal',status:radio?'Histórico disponível':'Dados insuficientes',description:radio?`${c!.rssi_samples} varreduras comparáveis na mesma frequência. Variações podem decorrer do ambiente. Não foi aplicada uma classificação de ataque por RSSI.`:'São necessárias pelo menos cinco observações históricas comparáveis para o resumo do sinal.',tone:radio?'info':'neutral'},
 {id:'technical',illustration:'technical',icon:RadioTower,title:'Perfil técnico',status:technical==='DIFFERENT'?'Diferença observada':technical==='MATCH'?'Campos comparáveis consistentes':'Sem comparação disponível',description:`${pmf&&pmf!=='UNAVAILABLE'?`PMF anunciado: ${pmf==='REQUIRED'?'exigido':pmf==='CAPABLE'?'suportado':'não anunciado como suportado'}. `:''}${scope}`,tone:technical==='DIFFERENT'?'warning':technical==='MATCH'?'info':'neutral'},
 ];
}
export function NetworkEvidenceIndicators({protection,context,peers}:{protection:ProtectionAssessment;context?:Correlation|null;peers?:PeerContext}){return <EvidenceIndicators items={networkEvidence(protection,context,peers)}/>;}
