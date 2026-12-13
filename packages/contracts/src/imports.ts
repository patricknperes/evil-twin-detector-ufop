/** Administrative historical analyses; never used as training examples. */
export type ImportStatus = 'STAGED' | 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
export type ImportResultStatus = 'INVALID'|'SEM_ANOMALIA'|'SUSPEITA'|'CONTEXTO_INSUFICIENTE'|'ERRO';
export type ImportSourceField = 'ssid'|'bssid'|'captured_at_utc'|'platform'|'interface_id'|
 'signal_dbm'|'channel'|'frequency_mhz'|'security_protocol'|'authentication_type'|'cipher';
export interface HistoricalImportJob {
 import_id:string;actor_user_id:string;created_at_utc:string;started_at_utc:string|null;
 finished_at_utc:string|null;original_filename:string;format:'CSV'|'JSON';file_sha256:string;
 file_bytes:number;column_names:string[];source_rows:number;field_mapping:Partial<Record<ImportSourceField,string>>;
 status:ImportStatus;reference_id:string|null;model_version:string|null;artifact_sha256:string|null;
 feature_schema_version:string|null;processed_count:number;invalid_count:number;normal_count:number;
 suspicious_count:number;inconclusive_count:number;error_count:number;cancel_requested:boolean;error_code:string|null;
}
export interface ImportUpload extends HistoricalImportJob {preview:{columns:string[];row_count:number}}
export interface ImportResult {import_id:string;source_line:number;captured_at_utc:string|null;ssid:string|null;
 bssid:string|null;status:ImportResultStatus;reason_code:string|null;eligibility:string|null;
 score:number|null;threshold:number|null;reference_id:string|null;model_version:string|null;
 artifact_sha256:string|null;evidence_codes:string[];processing_ms:number|null;
 feature_duration_ms:number|null;inference_duration_ms:number|null}
export interface ImportPage<T>{items:T[];total:number;limit:number;offset:number}
export interface ImportReport {format:'CSV'|'PDF';content_type:string;content_base64:string;sha256:string}
export interface HistoricalImportActions {
 upload():Promise<ImportUpload|null>;
 list(input:{limit:number;offset:number}):Promise<ImportPage<HistoricalImportJob>>;
 details(input:{import_id:string}):Promise<HistoricalImportJob>;
 start(input:{import_id:string;field_mapping:Partial<Record<ImportSourceField,string>>;
  reference_id:string;model_version:string}):Promise<HistoricalImportJob>;
 cancel(input:{import_id:string}):Promise<HistoricalImportJob>;
 results(input:{import_id:string;limit:number;offset:number;status?:ImportResultStatus}):Promise<ImportPage<ImportResult>>;
 export(input:{import_id:string;format:'CSV'|'PDF';status?:ImportResultStatus}):Promise<{saved:boolean}>;
}
