import type { Correlation } from './correlation-ipc';
import type { ReferenceComparison, ReferenceMonitorInput, ReferenceMonitorSnapshot } from './reference-ipc';
/** Minimum documented renderer API; no general-purpose HTTP or shell access. */
import { contextBridge, ipcRenderer } from 'electron';
import type { ExperimentalActions, CandidateMonitorActions } from './experimental-ipc';
import type { ScientificActions } from './scientific-ipc';
import type { DetectionResult, ScanSession, TrustedReference, WifiObservation, AuthActions, AdminActions, HistoricalImportActions, AnalysisEvidence, AlertEvent, AlertPage, AlertPolicy, PerformancePage, ObservabilityOverview, OperationalReportQuery, ReportOutcome } from '@etd/contracts';

export interface RuntimeStatus {
  service_version: string;
  api_version: 1;
  database: 'ready';
  schema_revision: string;
  scans_total: number;
  observations_total: number;
  scanner_available: boolean;
  model_available: boolean;
}
export interface Page<T> {
  items: T[];
  total: number;
  limit: number;
  offset: number;
}
export interface WifiInterface {
  interface_id: string;
  description: string;
  state: string;
  radio_enabled: boolean | null;
}
export interface PeriodicSettings {
  enabled: boolean;
  interface_id: string | null;
  interval_seconds: number;
}
export interface ScannerState {
  platform: 'WINDOWS' | 'LINUX';
  service_available: boolean;
  active_scan_id: string | null;
  active_interface_id: string | null;
  collector_status: string;
  collector_reason_code: string | null;
  permissions_status: string;
  permissions_reason_code: string | null;
  last_scan_id: string | null;
  periodic: PeriodicSettings;
}
export interface ModelState {
  available: boolean;
  reason_code: string | null;
  model_id: string | null;
  model_version: string | null;
  feature_schema_version: string | null;
  artifact_sha256: string | null;
  threshold: number | null;
}
export interface AnalysisRunSummary {
  scan_id: string;
  recorded: number;
  skipped_existing: number;
  model_state: ModelState;
}
export interface DashboardSummary {
  scans_total: number;
  observations_total: number;
  analyses_total: number;
  suspicion_total: number;
  inconclusive_total: number;
  completed_scans: number;
  failed_scans: number;
  last_scan: ScanSession | null;
}
export interface NetworkItem {
  observation: WifiObservation;
  latest_analysis: DetectionResult | null;
  correlation?: Correlation | null;
}
export interface NetworkDetails {
  observation: WifiObservation;
  analyses: DetectionResult[];
  matching_observations: WifiObservation[];
  correlation?: Correlation | null;
}
export interface DesktopPreferences {
  refresh_seconds: number;
  mask_bssid: boolean;
  manual_retention_days: number;
}
export interface PurgeResult {
  deleted_scans: number;
  deleted_observations: number;
  deleted_analyses: number;
  cutoff_utc: string;
}
export interface FilterBase {
  limit: number;
  offset: number;
  status?: string;
  date_from?: string;
  date_to?: string;
}
export interface NetworkFilters extends FilterBase {
  query?: string;
  security?: string;
  scan_id?: string;
}
export interface AnalysisFilters extends FilterBase {
  query?: string;
  scan_id?: string;
}
export interface Diagnostics {
  collector: ScannerState;
  model: ModelState;
  inference: string;
}

export type LabOperation = 'assemble'|'train'|'evaluate-normal'|'evaluate-labeled'|'parity'|'prepare-release'|'pin';
export type LabJobInput = {operation:LabOperation; dataset_id?:string; release_id?:string; profile?:'radio_core_v1'|'radio_frequency_v1'; target_far?:number; session_ids?:string[]; dataset_purpose?:'NORMAL_CAMPAIGN'|'CONTROLLED_LAB'; confirm:true};
export type LabJob = {id:string; operation:LabOperation; dataset_id:string|null; release_id:string|null; status:'QUEUED'|'RUNNING'|'SUCCEEDED'|'FAILED'|'INTERRUPTED'; created_at:string; finished_at:string|null; error:string|null; result:Record<string,unknown>|null};
export type LabSnapshot = {enabled:boolean;workspace:string|null;jobs:LabJob[]};
export interface ReferenceEntry {
  reference: TrustedReference;
  status: 'ACTIVE'|'REVOKED'|'SUPERSEDED'|'UNVERIFIED';
}
export interface ReferenceApprovalInput {
  interface_id:string; ssid:string; allowed_bssids:string[]; expected_security:string[];
  confirmation:'APPROVE_VERIFIED_LOCAL_APS';
}
export interface ReferenceManagementActions {
  monitorLatest?:(input:ReferenceMonitorInput)=>Promise<ReferenceMonitorSnapshot|null>;
  exportMonitorSnapshot?:(input:{scan_id:string})=>Promise<{saved:boolean}>;
  compare?:(input:{observation_id:string})=>Promise<ReferenceComparison>;
  list:(input:{limit:number;offset:number})=>Promise<Page<ReferenceEntry>>;
  approve:(input:ReferenceApprovalInput)=>Promise<ReferenceEntry>;
  revoke:(input:{reference_id:string;confirmation:'REVOKE_REFERENCE'})=>Promise<ReferenceEntry>;
}
export interface DesktopBridge {
  readonly academicEvaluation?: boolean;
  references?: ReferenceManagementActions;
  labList:()=>Promise<LabSnapshot>;
  labStart:(input:LabJobInput)=>Promise<{id:string}>;
  science: ScientificActions;
  experimental: ExperimentalActions;
  observabilityOverview: () => Promise<ObservabilityOverview>;
  observabilityPerformance: (filters: {limit:number;offset:number;platform?:'WINDOWS'|'LINUX'}) => Promise<PerformancePage>;
  analysisEvidence: (input:{analysis_id:string}) => Promise<AnalysisEvidence>;
  observabilityAlerts: (filters:{limit:number;offset:number;state?:'NEW'|'ACKNOWLEDGED'|'DISMISSED'}) => Promise<AlertPage>;
  alertPolicy: () => Promise<AlertPolicy>;
  saveAlertPolicy: (policy:AlertPolicy) => Promise<AlertPolicy>;
  handleAlert: (input:{alert_id:string;state:'ACKNOWLEDGED'|'DISMISSED'}) => Promise<AlertEvent>;
  exportReport: (input:OperationalReportQuery) => Promise<ReportOutcome>;
  auth: AuthActions;
  admin: AdminActions;
  imports: HistoricalImportActions;
  dashboard: () => Promise<DashboardSummary>;
  uiScans: (filters: FilterBase & {query?: string}) => Promise<Page<ScanSession>>;
  uiNetworks: (filters: NetworkFilters) => Promise<Page<NetworkItem>>;
  networkDetails: (options: { observation_id: string }) => Promise<NetworkDetails>;
  uiAnalyses: (filters: AnalysisFilters) => Promise<Page<DetectionResult>>;
  diagnostics: () => Promise<Diagnostics>;
  getPreferences: () => Promise<DesktopPreferences>;
  savePreferences: (settings: DesktopPreferences) => Promise<DesktopPreferences>;
  purgeHistory: (input: { confirm: true }) => Promise<PurgeResult>;
  runtimeStatus: () => Promise<RuntimeStatus>;
  wifiInterfaces: () => Promise<WifiInterface[]>;
  scannerStatus: () => Promise<ScannerState>;
  startScan: (options: { interface_id: string }) => Promise<ScanSession>;
  cancelScan: (options: { scan_id: string }) => Promise<{ accepted: true }>;
  getPeriodic: () => Promise<PeriodicSettings>;
  configurePeriodic: (settings: PeriodicSettings) => Promise<PeriodicSettings>;
  listScans: (options: { limit: number; offset: number }) => Promise<Page<ScanSession>>;
  listNetworks: (options: { limit: number; offset: number }) => Promise<Page<WifiObservation>>;
  modelState: () => Promise<ModelState>;
  analysisHistory: (options: { limit: number; offset: number; scan_id?: string }) => Promise<Page<DetectionResult>>;
  analysisDetails: (options: { analysis_id: string }) => Promise<DetectionResult>;
  referenceHistory: () => Promise<TrustedReference[]>;
  analyzeScan: (options: { scan_id: string }) => Promise<AnalysisRunSummary>;
}

const auth: AuthActions = Object.freeze<AuthActions>({
  status: () => ipcRenderer.invoke('etd:auth-status'),
  signIn: input => ipcRenderer.invoke('etd:auth-signin',input),
  signUp: input => ipcRenderer.invoke('etd:auth-signup',input),
  google: () => ipcRenderer.invoke('etd:auth-google'),
  resetPassword: input => ipcRenderer.invoke('etd:auth-reset',input),
  changePassword: input => ipcRenderer.invoke('etd:auth-change-password',input),
  signOut: () => ipcRenderer.invoke('etd:auth-signout'),
});

const admin: AdminActions = Object.freeze<AdminActions>({
  me:()=>ipcRenderer.invoke('etd:admin-me'),
  mfaFactors:()=>ipcRenderer.invoke('etd:mfa-factors'),
  mfaEnroll:()=>ipcRenderer.invoke('etd:mfa-enroll'),
  mfaVerify:input=>ipcRenderer.invoke('etd:mfa-verify',input),
  users:input=>ipcRenderer.invoke('etd:admin-users',input),
  changeRole:input=>ipcRenderer.invoke('etd:admin-change-role',input),
  settings:()=>ipcRenderer.invoke('etd:admin-settings'),
  saveSetting:input=>ipcRenderer.invoke('etd:admin-save-setting',input),
  models:()=>ipcRenderer.invoke('etd:admin-models'),
  registerModel:input=>ipcRenderer.invoke('etd:admin-register-model',input),
  changeModel:input=>ipcRenderer.invoke('etd:admin-change-model',input),
  audit:input=>ipcRenderer.invoke('etd:admin-audit',input),
});

const imports: HistoricalImportActions = Object.freeze<HistoricalImportActions>({
  upload:()=>ipcRenderer.invoke('etd:import-upload'),
  list:input=>ipcRenderer.invoke('etd:import-list',input),
  details:input=>ipcRenderer.invoke('etd:import-details',input),
  start:input=>ipcRenderer.invoke('etd:import-start',input),
  cancel:input=>ipcRenderer.invoke('etd:import-cancel',input),
  results:input=>ipcRenderer.invoke('etd:import-results',input),
  export:input=>ipcRenderer.invoke('etd:import-export',input),
});

const science: ScientificActions = Object.freeze<ScientificActions>({
  list: () => ipcRenderer.invoke('etd:science-list'),
  details: input => ipcRenderer.invoke('etd:science-details', input),
  createEnvironment: input => ipcRenderer.invoke('etd:science-create-environment', input),
  createAP: input => ipcRenderer.invoke('etd:science-create-ap', input),
  startSession: input => ipcRenderer.invoke('etd:science-start-session', input),
  exportSession: input => ipcRenderer.invoke('etd:science-export-session', input),
  closeSession: input => ipcRenderer.invoke('etd:science-close-session', input),
});

const experimental: ExperimentalActions = Object.freeze<ExperimentalActions>({
  candidateMonitor:Object.freeze<CandidateMonitorActions>({
    start:input=>ipcRenderer.invoke('etd:candidate-monitor-start',input),
    poll:input=>ipcRenderer.invoke('etd:candidate-monitor-poll',input),
    stop:input=>ipcRenderer.invoke('etd:candidate-monitor-stop',input),
  }),
  runtime: () => ipcRenderer.invoke('etd:experimental-runtime'),
  publication: () => ipcRenderer.invoke('etd:experimental-publication'),
  setPublication: input => ipcRenderer.invoke('etd:experimental-publication-set', input),
  status: () => ipcRenderer.invoke('etd:experimental-status'),
  load: () => ipcRenderer.invoke('etd:experimental-load'),
  analyze: input => ipcRenderer.invoke('etd:experimental-analyze', input),
  unload: () => ipcRenderer.invoke('etd:experimental-unload'),
  autoStatus: () => ipcRenderer.invoke('etd:experimental-auto-status'),
  setAuto: input => ipcRenderer.invoke('etd:experimental-auto-set', input),
  batch: input => ipcRenderer.invoke('etd:experimental-batch', input),
  history: input => ipcRenderer.invoke('etd:experimental-history', input),
  evidence: input => ipcRenderer.invoke('etd:experimental-evidence', input),
  evaluatePage: input => ipcRenderer.invoke('etd:candidate-evaluate-page', input),
  exportCorrelation: input => ipcRenderer.invoke('etd:experimental-correlation-export', input),
  exportHistory: input => ipcRenderer.invoke('etd:experimental-export-history', input),
});

const bridge: DesktopBridge = Object.freeze<DesktopBridge>({
  academicEvaluation: process.argv.includes('--etd-academic-evaluation'),
  science,
  experimental,
  labList:()=>ipcRenderer.invoke('etd:lab-list'),
  labStart:input=>ipcRenderer.invoke('etd:lab-start',input),
  observabilityOverview: () => ipcRenderer.invoke('etd:observability-overview'),
  observabilityPerformance: filters => ipcRenderer.invoke('etd:observability-performance',filters),
  analysisEvidence: input => ipcRenderer.invoke('etd:observability-evidence',input),
  observabilityAlerts: filters => ipcRenderer.invoke('etd:observability-alerts',filters),
  alertPolicy: () => ipcRenderer.invoke('etd:observability-alert-policy'),
  saveAlertPolicy: policy => ipcRenderer.invoke('etd:observability-save-policy',policy),
  handleAlert: input => ipcRenderer.invoke('etd:observability-handle-alert',input),
  exportReport: input => ipcRenderer.invoke('etd:report-export',input),
  imports,
  admin,
  auth,
  dashboard: () => ipcRenderer.invoke('etd:ui-dashboard'),
  uiScans: (filters) => ipcRenderer.invoke('etd:ui-scans', filters),
  uiNetworks: (filters) => ipcRenderer.invoke('etd:ui-networks', filters),
  networkDetails: (options) => ipcRenderer.invoke('etd:ui-network-details', options),
  uiAnalyses: (filters) => ipcRenderer.invoke('etd:ui-analyses', filters),
  diagnostics: () => ipcRenderer.invoke('etd:ui-diagnostics'),
  getPreferences: () => ipcRenderer.invoke('etd:ui-preferences'),
  savePreferences: (settings) => ipcRenderer.invoke('etd:ui-save-preferences', settings),
  purgeHistory: (input) => ipcRenderer.invoke('etd:ui-purge-history', input),
  runtimeStatus: () => ipcRenderer.invoke('etd:runtime-status'),
  wifiInterfaces: () => ipcRenderer.invoke('etd:wifi-interfaces'),
  scannerStatus: () => ipcRenderer.invoke('etd:scanner-status'),
  startScan: (options) => ipcRenderer.invoke('etd:start-scan', options),
  cancelScan: (options) => ipcRenderer.invoke('etd:cancel-scan', options),
  getPeriodic: () => ipcRenderer.invoke('etd:get-periodic'),
  configurePeriodic: (settings) => ipcRenderer.invoke('etd:configure-periodic', settings),
  listScans: (options) => ipcRenderer.invoke('etd:list-scans', options),
  listNetworks: (options) => ipcRenderer.invoke('etd:list-networks', options),
  modelState: () => ipcRenderer.invoke('etd:model-state'),
  analysisHistory: (options) => ipcRenderer.invoke('etd:analysis-history', options),
  analysisDetails: (options) => ipcRenderer.invoke('etd:analysis-details', options),
  referenceHistory: () => ipcRenderer.invoke('etd:reference-history'),
  references: Object.freeze<ReferenceManagementActions>({
    monitorLatest: input=>ipcRenderer.invoke('etd:reference-monitor-latest',input),
    exportMonitorSnapshot: input=>ipcRenderer.invoke('etd:reference-monitor-export',input),
    compare: input=>ipcRenderer.invoke('etd:reference-compare',input),
    list: input=>ipcRenderer.invoke('etd:reference-manage',input),
    approve: input=>ipcRenderer.invoke('etd:reference-approve',input),
    revoke: input=>ipcRenderer.invoke('etd:reference-revoke',input),
  }),
  analyzeScan: (options) => ipcRenderer.invoke('etd:analyze-scan', options),
});
contextBridge.exposeInMainWorld('etd', bridge);
