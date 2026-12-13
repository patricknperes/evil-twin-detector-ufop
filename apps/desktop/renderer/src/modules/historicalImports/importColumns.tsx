import type { Column } from '../../ui/design-system/tables';
import type { HistoricalImportJob, ImportResult } from '@etd/contracts';
import { RowViewAction } from '../../ui/design-system/overlays';
import { StateTag } from '../../ui/components/StateTag/StateTag';
import { dateTime } from '../../shared/utils/formatters';
import { MonitoringText as TableText } from '../../ui/design-system/monitoring';
export const importRows = (jobs: HistoricalImportJob[]) => jobs.map(job=>({id:job.import_id, filename:job.original_filename,
  date:dateTime(job.created_at_utc), status:job.status, progress:`${job.processed_count}/${job.source_rows}`}));
type JobRow = ReturnType<typeof importRows>[number];
export const importColumns = (open:(id:string)=>void,busy=false):Column<JobRow>[]=>[
  {key:'filename',label:'Arquivo',render:row=><TableText value={row.filename}/>},
  {key:'date',label:'Criado (local)',render:row=>row.date},
  {key:'status',label:'Estado',render:row=><StateTag status={row.status}/>},
  {key:'progress',label:'Processados',render:row=>row.progress},
  {key:'action',label:'Ação',render:row=><RowViewAction disabled={busy} context={`Detalhes de ${row.filename}`} onSelect={()=>open(row.id)}/>},
];
export const resultRows = (rows:ImportResult[])=>rows.map(row=>({id:row.source_line, date:row.captured_at_utc||'—',
  ssid:row.ssid||'—', bssid:row.bssid?`${row.bssid.slice(0,8)}:**:**:**`:'—', status:row.status,
  reason:row.reason_code||row.evidence_codes.join(', ')||'—', score:row.score===null?'—':row.score.toFixed(4)}));
type ResultRow=ReturnType<typeof resultRows>[number];
export const resultColumns:Column<ResultRow>[]=[
  {key:'id',label:'Linha',render:row=>row.id},
  {key:'date',label:'Data (UTC)',render:row=><TableText value={row.date}/>},
  {key:'ssid',label:'SSID',render:row=><TableText value={row.ssid}/>},
  {key:'bssid',label:'BSSID (mascarado)',technical:true,render:row=>row.bssid},
  {key:'status',label:'Resultado',render:row=><StateTag status={row.status}/>},
  {key:'reason',label:'Evidência / razão',render:row=><TableText value={row.reason}/>},
  {key:'score',label:'Escore',technical:true,render:row=>row.score},
];
