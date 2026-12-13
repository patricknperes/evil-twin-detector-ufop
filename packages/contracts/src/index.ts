/** JSON-facing contracts. Wire keys deliberately retain snake_case across runtimes. */
export type Platform = 'WINDOWS' | 'LINUX' | 'ANDROID';
export type ScanStatus = 'PENDING' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
export type DetectionStatus = 'SEM_ANOMALIA' | 'SUSPEITA' | 'CONTEXTO_INSUFICIENTE' | 'ERRO';
export type EligibilityStatus =
  | 'ELIGIBLE'
  | 'INSUFFICIENT_CONTEXT'
  | 'INCOMPATIBLE_SCHEMA'
  | 'MISSING_REQUIRED_FEATURE'
  | 'COLLECTION_ERROR';
export type UserRole = 'USER' | 'MASTER_ADMIN';
export type HistoricalImportStatus = 'PENDING' | 'VALIDATING' | 'PROCESSING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
export type ReportFormat = 'CSV' | 'PDF';
export type ResultOrigin = 'LIVE_SCAN' | 'HISTORICAL_IMPORT' | 'SCIENTIFIC_EVALUATION';
export type ImplementationState = 'IMPLEMENTADO_NAO_VALIDADO' | 'VALIDADO' | 'BLOQUEADO' | 'INCOMPLETO';
export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export interface WifiObservation {
  observation_id: string;
  scan_id: string;
  captured_at_utc: string;
  platform: Platform;
  collector_version: string;
  interface_id: string;
  ssid: string | null;
  bssid: string | null;
  signal_dbm: number | null;
  channel: number | null;
  frequency_mhz: number | null;
  security_protocol: string | null;
  authentication_type: string | null;
  cipher: string | null;
  is_connected: boolean | null;
  raw_metadata: Record<string, JsonValue>;
  /** Unavailable field name -> machine-readable reason; null is never treated as zero. */
  availability_flags: Record<string, string>;
  quality_flags: string[];
  /** Distinguishes an active scan from OS-cached results when supported. */
  is_cached: boolean | null;
}

export interface ScanSession {
  scan_id: string;
  platform: Platform;
  interface_id: string;
  requested_at_utc: string;
  finished_at_utc: string | null;
  status: ScanStatus;
  source: 'MANUAL' | 'PERIODIC';
  error_code: string | null;
  duration_ms: number | null;
}

export interface TrustedReference {
  reference_id: string;
  version: string;
  context_id: string;
  ssid: string;
  allowed_bssids: string[];
  expected_security: string[];
  approved_by: string;
  approved_at_utc: string;
  frozen: boolean;
}

export interface FeatureVector {
  observation_id: string;
  reference_id: string;
  feature_schema_version: string;
  eligibility: EligibilityStatus;
  /** A null value always requires a corresponding reason in missing_reasons. */
  values: Record<string, number | null>;
  missing_reasons: Record<string, string>;
}

export interface ModelManifest {
  model_id: string;
  model_version: string;
  algorithm: string;
  feature_schema_version: string;
  dataset_manifest_ids: string[];
  split_plan_sha256: string;
  model_sha256: string;
  scaler_sha256: string | null;
  threshold: number;
  greater_score_means_more_anomalous: true;
  created_at_utc: string;
  runtime_compatibility: Record<Platform, string>;
}

export interface DetectionResult {
  analysis_id: string;
  observation_id: string;
  reference_id: string | null;
  analyzed_at_utc: string;
  origin: ResultOrigin;
  status: DetectionStatus;
  eligibility: EligibilityStatus;
  anomaly_score: number | null;
  threshold: number | null;
  model_id: string | null;
  model_version: string | null;
  artifact_sha256: string | null;
  feature_values: Record<string, number | null>;
  evidence_codes: string[];
  explanation: string;
  processing_ms: number | null;
}

export interface HistoricalImport {
  import_id: string;
  submitted_by_user_id: string;
  submitted_at_utc: string;
  status: HistoricalImportStatus;
  original_filename: string;
  file_sha256: string;
  format: 'CSV' | 'JSON';
  field_mapping: Record<string, string>;
  model_id: string | null;
  model_version: string | null;
  processed_count: number;
  rejected_count: number;
  error_code: string | null;
}

export interface Report {
  report_id: string;
  requested_by_user_id: string;
  generated_at_utc: string;
  format: ReportFormat;
  filters: Record<string, JsonValue>;
  source: string;
  model_version: string | null;
  content_sha256: string;
}

export interface AuditEvent {
  event_id: string;
  occurred_at_utc: string;
  actor_user_id: string | null;
  action: string;
  target_id: string | null;
  permitted: boolean;
  reason_code: string | null;
}

export type { AuthMode, AuthStatus, AuthOutcome, AuthActions } from './auth.js';
export type { AdminActions, AdminMe, AdminUser, AdminUsers, GlobalSetting, ModelCatalogItem, AdminAuditItem, MfaEnrollment } from './admin.js';
export { parseAuthCallback } from './auth-redirect.js';
export type { PendingAuthFlow } from './auth-redirect.js';

export { normalizeMfaQr } from './admin-qr.js';
export * from './imports.js';
export type { EvidenceDescriptor, AnalysisEvidence, AlertPolicy, AlertEvent, AlertPage,
  ScanPerformance, PerformancePage, ObservabilityOverview, OperationalReportQuery, ReportOutcome } from './observability.js';
