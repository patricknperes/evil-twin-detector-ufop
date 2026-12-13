import { assessWifiProtection, type ProtectionInput } from './wifiProtection';

/** Context only, using observations returned to the active profile. No score,
 * identity verdict, raw identifier output or claim of complete scan coverage. */
export type ContextObservation = ProtectionInput & {
  observation_id:string; scan_id:string; interface_id:string; ssid:string|null;
  bssid:string|null; captured_at_utc:string; quality_flags:readonly string[];
};
export type PeerContext = {otherBssids:number;differentConfiguration:boolean};
const mac=(value:string|null)=>value && /^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i.test(value) && value!=='00:00:00:00:00:00' && !(parseInt(value.slice(0,2),16)&1) ? value.toLowerCase():null;
const known=(o:ContextObservation)=>o.is_cached===false && o.quality_flags.length===0 && Boolean(o.ssid?.trim() && mac(o.bssid));
const normal=(value:string|null)=>value?.trim().toUpperCase() || '';
const config=(o:ContextObservation)=>{
  if(assessWifiProtection(o).state==='INCONCLUSIVE')return null;
  const p=normal(o.security_protocol), a=normal(o.authentication_type), c=normal(o.cipher);
  const protocol=['WPA','WPA1','WPA_LEGACY'].includes(p)?'WPA_LEGACY':(['OPEN','WEP','WPA2','WPA3','WPA2/WPA3','OWE'].includes(p)?p:'');
  const auth=['OPEN','NONE'].includes(a)?'OPEN':(['PSK','SAE','802.1X','OWE'].includes(a)?a:'');
  const suites=c.split('+').map(v=>v.trim());
  const cipher=suites.every(v=>['CCMP','CCMP-256','GCMP','GCMP-128','GCMP-256','TKIP','WEP','WEP40','WEP104','WEP-40','WEP-104','NONE','OPEN'].includes(v)) ? [...new Set(suites.map(v=>v==='OPEN'?'NONE':v==='GCMP'?'GCMP-128':v==='WEP40'?'WEP-40':v==='WEP104'?'WEP-104':v))].sort().join('+'):'';
  return protocol||auth||cipher?{protocol,auth,cipher}:null;
};
function differences(a:ContextObservation,b:ContextObservation):string[]{
  const x=config(a),y=config(b);
  if(!x||!y)return [];
  const changed:string[]=[];
  if(x.protocol&&y.protocol&&x.protocol!==y.protocol)changed.push('Protocolo');
  if(x.auth&&y.auth&&x.auth!==y.auth)changed.push('Autenticação');
  if(x.cipher&&y.cipher&&x.cipher!==y.cipher)changed.push('Cifra');
  return changed;
}
export function peerContext(o:ContextObservation, visible:readonly ContextObservation[]):PeerContext{
  if(!known(o))return {otherBssids:0,differentConfiguration:false};
  const peers=visible.filter(p=>p.observation_id!==o.observation_id && known(p) && p.scan_id===o.scan_id && p.interface_id===o.interface_id && p.ssid===o.ssid && mac(p.bssid)!==mac(o.bssid));
  return {otherBssids:new Set(peers.map(p=>mac(p.bssid))).size,differentConfiguration:peers.some(p=>differences(o,p).length>0)};
}
/** Compare only the most recent earlier usable observation of the exact pair,
 * from the same adapter and a different scan; never compare a future record. */
export function historicalContext(o:ContextObservation, history:readonly ContextObservation[]):{previousAt:string;changed:string[]}|null{
  if(!known(o)||!config(o))return null;
  const time=Date.parse(o.captured_at_utc);
  if(!Number.isFinite(time))return null;
  const previous=history.filter(p=>p.observation_id!==o.observation_id && known(p) && config(p) && p.interface_id===o.interface_id && p.scan_id!==o.scan_id && p.ssid===o.ssid && mac(p.bssid)===mac(o.bssid) && Date.parse(p.captured_at_utc)<time)
    .sort((a,b)=>Date.parse(b.captured_at_utc)-Date.parse(a.captured_at_utc))[0];
  return previous?{previousAt:previous.captured_at_utc,changed:differences(o,previous)}:null;
}
export const CONTEXT_SCOPE='A comparação de SSIDs considera apenas as observações exibidas da mesma varredura e do mesmo adaptador, sem cache indicado e sem sinalizações de qualidade. Múltiplos APs podem ser legítimos; não encontrar divergências não comprova segurança.';
export const IDENTITY_GUIDANCE='Confirme o nome e a origem da rede com o responsável. Em caso de dúvida, não conecte nem informe credenciais; prefira uma rede conhecida.';
