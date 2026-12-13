/** Deterministic assessment of advertised Wi-Fi configuration, not identity,
 * a probability of attack, or a scientific model result. Uses only fields
 * available to both roles. No data or authorization changes. */
export type ProtectionInput = {
  security_protocol: string | null;
  authentication_type: string | null;
  cipher: string | null;
  is_cached: boolean | null;
};
export type ProtectionAssessment = {
  state: 'PROTECTED' | 'OPEN' | 'LEGACY' | 'ENHANCED_OPEN' | 'TRANSITION' | 'INCONCLUSIVE';
  label: string;
  explanation: string;
};
const knownCiphers = new Set(['CCMP', 'CCMP-256', 'GCMP-128', 'GCMP-256', 'GCMP']);
const weakCiphers = new Set(['TKIP', 'WEP', 'WEP40', 'WEP104', 'WEP-40', 'WEP-104']);
const normalize = (v: string | null) => typeof v === 'string' ? v.trim().toUpperCase() : '';
const inconclusive = (explanation: string): ProtectionAssessment => ({state:'INCONCLUSIVE',label:'Segurança inconclusiva',explanation});
export const PROTECTION_SCOPE = 'Avaliação por regras da configuração Wi-Fi observada, não da identidade do AP. Criptografia não garante segurança nem descarta Evil Twin. A ausência de indícios não comprova segurança; divergências e anomalias não confirmam ataques. A análise oficial do modelo requer aprovação científica.';
export function assessWifiProtection(o: ProtectionInput): ProtectionAssessment {
  const p=normalize(o.security_protocol), a=normalize(o.authentication_type), c=normalize(o.cipher);
  const suites=c.split('+').map(s=>s.trim());
  if(o.is_cached===true) return inconclusive('Possível cache: faça uma nova varredura para atualizar a configuração observada.');
  if(p==='OPEN') {
    if((a && a!=='OPEN' && a!=='NONE') || (c && c!=='NONE' && c!=='OPEN')) return inconclusive('Protocolo aberto com autenticação ou cifra contraditória.');
    return {state:'OPEN',label:'Atenção: rede aberta',explanation:'Sem criptografia Wi-Fi indicada. Evite dados sensíveis e confirme a origem da rede.'};
  }
  if(p==='WEP'||p==='WPA_LEGACY'||p==='WPA'||p==='WPA1'||suites.some(s=>weakCiphers.has(s))) {
    return {state:'LEGACY',label:'Atenção: proteção obsoleta',explanation:'Protocolo ou cifra antiga identificada; evite usar a rede para dados sensíveis.'};
  }
  if(!c || !suites.every(s=>knownCiphers.has(s))) return inconclusive('Cifra ausente, desconhecida ou não reconhecida pelas regras.');
  if(p==='OWE' && a==='OWE') return {state:'ENHANCED_OPEN',label:'Criptografia sem autenticação',explanation:'OWE indica criptografia do enlace sem autenticação da identidade do AP. Confirme a origem antes de conectar.'};
  if(p==='WPA2/WPA3' && a==='SAE') return {state:'TRANSITION',label:'Atenção: modo de transição',explanation:'WPA2/WPA3 com cifra reconhecida; pode aceitar modos diferentes de autenticação. A identidade do AP não foi verificada.'};
  if((p==='WPA2' && (a==='PSK'||a==='802.1X')) || (p==='WPA3' && (a==='SAE'||a==='802.1X'))) {
    return {state:'PROTECTED',label:'Proteção Wi-Fi identificada',explanation:`${p} com autenticação ${a} e cifra ${c} reportadas. Isso não comprova legitimidade ou ausência de ataques.`};
  }
  return inconclusive('Protocolo e autenticação ausentes, incompatíveis ou não reconhecidos pelas regras.');
}
