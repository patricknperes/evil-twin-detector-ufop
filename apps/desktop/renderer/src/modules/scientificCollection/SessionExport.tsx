import type { ScientificSession } from '../../../../electron/scientific-ipc';
import { FileDown, ArrowRight } from 'lucide-react';
import type { Purpose } from '../laboratory/flow';
import { Button } from '../../ui/design-system/actions';
import { StatusBadge } from '../../ui/design-system/feedback';
import { MonitoringNotice as Notice } from '../../ui/design-system/monitoring';
type Receipt = Awaited<ReturnType<typeof window.etd.science.exportSession>>;
export function canExportSession(s: ScientificSession, receipt?: Receipt) {
  return s.status === 'FINISHED' && (!s.export_state || s.export_state.status === 'NOT_EXPORTED') && !receipt && s.source_state === 'UNCHANGED' && s.progress.target_observations > 0 && s.progress.multiple_match_scans === 0;
}
export function SessionExport({session:s,receipt,busy,stale,onExport,onUseSession}: {session:ScientificSession;receipt?:Receipt;busy:boolean;stale:boolean;onExport:()=>void;onUseSession?:(digest:string,purpose:Purpose)=>void}) {
  const state=s.export_state;
  const verified=state?.status==='EXPORTED'?state:undefined;
  const recent=(!state||state.status==='NOT_EXPORTED')?receipt:undefined;
  const saved=verified??recent;
  return <section className="etd-export" aria-label="Exportação privada da sessão">
    <div className="etd-import-status"><h4>Exportação científica</h4><StatusBadge tone={saved&&!stale?'success':state?.status==='INVALID'||state?.status==='KEY_MISMATCH'?'danger':'neutral'}>{stale?'Consulta indisponível':verified?'Verificada':recent?'Realizada':state?.status==='KEY_REQUIRED'?'Chave necessária':state?.status==='KEY_MISMATCH'?'Chave incompatível':state?.status==='INVALID'?'Inválida':'Não exportada'}</StatusBadge></div>
    <p className="etd-monitor-hint">JSONL pseudonimizado e relatório privado de qualidade. A exportação não aprova normalidade, dataset ou treinamento.</p>
    {saved&&<>
      <Notice kind={stale?'warning':'success'}>{stale?'Último resultado conhecido; verificação atual indisponível.':verified?'Exportação existente verificada (SHA-256 e HMAC).':'Exportação privada realizada; consulte o histórico para verificar novamente.'}</Notice>
      <p className="break-all">ID pseudônimo da exportação: <code>{saved.experimental_session_digest}</code></p>
      {(saved.session_purpose === 'PILOT' || saved.session_purpose === 'LEGACY_UNCLASSIFIED') && <Notice kind="warning">Exportação piloto ou legada: excluída da montagem científica.</Notice>}
      <details className="etd-import-details"><summary>Arquivos e integridade</summary><dl className="etd-monitor-details"><dt>JSONL privado</dt><dd className="etd-technical">{saved.file_path}</dd><dt>Relatório de qualidade</dt><dd className="etd-technical">{saved.report_path}</dd><dt>Registros</dt><dd>{saved.records}</dd><dt>SHA-256</dt><dd className="etd-technical">{saved.sha256}</dd></dl></details>
    </>}
    {state?.status==='KEY_REQUIRED'&&<Notice kind="warning">Chave privada necessária para consultar ou exportar esta sessão.</Notice>}
    {state?.status==='KEY_MISMATCH'&&<Notice kind="error">Chave diferente da original do perfil. Não gere uma nova chave.</Notice>}
    {state?.status==='INVALID'&&<Notice kind="error">Exportação ou armazenamento inválido. Preserve os arquivos para auditoria.</Notice>}
    {s.source_state==='CHANGED_OR_REMOVED'&&<Notice kind="error">Os dados de origem mudaram ou foram removidos. O resumo de encerramento foi preservado, mas não garante disponibilidade para exportação.</Notice>}
    {!saved&&(!state||state.status==='NOT_EXPORTED')&&<p className="etd-monitor-hint">{s.status!=='FINISHED'?'Somente sessões encerradas podem ser exportadas.':s.source_state!=='UNCHANGED'?'A origem deve permanecer inalterada.':s.progress.target_observations<=0?'Nenhuma observação do AP alvo disponível.':s.progress.multiple_match_scans>0?'Há varreduras com múltiplas correspondências.':'A exportação requer a chave privada original e não sobrescreve arquivos.'}</p>}
    {onUseSession&&verified&&s.status==='FINISHED'&&verified.records>0&&verified.session_purpose===s.purpose&&(verified.session_purpose==='NORMAL_CAMPAIGN'||verified.session_purpose==='CONTROLLED_LAB')&&<Button variant="secondary" disabled={busy||stale} icon={<ArrowRight size={20} aria-hidden="true"/>} onClick={()=>{if(!busy&&!stale&&(verified.session_purpose==='NORMAL_CAMPAIGN'||verified.session_purpose==='CONTROLLED_LAB'))onUseSession(verified.experimental_session_digest,verified.session_purpose);}}>Usar no dataset</Button>}
    {canExportSession(s,receipt)&&<Button variant="secondary" icon={<FileDown size={20} aria-hidden="true"/>} disabled={busy||stale} onClick={onExport}>Exportar JSONL privado</Button>}
  </section>;
}
