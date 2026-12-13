export interface EvidenceDescriptor {
  code: string;
  title: string;
  detail: string;
  kind: 'OBSERVAVEL' | 'CONTEXTO' | 'QUALIDADE' | 'ELEGIBILIDADE' | 'ERRO';
}
export interface AnalysisEvidence {
  analysis_id: string;
  evidence: EvidenceDescriptor[];
  explanation_scope: 'OBSERVATIONAL_NOT_CAUSAL';
  feature_duration_ms: number | null;
  inference_duration_ms: number | null;
  processing_duration_ms: number | null;
}
export interface AlertPolicy { enabled: boolean; cooldown_seconds: number; channel: 'IN_APP' }
export interface AlertEvent {
  alert_id: string;
  analysis_id: string;
  observation_id: string;
  created_at_utc: string;
  state: 'NEW' | 'ACKNOWLEDGED' | 'DISMISSED';
  acknowledged_at_utc: string | null;
  model_version: string | null;
  reference_id: string | null;
  evidence: EvidenceDescriptor[];
  message: string;
}
export interface AlertPage {
  items: AlertEvent[];
  total: number;
  unread: number;
  limit: number;
  offset: number;
}
export interface ScanPerformance {
  scan_id: string;
  platform: 'WINDOWS' | 'LINUX';
  requested_at_utc: string;
  scan_duration_ms: number | null;
  normalize_duration_ms: number | null;
  persistence_duration_ms: number | null;
  analysis_duration_ms: number | null;
  end_to_end_ms: number | null;
  process_cpu_delta_ms: number | null;
  memory_rss_bytes: number | null;
  memory_reason_code: string | null;
  observation_count: number;
  eligible_count: number | null;
}
export interface PerformancePage { items: ScanPerformance[]; total: number; limit: number; offset: number }
export interface ObservabilityOverview {
  scan_count: number;
  observation_count: number;
  analysis_count: number;
  eligible_count: number;
  suspicious_count: number;
  inconclusive_count: number;
  alert_count: number;
  unread_alerts: number;
  instrumented_scans: number;
  mean_end_to_end_ms: number | null;
  mean_inference_ms: number | null;
  coverage_ratio: number | null;
  historical_import_jobs: number | null;
  limitations: string[];
}
export interface OperationalReportQuery {
  source: 'SCANS' | 'NETWORKS' | 'ANALYSES' | 'SCIENTIFIC';
  format: 'CSV' | 'PDF';
  date_from?: string;
  date_to?: string;
  status?: string;
  mask_identifiers: boolean;
  confirm_unmasked: boolean;
}
export interface ReportOutcome { saved: boolean; total_records?: number; sha256?: string }
