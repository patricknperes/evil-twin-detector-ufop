/** Private desktop coordinator. The renderer never sees the API token or address. */

import { app, BrowserWindow, dialog, ipcMain, session } from 'electron';
import { DesktopIdentity } from './auth';
import { IdentityQueue } from './identity-config-policy';
import { localAdminCapability, technicalRead } from './permissions';
import { authRedirectFromArguments, developmentRendererFromCallbackLaunch } from './protocol-handler';
import { spawn, type ChildProcess } from 'node:child_process';
import { promises as fs, existsSync } from 'node:fs';
import { randomBytes, createHmac, createHash } from 'node:crypto';
import { createServer } from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as delay } from 'node:timers/promises';
import { z } from 'zod';
import { ScienceEnvironmentInput, ScienceEnvironmentId, ScienceAPRequest, ScienceSessionRequest, ScienceCloseRequest, ScienceEnvironment, ScienceAP, ScienceSession, ScienceList, ScienceDetails, ScienceExportRequest, ScienceExportResult } from './scientific-ipc';
import { ExperimentalStatus, ExperimentalAnalysisRequest, ExperimentalAnalysisResult, ExperimentalAuto, ExperimentalBatchRequest, ExperimentalBatchResult, ExperimentalHistoryRequest, ExperimentalHistoryPage, ExperimentalPublication, ExperimentalRuntime, CandidateMonitorStart, CandidateMonitorToken, CandidateMonitorActivation, CandidateMonitorSnapshot, CandidateMonitorStopped, ExperimentalEvidenceRequest, ExperimentalEvidencePage, CandidatePageRequest } from './experimental-ipc';
import { ReferenceApprovalSchema, ReferenceRevokeSchema, ReferencePageRequest, ReferenceComparisonRequest, ReferenceComparisonSchema, ReferenceMonitorRequest, ReferenceMonitorSnapshotSchema } from './reference-ipc';
import { ObservationSchema } from './observation-schema';
import { CorrelationSchema } from './correlation-ipc';
import { MappingSchema } from './import-mapping-schema';

import type { DetectionResult, ScanSession, TrustedReference, WifiObservation, AuthStatus } from '@etd/contracts';
import type { AdminMe, HistoricalImportJob, ImportUpload, ImportResult, ImportPage, ImportReport } from '@etd/contracts';
import type { AnalysisEvidence, AlertEvent, AlertPage, AlertPolicy, PerformancePage, ObservabilityOverview, ReportOutcome } from '@etd/contracts';

const projectRoot = path.resolve(__dirname, '..', '..', '..');
const desktopRoot = path.resolve(__dirname, '..');
const rendererRoot = app.isPackaged ? path.join(app.getAppPath(), 'dist-renderer') : path.join(desktopRoot, 'dist-renderer');
const bundledBackend = path.join(process.resourcesPath, 'backend', 'etd-local-api',
  process.platform === 'win32' ? 'etd-local-api.exe' : 'etd-local-api');
// Only a separately staged academic installer contains this marker. The backend
// independently requires its embedded candidate resource and checks compile-time hashes.
const academicEdition = () => app.isPackaged && process.env.ETD_APP_ENV !== 'production' &&
  existsSync(path.join(app.getAppPath(), 'academic-evaluation.json'));
const SCAN_LIMIT = z.number().int().min(1).max(100);
const SCAN_OFFSET = z.number().int().min(0).max(1_000_000);
const RuntimeSchema = z.object({
  service_version: z.string(), api_version: z.literal(1), database: z.literal('ready'),
  schema_revision: z.string(), scans_total: z.number().int().nonnegative(),
  observations_total: z.number().int().nonnegative(),
  scanner_available: z.boolean(), model_available: z.boolean(),
}).strict();
const ScanSchema = z.object({
  scan_id: z.string().uuid(), platform: z.enum(['WINDOWS', 'LINUX', 'ANDROID']),
  interface_id: z.string(), requested_at_utc: z.string(), finished_at_utc: z.string().nullable(),
  status: z.enum(['PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']),
  source: z.enum(['MANUAL', 'PERIODIC']), error_code: z.string().nullable(),
  duration_ms: z.number().nonnegative().nullable(),
}).strict();
const PageSchema = z.object({
  items: z.array(ScanSchema), total: z.number().int().nonnegative(),
  limit: SCAN_LIMIT, offset: SCAN_OFFSET,
}).strict();
const ObservationPageSchema = z.object({
  items: z.array(ObservationSchema),
  total: z.number().int().nonnegative(),
  limit: SCAN_LIMIT,
  offset: SCAN_OFFSET,
}).strict();

const WifiInterfaceSchema = z.object({
  interface_id: z.string(), description: z.string(), state: z.string(),
  radio_enabled: z.boolean().nullable(),
}).strict();
const PeriodicSchema = z.object({
  enabled: z.boolean(), interface_id: z.string().nullable(),
  interval_seconds: z.number().int().min(120).max(86400),
}).strict();
const ScannerStateSchema = z.object({
  platform: z.enum(['WINDOWS', 'LINUX']), service_available: z.boolean(),
  active_scan_id: z.string().uuid().nullable(), active_interface_id: z.string().nullable(),
  collector_status: z.string(), collector_reason_code: z.string().nullable(),
  permissions_status: z.string(), permissions_reason_code: z.string().nullable(),
  last_scan_id: z.string().uuid().nullable(), periodic: PeriodicSchema,
}).strict();
const ModelStateSchema = z.object({
  available: z.boolean(), reason_code: z.string().nullable(),
  model_id: z.string().nullable(), model_version: z.string().nullable(),
  feature_schema_version: z.string().nullable(),
  artifact_sha256: z.string().nullable(), threshold: z.number().nullable(),
}).strict();
const DetectionSchema = z.object({
  analysis_id: z.string().uuid(), observation_id: z.string().uuid(),
  reference_id: z.string().uuid().nullable(), analyzed_at_utc: z.string(),
  origin: z.enum(['LIVE_SCAN', 'HISTORICAL_IMPORT', 'SCIENTIFIC_EVALUATION']),
  status: z.enum(['SEM_ANOMALIA', 'SUSPEITA', 'CONTEXTO_INSUFICIENTE', 'ERRO']),
  eligibility: z.enum(['ELIGIBLE', 'INSUFFICIENT_CONTEXT', 'INCOMPATIBLE_SCHEMA',
                        'MISSING_REQUIRED_FEATURE', 'COLLECTION_ERROR']),
  anomaly_score: z.number().nullable(), threshold: z.number().nullable(),
  model_id: z.string().nullable(), model_version: z.string().nullable(),
  artifact_sha256: z.string().nullable(),
  feature_values: z.record(z.string(), z.number().nullable()),
  evidence_codes: z.array(z.string()), explanation: z.string(),
  processing_ms: z.number().nonnegative().nullable(),
}).strict();
const AnalysisPageSchema = z.object({
  items: z.array(DetectionSchema), total: z.number().int().nonnegative(),
  limit: SCAN_LIMIT, offset: SCAN_OFFSET,
}).strict();
const ReferenceSchema = z.object({
  reference_id: z.string().uuid(), version: z.string(), context_id: z.string(),
  ssid: z.string(), allowed_bssids: z.array(z.string()), expected_security: z.array(z.string()),
  approved_by: z.string(), approved_at_utc: z.string(), frozen: z.boolean(),
}).strict();
const ReferenceEntrySchema = z.object({ reference:ReferenceSchema, status:z.enum(['ACTIVE','REVOKED','SUPERSEDED','UNVERIFIED']) }).strict();
const ReferencePageSchema = z.object({ items:z.array(ReferenceEntrySchema), total:z.number().int().nonnegative(), limit:SCAN_LIMIT, offset:SCAN_OFFSET }).strict();
const ScanAnalysisSummarySchema = z.object({
  scan_id: z.string().uuid(), recorded: z.number().int().nonnegative(),
  skipped_existing: z.number().int().nonnegative(), model_state: ModelStateSchema,
}).strict();
const IdRequestSchema = z.object({ scan_id: z.string().uuid() }).strict();
const AnalysisIdRequestSchema = z.object({ analysis_id: z.string().uuid() }).strict();
const AnalysisHistoryRequestSchema = z.object({
  limit: SCAN_LIMIT, offset: SCAN_OFFSET, scan_id: z.string().uuid().optional(),
}).strict();
const StartRequestSchema = z.object({ interface_id: z.string().min(1).max(128) }).strict();
const CancelRequestSchema = z.object({ scan_id: z.string().uuid() }).strict();
const CancelResponseSchema = z.object({ accepted: z.literal(true) }).strict();

const DashboardSchema = z.object({
  scans_total: z.number().int().nonnegative(), observations_total: z.number().int().nonnegative(),
  analyses_total: z.number().int().nonnegative(), suspicion_total: z.number().int().nonnegative(),
  inconclusive_total: z.number().int().nonnegative(),
  completed_scans: z.number().int().nonnegative(), failed_scans: z.number().int().nonnegative(),
  last_scan: ScanSchema.nullable(),
}).strict();
const NetworkItemSchema = z.object({ observation: ObservationSchema,
                                     latest_analysis: DetectionSchema.nullable(), correlation:CorrelationSchema.nullable().optional() }).strict();
const NetworkPageSchema = z.object({ items: z.array(NetworkItemSchema), total: z.number().int().nonnegative(),
                                     limit: SCAN_LIMIT, offset: SCAN_OFFSET }).strict();
const NetworkDetailsSchema = z.object({ observation: ObservationSchema,
  analyses: z.array(DetectionSchema), matching_observations: z.array(ObservationSchema), correlation:CorrelationSchema.nullable().optional() }).strict();
const PreferencesSchema = z.object({
  refresh_seconds: z.number().int().min(5).max(120), mask_bssid: z.boolean(),
  manual_retention_days: z.number().int().min(1).max(3650),
}).strict();
const PurgeResultSchema = z.object({
  deleted_scans: z.number().int().nonnegative(), deleted_observations: z.number().int().nonnegative(),
  deleted_analyses: z.number().int().nonnegative(), cutoff_utc: z.string(),
}).strict();
const DateSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/);
const FilterBaseSchema = z.object({ limit: SCAN_LIMIT, offset: SCAN_OFFSET,
  status: z.string().max(32).optional(), date_from: DateSchema.optional(), date_to: DateSchema.optional(),
});
const ScanFilterSchema = FilterBaseSchema.extend({ status: z.enum([
  'PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED']).optional(), query: z.string().max(128).optional() }).strict();
const NetworkFilterSchema = FilterBaseSchema.extend({
  status: z.enum(['SEM_ANOMALIA', 'SUSPEITA', 'CONTEXTO_INSUFICIENTE', 'ERRO', 'SEM_ANALISE']).optional(),
  query: z.string().max(128).optional(), security: z.string().max(100).optional(),
  scan_id: z.string().uuid().optional(),
}).strict();
const AnalysisFilterSchema = FilterBaseSchema.extend({
  status: z.enum(['SEM_ANOMALIA', 'SUSPEITA', 'CONTEXTO_INSUFICIENTE', 'ERRO']).optional(),
  query: z.string().max(128).optional(), scan_id: z.string().uuid().optional(),
}).strict();
const DiagnosticsSchema = z.object({ collector: ScannerStateSchema,
  model: ModelStateSchema, inference: z.string() }).strict();
const NetworkIdRequestSchema = z.object({ observation_id: z.string().uuid() }).strict();
const PurgeRequestSchema = z.object({ confirm: z.literal(true) }).strict();

function searchParams(filters: Record<string, string | number | undefined>): string {
  const params = new URLSearchParams();
  for (const [name, value] of Object.entries(filters)) {
    if (value !== undefined && value !== '') params.set(name, String(value));
  }
  return params.toString();
}

const EvidenceItemSchema = z.object({code:z.string(),title:z.string(),detail:z.string(),
 kind:z.enum(['OBSERVAVEL','CONTEXTO','QUALIDADE','ELEGIBILIDADE','ERRO'])}).strict();
const AnalysisEvidenceSchema = z.object({analysis_id:z.string().uuid(),evidence:z.array(EvidenceItemSchema),
 explanation_scope:z.literal('OBSERVATIONAL_NOT_CAUSAL'),feature_duration_ms:z.number().nullable(),
 inference_duration_ms:z.number().nullable(),processing_duration_ms:z.number().nullable()}).strict();
const AlertPolicySchema = z.object({enabled:z.boolean(),cooldown_seconds:z.number().int().min(60).max(86400),
 channel:z.literal('IN_APP')}).strict();
const AlertSchema = z.object({alert_id:z.string().uuid(),analysis_id:z.string().uuid(),
 observation_id:z.string().uuid(),created_at_utc:z.string(),state:z.enum(['NEW','ACKNOWLEDGED','DISMISSED']),
 acknowledged_at_utc:z.string().nullable(),model_version:z.string().nullable(),reference_id:z.string().uuid().nullable(),
 evidence:z.array(EvidenceItemSchema),message:z.string()}).strict();
const AlertsSchema = z.object({items:z.array(AlertSchema),total:z.number().int(),
 unread:z.number().int(),limit:SCAN_LIMIT,offset:SCAN_OFFSET}).strict();
const AlertsRequestSchema = z.object({limit:SCAN_LIMIT,offset:SCAN_OFFSET,
 state:z.enum(['NEW','ACKNOWLEDGED','DISMISSED']).optional()}).strict();
const ChangeAlertSchema = z.object({alert_id:z.string().uuid(),state:z.enum(['ACKNOWLEDGED','DISMISSED'])}).strict();
const ScanPerformanceSchema = z.object({scan_id:z.string().uuid(),platform:z.enum(['WINDOWS','LINUX']),
 requested_at_utc:z.string(),scan_duration_ms:z.number().nullable(),normalize_duration_ms:z.number().nullable(),
 persistence_duration_ms:z.number().nullable(),analysis_duration_ms:z.number().nullable(),
 end_to_end_ms:z.number().nullable(),process_cpu_delta_ms:z.number().nullable(),
 memory_rss_bytes:z.number().int().nullable(),memory_reason_code:z.string().nullable(),
 observation_count:z.number().int(),eligible_count:z.number().int().nullable()}).strict();
const PerformancePageSchema = z.object({items:z.array(ScanPerformanceSchema),total:z.number().int(),
 limit:SCAN_LIMIT,offset:SCAN_OFFSET}).strict();
const PerformanceRequestSchema=z.object({limit:SCAN_LIMIT,offset:SCAN_OFFSET,
 platform:z.enum(['WINDOWS','LINUX']).optional()}).strict();
const ObservabilityOverviewSchema=z.object({scan_count:z.number().int(),observation_count:z.number().int(),
 analysis_count:z.number().int(),eligible_count:z.number().int(),suspicious_count:z.number().int(),
 inconclusive_count:z.number().int(),alert_count:z.number().int(),unread_alerts:z.number().int(),
 instrumented_scans:z.number().int(),mean_end_to_end_ms:z.number().nullable(),
 mean_inference_ms:z.number().nullable(),coverage_ratio:z.number().nullable(),
 historical_import_jobs:z.number().int().nullable(),limitations:z.array(z.string())}).strict();
const ReportQuerySchema=z.object({source:z.enum(['SCANS','NETWORKS','ANALYSES','SCIENTIFIC']),
 format:z.enum(['CSV','PDF']),date_from:DateSchema.optional(),date_to:DateSchema.optional(),
 status:z.string().max(32).optional(),mask_identifiers:z.boolean(),confirm_unmasked:z.boolean()}).strict();
const ReportPayloadSchema=z.object({source:z.string(),format:z.string(),generated_at_utc:z.string(),
 total_records:z.number().int(),sha256:z.string().regex(/^[a-f0-9]{64}$/),content_type:z.string(),
 content_base64:z.string().max(24_000_000),limitations:z.array(z.string())}).strict();

type Runtime = z.infer<typeof RuntimeSchema>;
type Page = { items: ScanSession[]; total: number; limit: number; offset: number };
type ObservationsPage = { items: WifiObservation[]; total: number; limit: number; offset: number };

let technicalAdmin = false;
let backend: ChildProcess | undefined;
let backendPort: number | undefined;
let backendSecret: string | undefined;
let importGateSecret: string | undefined;
let mainWindow: BrowserWindow | undefined;
let stopping = false;
let rendererOrigin: string | undefined;
let activeProfile: string | undefined;
let identity: DesktopIdentity | undefined;
const pendingDeepLinks: string[] = [];
const identityQueue = new IdentityQueue();
let identityReady = false;
// Custom URL protocol is supported by Windows/Linux installs and their OS handlers.
function receiveAuthRedirect(url: string): void {
  if (!identityReady || !identity) { if(pendingDeepLinks.length<8) pendingDeepLinks.push(url);return; }
  void identityQueue.run(async()=>{
    try { await activateProfile(await identity!.handleCallback(url)); }
    catch { identity?.reportRedirectFailure(); }
  });
}


async function availablePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        server.close();
        reject(new Error('Local service did not receive a TCP port'));
        return;
      }
      server.close((error) => error ? reject(error) : resolve(address.port));
    });
  });
}

function pythonExecutable(): string {
  if (app.isPackaged) return bundledBackend;
  return process.env.ETD_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
}

function startBackend(port: number, secret: string, accountId: string): ChildProcess {
  const extraPythonPaths = [
    path.join(projectRoot, 'services', 'local-api', 'app'),
    path.join(projectRoot, 'packages', 'contracts', 'python'),
  ];
  const inherited = process.env.PYTHONPATH;
  if (inherited) extraPythonPaths.push(inherited);
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    ETD_API_HOST: '127.0.0.1',
    ETD_API_PORT: String(port),
    ETD_DATA_DIR: path.join(app.getPath('userData'), 'profiles', accountId),
    ETD_RUNTIME_TOKEN: secret,
    ETD_IMPORT_GATE_KEY: importGateSecret,
    ETD_PROFILE_ID: accountId,
    ETD_LAB_SOURCE_ENABLED: app.isPackaged ? '0' : '1',
    ETD_EXPERIMENTAL_PUBLICATION_PATH: path.join(app.getPath('userData'), 'experimental-publication-v09.json'),
    PYTHONUNBUFFERED: '1',
  };
  // A frozen backend never imports untrusted code from the user's Python environment.
  if (app.isPackaged) {
    delete env.PYTHONPATH;
    delete env.PYTHONHOME;
    delete env.ETD_DATASET_PSEUDONYM_KEY;
    delete env.ETD_EXPLORATORY_MODEL;
    delete env.ETD_R10_CANDIDATE_MODEL;
    delete env.ETD_EXPERIMENTAL_PUBLICATION_PATH;
    env.ETD_APP_ENV = academicEdition() ? 'academic' : 'production';
  } else {
    env.PYTHONPATH = extraPythonPaths.join(path.delimiter);
  }
  const child = spawn(pythonExecutable(), app.isPackaged ? [] : ['-m', 'etd_local_api'], {
    cwd: app.isPackaged ? path.dirname(bundledBackend) : projectRoot,
    env, stdio: ['ignore', 'pipe', 'pipe'],
    windowsHide: true,
  });
  // Never print command-line secrets, user Wi-Fi identifiers, or raw backend traces.
  child.stdout?.on('data', () => undefined);
  child.stderr?.on('data', () => undefined);
  child.on('error', (error) => console.error('Private backend process unavailable:', error.name));
  return child;
}

async function backendRequest(route: string, method: 'GET' | 'POST' | 'PUT' = 'GET', payload?: unknown): Promise<unknown> {
  if (!backendPort || !backendSecret) throw new Error('Local service is not initialized');
  const port = backendPort, secret = backendSecret;
  const body = payload === undefined ? undefined : JSON.stringify(payload);
  const capability = localAdminCapability(route);
  let grant = capability ? await authorizeLocalAdmin(capability, method, route, body ?? '') : undefined;
  if (!capability && technicalAdmin && technicalRead(route)) {
    try { grant = await authorizeLocalAdmin('metrics', method, route, body ?? ''); }
    catch { technicalAdmin = false; } // fall back to the public view, never full data
  }
  if (port !== backendPort || secret !== backendSecret) throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
  const response = await fetch(`http://127.0.0.1:${port}${route}`, {
    method, redirect: 'error', signal: AbortSignal.timeout(16_000),
    headers: { 'x-etd-runtime-key': secret, 'accept': 'application/json',
               ...(grant ? { 'x-etd-admin-grant': grant } : {}),
               ...(payload === undefined ? {} : { 'content-type': 'application/json' }) },
    ...(body === undefined ? {} : { body }),
  });
  if (!response.ok) {
    const body: unknown = await response.json().catch(() => null);
    const code = z.object({ error: z.object({ code: z.string(), message: z.string().optional() }) }).safeParse(body);
    if (route.startsWith('/api/v1/model/experimental/') && code.success &&
        /^(EXPERIMENTAL_[A-Z_]+|SCAN_NOT_COMPLETED|OBSERVATION_NOT_FOUND)$/.test(code.data.error.message ?? '')) {
      throw new Error(code.data.error.message);
    }
    throw new Error(code.success ? code.data.error.code : `SERVICE_HTTP_${response.status}`);
  }
  return response.json();
}

async function prepareBackend(accountId: string): Promise<void> {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(accountId))
    throw new Error('AUTH_ACCOUNT_INVALID');
  backendPort = await availablePort();
  backendSecret = randomBytes(48).toString('base64url');
  importGateSecret = randomBytes(32).toString('hex');
  backend = startBackend(backendPort, backendSecret, accountId);
  const child = backend;
  let exited = false;
  child.once('exit', () => { exited = true; });
  child.once('error', () => { exited = true; });
  for (let attempt = 0; attempt < 65; attempt += 1) {
    if (exited) throw new Error('Python local service terminated during initialization');
    try {
      const health = await backendRequest('/health');
      if (z.object({ status: z.literal('ok'), database: z.literal('ready') }).passthrough().safeParse(health).success) {
        return;
      }
    } catch { /* Service is still starting; limited timeout below. */ }
    await delay(200);
  }
  throw new Error('Python local service did not become ready');
}

function selectRenderer(): { url?: string; file?: string } {
  // The browser starts a NEW Electron process without the npm development env.
  // Restore only the hardcoded loopback origin when the verified protocol
  // registration marker accompanies a native auth callback.
  const dev = process.env.ETD_RENDERER_URL ??
    developmentRendererFromCallbackLaunch(process.argv, app.isPackaged);
  if (dev) {
    if (app.isPackaged || process.env.ETD_APP_ENV === 'production')
      throw new Error('REMOTE_RENDERER_FORBIDDEN');
    const parsed = new URL(dev);
    if (parsed.protocol !== 'http:' || parsed.hostname !== '127.0.0.1' || parsed.port !== '5173'
        || parsed.pathname !== '/' || parsed.username || parsed.password || parsed.search || parsed.hash) {
      throw new Error('Development renderer URL must be http://127.0.0.1:5173/');
    }
    rendererOrigin = parsed.origin;
    return { url: parsed.href };
  }
  return { file: path.join(rendererRoot, 'index.html') };
}

function allowedIpcSender(event: Electron.IpcMainInvokeEvent, authCommand = false): void {
  if (!mainWindow || event.sender !== mainWindow.webContents ||
      event.senderFrame !== mainWindow.webContents.mainFrame) {
    throw new Error('IPC sender is not the trusted main frame');
  }
  if (!authCommand && !identity?.localAllowed()) throw new Error('AUTH_SESSION_EXPIRED');
  const frameUrl = event.senderFrame.url;
  if (rendererOrigin) {
    if (new URL(frameUrl).origin !== rendererOrigin) throw new Error('Unauthorized renderer origin');
  } else if (fileURLToPath(frameUrl) !== path.join(rendererRoot, 'index.html')) {
    throw new Error('Unauthorized renderer file');
  }
}


const AdminRoleSchema=z.enum(['USER','MASTER_ADMIN']);
const PageRequestSchema=z.object({page:z.number().int().min(1).max(10000),limit:z.number().int().min(1).max(50)}).strict();
const ChangeRoleSchema=z.object({user_id:z.string().uuid(),role:AdminRoleSchema}).strict();
const GlobalSettingSchema=z.object({key:z.enum(['min_scan_interval_seconds','max_history_days','allow_historical_import']),
 value:z.union([z.boolean(),z.number().int()]),revision:z.number().int().positive()}).strict();
const RegisterModelSchema=z.object({version:z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,119}$/),
 manifest_sha256:z.string().regex(/^[0-9a-f]{64}$/)}).strict();
const ChangeModelSchema=z.object({version:RegisterModelSchema.shape.version,
 status:z.enum(['METADATA_REVIEWED','ARCHIVED'])}).strict();
const MfaVerifySchema=z.object({factor_id:z.string().uuid(),code:z.string().regex(/^\d{6}$/)}).strict();
const AdminMeSchema=z.object({role:AdminRoleSchema,aal:z.enum(['aal1','aal2']),mfa_required:z.boolean()}).strict();


const ImportUuid=z.string().uuid();
const ImportIdRequest=z.object({import_id:ImportUuid}).strict();
const ImportListRequest=z.object({limit:z.number().int().min(1).max(100),offset:SCAN_OFFSET}).strict();
const ImportStatusSchema=z.enum(['INVALID','SEM_ANOMALIA','SUSPEITA','CONTEXTO_INSUFICIENTE','ERRO']);
const ImportResultsRequest=ImportListRequest.extend({import_id:ImportUuid,status:ImportStatusSchema.optional()}).strict();
const ImportExportRequest=z.object({import_id:ImportUuid,format:z.enum(['CSV','PDF']),status:ImportStatusSchema.optional()}).strict();
const ImportStartRequest=z.object({import_id:ImportUuid,field_mapping:MappingSchema,
 reference_id:ImportUuid,model_version:z.string().min(1).max(160)}).strict();
const ImportJobSchema=z.object({import_id:ImportUuid,actor_user_id:ImportUuid,created_at_utc:z.string(),
 started_at_utc:z.string().nullable(),finished_at_utc:z.string().nullable(),
 original_filename:z.string(),format:z.enum(['CSV','JSON']),file_sha256:z.string().regex(/^[a-f0-9]{64}$/),
 file_bytes:z.number().int().nonnegative(),column_names:z.array(z.string()),source_rows:z.number().int().nonnegative(),
 field_mapping:MappingSchema,status:z.enum(['STAGED','QUEUED','RUNNING','COMPLETED','FAILED','CANCELLED']),
 reference_id:ImportUuid.nullable(),model_version:z.string().nullable(),artifact_sha256:z.string().nullable(),
 feature_schema_version:z.string().nullable(),processed_count:z.number().int().nonnegative(),
 invalid_count:z.number().int().nonnegative(),normal_count:z.number().int().nonnegative(),
 suspicious_count:z.number().int().nonnegative(),inconclusive_count:z.number().int().nonnegative(),
 error_count:z.number().int().nonnegative(),cancel_requested:z.boolean(),error_code:z.string().nullable()}).strict();
const ImportUploadSchema=ImportJobSchema.extend({preview:z.object({columns:z.array(z.string()),
 row_count:z.number().int().positive()}).strict()}).strict();
const ImportResultSchema=z.object({import_id:ImportUuid,source_line:z.number().int().positive(),
 captured_at_utc:z.string().nullable(),ssid:z.string().nullable(),bssid:z.string().nullable(),
 status:ImportStatusSchema,reason_code:z.string().nullable(),eligibility:z.string().nullable(),
 score:z.number().nullable(),threshold:z.number().nullable(),reference_id:ImportUuid.nullable(),
 model_version:z.string().nullable(),artifact_sha256:z.string().nullable(),
 evidence_codes:z.array(z.string()),processing_ms:z.number().nullable(),
 feature_duration_ms:z.number().nullable(),inference_duration_ms:z.number().nullable()}).strict();
const importPage=(item:z.ZodTypeAny)=>z.object({items:z.array(item),total:z.number().int().nonnegative(),
 limit:z.number().int().positive(),offset:z.number().int().nonnegative()}).strict();

/** Issue an exact, single-use grant only after live remote MASTER_ADMIN + AAL2. */
async function authorizeLocalAdmin(capability: string, method: string, route: string, body: string): Promise<string> {
  const profile = activeProfile, key = importGateSecret, port = backendPort, secret = backendSecret;
  if (!identity?.localAllowed() || !profile || !key || !port || !secret) throw new Error('AUTH_SESSION_EXPIRED');
  const auth = z.object({permitted:z.literal(true), actor_user_id:ImportUuid, capability:z.string()}).strict()
    .parse(await identity.adminRequest('local.authorize', {capability}));
  if (auth.actor_user_id !== profile || auth.capability !== capability || activeProfile !== profile ||
      importGateSecret !== key || backendPort !== port || backendSecret !== secret || !identity.localAllowed())
    throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
  const encoded = btoaFromGrant({actor:profile, method, route, expires:Math.floor(Date.now()/1000)+45,
    nonce:randomBytes(16).toString('hex'), sha256:createHash('sha256').update(body).digest('hex')});
  return `${encoded}.${createHmac('sha256',Buffer.from(key,'hex')).update(encoded).digest('hex')}`;
}

async function backendImport(route:string,operation:'upload'|'list'|'details'|'start'|'cancel'|'results'|'export',
 method:'GET'|'POST'='GET',body:Buffer=Buffer.alloc(0),filename?:string):Promise<unknown>{
 if(!identity||!identity.localAllowed()||!backendSecret||!backendPort||!importGateSecret)
   throw new Error('AUTH_SESSION_EXPIRED');
 // Remote Supabase server rechecks signed identity, live role, verified MFA and
 // global import toggle for EVERY privileged operation, including read/export.
 const auth=z.object({permitted:z.literal(true),actor_user_id:ImportUuid,
   operation:z.string()}).strict().parse(await identity.adminRequest('imports.authorize',{operation}));
 if(auth.operation!==operation||activeProfile!==auth.actor_user_id||!identity.localAllowed())
   throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
 const encoded=btoaFromGrant({actor:auth.actor_user_id,method,route,
   expires:Math.floor(Date.now()/1000)+45,nonce:randomBytes(16).toString('hex'),
   sha256:createHash('sha256').update(body).digest('hex')});
 const signature=createHmac('sha256',Buffer.from(importGateSecret,'hex')).update(encoded).digest('hex');
 const response=await fetch(`http://127.0.0.1:${backendPort}${route}`,{
   method,redirect:'error',signal:AbortSignal.timeout(45_000),
   headers:{'x-etd-runtime-key':backendSecret,'x-etd-admin-grant':`${encoded}.${signature}`,
     ...(filename?{'x-etd-filename':encodeURIComponent(filename)}:{}),
     ...(body.length?{'content-type':operation==='upload'?'application/octet-stream':'application/json'}:{})},
   ...(method==='POST'?{body: new Uint8Array(body)}:{}),
 });
 const result:unknown=await response.json().catch(()=>null);
 if(!response.ok){const error=result as {error?:{code?:string}}|null;
   throw new Error(error?.error?.code||'HISTORICAL_IMPORT_FAILED');}
 return result;
}
function btoaFromGrant(value:object):string{
 return Buffer.from(JSON.stringify(value),'utf8').toString('base64url');
}

function registerIpc(): void {
  ipcMain.handle('etd:auth-status', async event => {
    allowedIpcSender(event,true);
    return identityQueue.run(async()=>{
      const state=await identity!.status();
      await activateProfile(state);
      return state;
    });
  });
  ipcMain.handle('etd:auth-signin', async (event,input:unknown) => {
    allowedIpcSender(event,true);
    return identityQueue.run(async()=>{
      const state=await identity!.signIn(z.object({email:z.string().max(254),password:z.string().max(128)}).strict().parse(input));
      await activateProfile(state);return state;
    });
  });
  ipcMain.handle('etd:auth-signup', async (event,input:unknown) => {
    allowedIpcSender(event,true);
    return identityQueue.run(()=>identity!.signUp(z.object({name:z.string().min(1).max(100),email:z.string().max(254),password:z.string().min(12).max(128)}).strict().parse(input)));
  });
  ipcMain.handle('etd:auth-reset', async (event,input:unknown) => {
    allowedIpcSender(event,true);
    return identityQueue.run(()=>identity!.resetPassword(z.object({email:z.string().max(254)}).strict().parse(input)));
  });
  ipcMain.handle('etd:auth-change-password', async (event,input:unknown) => {
    allowedIpcSender(event,true);
    return identityQueue.run(async()=>{
      const state=await identity!.changePassword(z.object({password:z.string().min(12).max(128)}).strict().parse(input));
      await activateProfile(state);return state;
    });
  });
  ipcMain.handle('etd:auth-google', async event => {
    allowedIpcSender(event,true);return identityQueue.run(()=>identity!.google(raw=>identityQueue.run(async()=>{
      await activateProfile(await identity!.handleCallback(raw,'loopback'));
      if(mainWindow?.isMinimized()) mainWindow.restore();
      mainWindow?.focus();
    })));
  });
  ipcMain.handle('etd:auth-signout', async event => {
    allowedIpcSender(event,true);return identityQueue.run(async()=>{try{return await identity!.signOut();}finally{stopProfileBackend();}});
  });

  // No generic renderer-supplied route or arbitrary HTTP request reaches the privileged client.
  ipcMain.handle('etd:admin-me', async event=>{
    allowedIpcSender(event);const profile=activeProfile; technicalAdmin=false;
    const result=AdminMeSchema.parse(await identity!.adminRequest('me'));
    if(profile===activeProfile) technicalAdmin=result.role==='MASTER_ADMIN' && result.aal==='aal2';
    return result;
  });
  ipcMain.handle('etd:mfa-factors', async event=>{
    allowedIpcSender(event);return z.object({factor_ids:z.array(z.string().uuid())}).parse(await identity!.mfaFactors());
  });
  ipcMain.handle('etd:mfa-enroll', async event=>{
    allowedIpcSender(event);return z.object({factor_id:z.string().uuid(),qr_code:z.string()}).parse(await identity!.mfaEnroll());
  });
  ipcMain.handle('etd:mfa-verify', async (event,input:unknown):Promise<AdminMe>=>{
    allowedIpcSender(event);const profile=activeProfile; technicalAdmin=false;
    const result=AdminMeSchema.parse(await identity!.mfaVerify(MfaVerifySchema.parse(input)));
    if(profile===activeProfile) technicalAdmin=result.role==='MASTER_ADMIN' && result.aal==='aal2';
    return result;
  });
  ipcMain.handle('etd:admin-users', async (event,input:unknown)=>{
    allowedIpcSender(event);return identity!.adminRequest('users.list',PageRequestSchema.parse(input));
  });
  ipcMain.handle('etd:admin-change-role', async (event,input:unknown)=>{
    allowedIpcSender(event);return identity!.adminRequest('roles.change',ChangeRoleSchema.parse(input));
  });
  ipcMain.handle('etd:admin-settings', async event=>{
    allowedIpcSender(event);return identity!.adminRequest('settings.list');
  });
  ipcMain.handle('etd:admin-save-setting', async (event,input:unknown)=>{
    allowedIpcSender(event);return identity!.adminRequest('settings.update',GlobalSettingSchema.parse(input));
  });
  ipcMain.handle('etd:admin-models', async event=>{
    allowedIpcSender(event);return identity!.adminRequest('models.list');
  });
  ipcMain.handle('etd:admin-register-model', async (event,input:unknown)=>{
    allowedIpcSender(event);return identity!.adminRequest('models.register',RegisterModelSchema.parse(input));
  });
  ipcMain.handle('etd:admin-change-model', async (event,input:unknown)=>{
    allowedIpcSender(event);return identity!.adminRequest('models.status',ChangeModelSchema.parse(input));
  });
  ipcMain.handle('etd:admin-audit', async (event,input:unknown)=>{
    allowedIpcSender(event);return identity!.adminRequest('audit.list',PageRequestSchema.parse(input));
  });

  ipcMain.handle('etd:import-upload', async event => {
    allowedIpcSender(event);
    // Authorization precedes the OS picker as well as the final upload.
    await identity!.adminRequest('imports.authorize',{operation:'upload'});
    const selection=await dialog.showOpenDialog(mainWindow!,{
      title:'Importar arquivo histórico',properties:['openFile'],
      filters:[{name:'CSV ou JSON',extensions:['csv','json']}],
    });
    if(selection.canceled||selection.filePaths.length!==1)return null;
    const filename=selection.filePaths[0];
    const stat=await fs.lstat(filename);
    if(!stat.isFile()||stat.isSymbolicLink()||stat.size<=0||stat.size>8*1024*1024)
      throw new Error('IMPORT_SIZE_OR_FILE_INVALID');
    const body=await fs.readFile(filename);
    if(body.length!==stat.size)throw new Error('IMPORT_FILE_CHANGED');
    return ImportUploadSchema.parse(await backendImport('/api/v1/admin/imports/upload','upload','POST',
      body,path.basename(filename))) as ImportUpload;
  });
  ipcMain.handle('etd:import-list', async(event,input:unknown):Promise<ImportPage<HistoricalImportJob>>=>{
    allowedIpcSender(event);
    const req=ImportListRequest.parse(input);
    return importPage(ImportJobSchema).parse(await backendImport(
      `/api/v1/admin/imports?${searchParams(req)}`,'list')) as ImportPage<HistoricalImportJob>;
  });
  ipcMain.handle('etd:import-details', async(event,input:unknown)=>{
    allowedIpcSender(event);const {import_id}=ImportIdRequest.parse(input);
    return ImportJobSchema.parse(await backendImport(`/api/v1/admin/imports/${import_id}`,'details'));
  });
  ipcMain.handle('etd:import-start', async(event,input:unknown)=>{
    allowedIpcSender(event);const req=ImportStartRequest.parse(input);
    const data=JSON.stringify({field_mapping:req.field_mapping,reference_id:req.reference_id,
      model_version:req.model_version});
    return ImportJobSchema.parse(await backendImport(`/api/v1/admin/imports/${req.import_id}/start`,
      'start','POST',Buffer.from(data)));
  });
  ipcMain.handle('etd:import-cancel', async(event,input:unknown)=>{
    allowedIpcSender(event);const {import_id}=ImportIdRequest.parse(input);
    return ImportJobSchema.parse(await backendImport(`/api/v1/admin/imports/${import_id}/cancel`,
      'cancel','POST'));
  });
  ipcMain.handle('etd:import-results', async(event,input:unknown):Promise<ImportPage<ImportResult>>=>{
    allowedIpcSender(event);const req=ImportResultsRequest.parse(input);
    return importPage(ImportResultSchema).parse(await backendImport(
      `/api/v1/admin/imports/${req.import_id}/results?${searchParams({limit:req.limit,offset:req.offset,status:req.status})}`,
      'results')) as ImportPage<ImportResult>;
  });
  ipcMain.handle('etd:import-export', async(event,input:unknown)=>{
    allowedIpcSender(event);const req=ImportExportRequest.parse(input);
    const ext=req.format.toLowerCase();
    const chosen=await dialog.showSaveDialog(mainWindow!,{
      defaultPath:`etd-historical-${req.import_id}.${ext}`,
      filters:[{name:req.format,extensions:[ext]}],
    });
    if(chosen.canceled||!chosen.filePath)return {saved:false};
    const response=z.object({format:z.enum(['CSV','PDF']),content_type:z.string(),
      content_base64:z.string(),sha256:z.string().regex(/^[a-f0-9]{64}$/)}).strict().parse(
      await backendImport(`/api/v1/admin/imports/${req.import_id}/export?${searchParams({format:req.format,status:req.status})}`,
        'export')) as ImportReport;
    const data=Buffer.from(response.content_base64,'base64');
    if(createHash('sha256').update(data).digest('hex')!==response.sha256)
      throw new Error('IMPORT_REPORT_DIGEST_MISMATCH');
    await fs.writeFile(chosen.filePath,data,{flag:'wx'}).catch(async error=>{
      // Never silently overwrite an existing report.
      if((error as NodeJS.ErrnoException).code==='EEXIST')throw new Error('REPORT_FILE_EXISTS');
      throw error;
    });
    return {saved:true};
  });
  ipcMain.handle('etd:observability-overview',async(event):Promise<ObservabilityOverview>=>{
    allowedIpcSender(event);
    return ObservabilityOverviewSchema.parse(await backendRequest('/api/v1/observability/overview'));
  });
  ipcMain.handle('etd:observability-performance',async(event,input:unknown):Promise<PerformancePage>=>{
    allowedIpcSender(event);const args=PerformanceRequestSchema.parse(input);
    return PerformancePageSchema.parse(await backendRequest(`/api/v1/observability/performance?${searchParams(args)}`));
  });
  ipcMain.handle('etd:observability-evidence',async(event,input:unknown):Promise<AnalysisEvidence>=>{
    allowedIpcSender(event);const args=AnalysisIdRequestSchema.parse(input);
    return AnalysisEvidenceSchema.parse(await backendRequest(`/api/v1/observability/evidence/${args.analysis_id}`));
  });
  ipcMain.handle('etd:observability-alerts',async(event,input:unknown):Promise<AlertPage>=>{
    allowedIpcSender(event);const args=AlertsRequestSchema.parse(input);
    return AlertsSchema.parse(await backendRequest(`/api/v1/observability/alerts?${searchParams(args)}`));
  });
  ipcMain.handle('etd:observability-alert-policy',async(event):Promise<AlertPolicy>=>{
    allowedIpcSender(event);
    return AlertPolicySchema.parse(await backendRequest('/api/v1/observability/alert-policy'));
  });
  ipcMain.handle('etd:observability-save-policy',async(event,input:unknown):Promise<AlertPolicy>=>{
    allowedIpcSender(event);const args=AlertPolicySchema.parse(input);
    return AlertPolicySchema.parse(await backendRequest('/api/v1/observability/alert-policy','PUT',args));
  });
  ipcMain.handle('etd:observability-handle-alert',async(event,input:unknown):Promise<AlertEvent>=>{
    allowedIpcSender(event);const args=ChangeAlertSchema.parse(input);
    return AlertSchema.parse(await backendRequest(`/api/v1/observability/alerts/${args.alert_id}/state?state=${args.state}`,'POST',{}));
  });
  ipcMain.handle('etd:report-export',async(event,input:unknown):Promise<ReportOutcome>=>{
    allowedIpcSender(event);
    const args=ReportQuerySchema.parse(input);
    await authorizeLocalAdmin('reports', 'POST', '/api/v1/reports/export', JSON.stringify(args));
    if(!args.mask_identifiers&&!args.confirm_unmasked)throw new Error('REPORT_UNMASKED_REQUIRES_CONFIRMATION');
    const ext=args.format.toLowerCase();
    const chosen=await dialog.showSaveDialog(mainWindow!,{
      defaultPath:`etd-${args.source.toLowerCase()}-${new Date().toISOString().slice(0,10)}.${ext}`,
      filters:args.format==='CSV'?[{name:'CSV',extensions:['csv']}]:[{name:'PDF',extensions:['pdf']}],
    });
    if(chosen.canceled||!chosen.filePath)return {saved:false};
    if(path.extname(chosen.filePath).toLowerCase()!==`.${ext}`)throw new Error('REPORT_EXTENSION_MISMATCH');
    const result=ReportPayloadSchema.parse(await backendRequest('/api/v1/reports/export','POST',args));
    if(result.format!==args.format||result.source!==args.source)throw new Error('REPORT_RESPONSE_MISMATCH');
    const bytes=Buffer.from(result.content_base64,'base64');
    if(bytes.length>16_000_000||createHash('sha256').update(bytes).digest('hex')!==result.sha256)
       throw new Error('REPORT_DIGEST_MISMATCH');
    await fs.writeFile(chosen.filePath,bytes,{flag:'wx',mode:0o600});
    return {saved:true,total_records:result.total_records,sha256:result.sha256};
  });
  ipcMain.handle('etd:lab-list', async event => {
    allowedIpcSender(event);
    return backendRequest('/api/v1/laboratory/jobs');
  });
  ipcMain.handle('etd:lab-start', async (event, input: unknown) => {
    allowedIpcSender(event);
    const parsed = z.object({operation:z.enum(['assemble','train','evaluate-normal','evaluate-labeled','parity','prepare-release','pin']),
      dataset_id:z.string().regex(/^[a-f0-9]{32}$/).optional(), release_id:z.string().regex(/^[a-f0-9]{32}$/).optional(),
      profile:z.enum(['radio_core_v1','radio_frequency_v1']).optional(), target_far:z.number().min(.001).max(.25).optional(),
      session_ids:z.array(z.string().regex(/^[a-f0-9]{64}$/)).max(10000).optional(),dataset_purpose:z.enum(['NORMAL_CAMPAIGN','CONTROLLED_LAB']).optional(),confirm:z.literal(true)}).strict().parse(input);
    return backendRequest('/api/v1/laboratory/jobs','POST',parsed);
  });
  ipcMain.handle('etd:science-list', async event => {
    allowedIpcSender(event);
    return ScienceList.parse(await backendRequest('/api/v1/science/environments'));
  });
  ipcMain.handle('etd:science-details', async (event, input: unknown) => {
    allowedIpcSender(event);
    const { environment_id } = ScienceEnvironmentId.parse(input);
    return ScienceDetails.parse(await backendRequest(`/api/v1/science/environments/${environment_id}`));
  });
  ipcMain.handle('etd:science-create-environment', async (event, input: unknown) => {
    allowedIpcSender(event);
    return ScienceEnvironment.parse(await backendRequest('/api/v1/science/environments', 'POST', ScienceEnvironmentInput.parse(input)));
  });
  ipcMain.handle('etd:science-create-ap', async (event, input: unknown) => {
    allowedIpcSender(event);
    const { environment_id, ap } = ScienceAPRequest.parse(input);
    return ScienceAP.parse(await backendRequest(`/api/v1/science/environments/${environment_id}/access-points`, 'POST', ap));
  });
  ipcMain.handle('etd:science-start-session', async (event, input: unknown) => {
    allowedIpcSender(event);
    const { environment_id, session } = ScienceSessionRequest.parse(input);
    return ScienceSession.parse(await backendRequest(`/api/v1/science/environments/${environment_id}/sessions`, 'POST', session));
  });
  ipcMain.handle('etd:science-export-session', async (event, input: unknown) => {
    allowedIpcSender(event);
    const { session_id, ...body } = ScienceExportRequest.parse(input);
    return ScienceExportResult.parse(await backendRequest(`/api/v1/science/sessions/${session_id}/export`, 'POST', body));
  });
  ipcMain.handle('etd:science-close-session', async (event, input: unknown) => {
    allowedIpcSender(event);
    const { session_id, ...body } = ScienceCloseRequest.parse(input);
    return ScienceSession.parse(await backendRequest(`/api/v1/science/sessions/${session_id}/close`, 'POST', body));
  });
  ipcMain.handle('etd:ui-dashboard', async event => {
    allowedIpcSender(event);
    return DashboardSchema.parse(await backendRequest('/api/v1/ui/dashboard'));
  });
  ipcMain.handle('etd:ui-scans', async (event, input: unknown) => {
    allowedIpcSender(event);
    const req = ScanFilterSchema.parse(input);
    return PageSchema.parse(await backendRequest(`/api/v1/ui/scans?${searchParams(req)}`));
  });
  ipcMain.handle('etd:ui-networks', async (event, input: unknown) => {
    allowedIpcSender(event);
    const req = NetworkFilterSchema.parse(input);
    return NetworkPageSchema.parse(await backendRequest(`/api/v1/ui/networks?${searchParams(req)}`));
  });
  ipcMain.handle('etd:ui-network-details', async (event, input: unknown) => {
    allowedIpcSender(event);
    const req = NetworkIdRequestSchema.parse(input);
    return NetworkDetailsSchema.parse(await backendRequest(`/api/v1/ui/networks/${req.observation_id}`));
  });
  ipcMain.handle('etd:ui-analyses', async (event, input: unknown) => {
    allowedIpcSender(event);
    const req = AnalysisFilterSchema.parse(input);
    return AnalysisPageSchema.parse(await backendRequest(`/api/v1/ui/analyses?${searchParams(req)}`));
  });
  ipcMain.handle('etd:ui-diagnostics', async event => {
    allowedIpcSender(event);
    return DiagnosticsSchema.parse(await backendRequest('/api/v1/diagnostics'));
  });
  ipcMain.handle('etd:ui-preferences', async event => {
    allowedIpcSender(event);
    return PreferencesSchema.parse(await backendRequest('/api/v1/ui/preferences'));
  });
  ipcMain.handle('etd:ui-save-preferences', async (event, input: unknown) => {
    allowedIpcSender(event);
    return PreferencesSchema.parse(await backendRequest('/api/v1/ui/preferences', 'PUT',
      PreferencesSchema.parse(input)));
  });
  ipcMain.handle('etd:ui-purge-history', async (event, input: unknown) => {
    allowedIpcSender(event);
    return PurgeResultSchema.parse(await backendRequest('/api/v1/ui/history/purge', 'POST',
      PurgeRequestSchema.parse(input)));
  });
  ipcMain.handle('etd:runtime-status', async (event): Promise<Runtime> => {
    allowedIpcSender(event);
    return RuntimeSchema.parse(await backendRequest('/api/v1/runtime/status'));
  });
  ipcMain.handle('etd:list-scans', async (event, options: unknown): Promise<Page> => {
    allowedIpcSender(event);
    const { limit, offset } = z.object({ limit: SCAN_LIMIT, offset: SCAN_OFFSET }).strict().parse(options);
    return PageSchema.parse(await backendRequest(`/api/v1/scans?limit=${limit}&offset=${offset}`)) as Page;
  });
  ipcMain.handle('etd:wifi-interfaces', async (event) => {
    allowedIpcSender(event);
    return z.array(WifiInterfaceSchema).parse(await backendRequest('/api/v1/scanner/interfaces'));
  });
  ipcMain.handle('etd:scanner-status', async (event) => {
    allowedIpcSender(event);
    return ScannerStateSchema.parse(await backendRequest('/api/v1/scanner/status'));
  });
  ipcMain.handle('etd:start-scan', async (event, input: unknown) => {
    allowedIpcSender(event);
    const parsed = StartRequestSchema.parse(input);
    return ScanSchema.parse(await backendRequest('/api/v1/scanner/scans', 'POST', parsed));
  });
  ipcMain.handle('etd:cancel-scan', async (event, input: unknown) => {
    allowedIpcSender(event);
    const parsed = CancelRequestSchema.parse(input);
    return CancelResponseSchema.parse(await backendRequest(
      `/api/v1/scanner/scans/${encodeURIComponent(parsed.scan_id)}/cancel`, 'POST', {},
    ));
  });
  ipcMain.handle('etd:get-periodic', async (event) => {
    allowedIpcSender(event);
    return PeriodicSchema.parse(await backendRequest('/api/v1/scanner/periodic'));
  });
  ipcMain.handle('etd:configure-periodic', async (event, input: unknown) => {
    allowedIpcSender(event);
    const parsed = PeriodicSchema.parse(input);
    return PeriodicSchema.parse(await backendRequest('/api/v1/scanner/periodic', 'PUT', parsed));
  });
  // Allow only the explicitly staged academic evaluation, never standard packages.
  const experimentalSender = (event: Electron.IpcMainInvokeEvent) => {
    allowedIpcSender(event);
    if ((app.isPackaged && !academicEdition()) || process.env.ETD_APP_ENV === 'production') throw new Error('EXPERIMENTAL_DEVELOPMENT_ONLY');
  };
  ipcMain.handle('etd:experimental-runtime', async event => {
    allowedIpcSender(event);
    if (app.isPackaged || process.env.ETD_APP_ENV === 'production') return null;
    const profile = activeProfile;
    const value = ExperimentalRuntime.parse(await backendRequest('/api/v1/experimental-runtime'));
    if (profile !== activeProfile || !identity?.localAllowed()) throw new Error('AUTH_SESSION_EXPIRED');
    return value;
  });
  ipcMain.handle('etd:experimental-publication', async event => {
    experimentalSender(event);
    return ExperimentalPublication.parse(await backendRequest('/api/v1/model/experimental/publication'));
  });
  ipcMain.handle('etd:experimental-publication-set', async (event, input: unknown) => {
    experimentalSender(event);
    const profile = activeProfile;
    const value = ExperimentalPublication.parse(await backendRequest('/api/v1/model/experimental/publication','POST',ExperimentalAuto.parse(input)));
    if (profile !== activeProfile || !identity?.localAllowed()) throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
    return value;
  });
  ipcMain.handle('etd:experimental-status', async event => {
    experimentalSender(event);
    return ExperimentalStatus.parse(await backendRequest('/api/v1/model/experimental/status'));
  });
  ipcMain.handle('etd:experimental-load', async event => {
    experimentalSender(event);
    return ExperimentalStatus.parse(await backendRequest('/api/v1/model/experimental/load', 'POST', {}));
  });
  ipcMain.handle('etd:experimental-analyze', async (event, input: unknown) => {
    experimentalSender(event);
    const request = ExperimentalAnalysisRequest.parse(input);
    const result = ExperimentalAnalysisResult.parse(await backendRequest('/api/v1/model/experimental/analyze', 'POST', request));
    if (result.observation_id !== request.observation_id) throw new Error('EXPERIMENTAL_RESULT_MISMATCH');
    return result;
  });
  ipcMain.handle('etd:experimental-auto-status', async event => {
    experimentalSender(event);
    return ExperimentalAuto.parse(await backendRequest('/api/v1/model/experimental/auto'));
  });
  ipcMain.handle('etd:experimental-auto-set', async (event, input: unknown) => {
    experimentalSender(event);
    return ExperimentalAuto.parse(await backendRequest('/api/v1/model/experimental/auto', 'POST', ExperimentalAuto.parse(input)));
  });
  ipcMain.handle('etd:candidate-monitor-start', async (event,input:unknown)=>{
    experimentalSender(event);
    const profile=activeProfile;
    const result=CandidateMonitorActivation.parse(await backendRequest('/api/v1/model/experimental/candidate-monitor/start','POST',CandidateMonitorStart.parse(input)));
    if(profile!==activeProfile || !identity?.localAllowed()) throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
    return result;
  });
  ipcMain.handle('etd:candidate-monitor-poll', async (event,input:unknown)=>{
    experimentalSender(event);
    const profile=activeProfile;
    const result=CandidateMonitorSnapshot.nullable().parse(await backendRequest('/api/v1/model/experimental/candidate-monitor/poll','POST',CandidateMonitorToken.parse(input)));
    if(profile!==activeProfile || !identity?.localAllowed()) throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
    return result;
  });
  ipcMain.handle('etd:candidate-monitor-stop', async (event,input:unknown)=>{
    experimentalSender(event);
    return CandidateMonitorStopped.parse(await backendRequest('/api/v1/model/experimental/candidate-monitor/stop','POST',CandidateMonitorToken.parse(input)));
  });
  ipcMain.handle('etd:experimental-batch', async (event, input: unknown) => {
    experimentalSender(event);
    return ExperimentalBatchResult.parse(await backendRequest('/api/v1/model/experimental/batch', 'POST', ExperimentalBatchRequest.parse(input)));
  });
  async function experimentalHistory(input: unknown, admin = false) {
    const profile = activeProfile;
    const args = ExperimentalHistoryRequest.parse(input);
    const query = new URLSearchParams({limit:String(args.limit), offset:String(args.offset)});
    if (args.scan_id) query.set('scan_id',args.scan_id);
    if (args.observation_id) query.set('observation_id',args.observation_id);
    if (args.alerts_only) query.set('alerts_only','true');
    if (args.query) query.set('query',args.query);
    if (args.result) query.set('result',args.result);
    const root = admin ? '/api/v1/model/experimental/history' : '/api/v1/experimental-results';
    const result = ExperimentalHistoryPage.parse(await backendRequest(`${root}?${query}`));
    if (profile !== activeProfile || !identity?.localAllowed()) throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
    if ((args.scan_id && result.items.some(item => item.analysis.scan_id !== args.scan_id)) ||
        (args.observation_id && result.items.some(item => item.analysis.observation_id !== args.observation_id))) throw new Error('EXPERIMENTAL_RESULT_MISMATCH');
    return result;
  }
  ipcMain.handle('etd:experimental-history', async (event, input: unknown) => {
    allowedIpcSender(event);
    if ((app.isPackaged && (!academicEdition() || ExperimentalHistoryRequest.parse(input).administrative !== true)) || process.env.ETD_APP_ENV === 'production') return {supported:false,total:0,items:[]};
    experimentalSender(event);
    return experimentalHistory(input, ExperimentalHistoryRequest.parse(input).administrative === true);
  });
  ipcMain.handle('etd:experimental-export-history', async (event, input: unknown) => {
    experimentalSender(event);
    const profile = activeProfile;
    const args = ExperimentalHistoryRequest.parse(input);
    // Obtain a signed administrative grant for the actual data query.
    const page = await experimentalHistory(args, true);
    const chosen = await dialog.showSaveDialog(mainWindow!, {
      defaultPath:'etd-resultados-experimentais.json', filters:[{name:'JSON',extensions:['json']}],
    });
    if (chosen.canceled || !chosen.filePath) return {saved:false};
    experimentalSender(event);
    if (profile !== activeProfile) throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
    if (path.extname(chosen.filePath).toLowerCase() !== '.json') throw new Error('REPORT_EXTENSION_MISMATCH');
    // Reauthorize after the save dialog, which can stay open for a long time.
    const fresh = await experimentalHistory(args, true);
    const content = JSON.stringify({mode:'EXPLORATORY',scientific_approved:false,production_approved:false,
      exported_at_utc:new Date().toISOString(),filter:args,total:fresh.total,items:fresh.items},null,2);
    if (fresh.items.length === 0 || page.items.length === 0) throw new Error('EXPERIMENTAL_EMPTY_EXPORT');
    await fs.writeFile(chosen.filePath,content,{flag:'wx',mode:0o600});
    return {saved:true};
  });
  ipcMain.handle('etd:experimental-evidence', async (event,input:unknown) => {
    experimentalSender(event);
    const profile = activeProfile;
    const args = ExperimentalEvidenceRequest.parse(input);
    const result = ExperimentalEvidencePage.parse(await backendRequest('/api/v1/model/experimental/evidence','POST',args));
    if (profile !== activeProfile || !identity?.localAllowed()) throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
    if (result.items.length !== args.observation_ids.length ||
        result.items.some((row,index)=>row.observation_id!==args.observation_ids[index]))
      throw new Error('EXPERIMENTAL_RESULT_MISMATCH');
    return result;
  });
  ipcMain.handle('etd:candidate-evaluate-page', async (event,input:unknown) => {
    experimentalSender(event);
    const profile=activeProfile;
    const args=CandidatePageRequest.parse(input);
    const result=ExperimentalEvidencePage.parse(await backendRequest('/api/v1/model/experimental/evaluate-page','POST',args));
    if(profile!==activeProfile||!identity?.localAllowed())throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
    if(result.items.length!==args.observation_ids.length||result.items.some((r,i)=>r.observation_id!==args.observation_ids[i]))throw new Error('EXPERIMENTAL_RESULT_MISMATCH');
    return result;
  });
  ipcMain.handle('etd:experimental-correlation-export', async (event,input:unknown) => {
    experimentalSender(event);
    const profile=activeProfile;
    const args=ExperimentalEvidenceRequest.parse(input);
    const route='/api/v1/model/experimental/evidence';
    // Validate access before opening the dialog and again for the actual query.
    const initial=ExperimentalEvidencePage.parse(await backendRequest(route,'POST',args));
    if(profile!==activeProfile||!identity?.localAllowed()||initial.items.length!==args.observation_ids.length||initial.items.some((r,i)=>r.observation_id!==args.observation_ids[i]))throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
    const chosen=await dialog.showSaveDialog(mainWindow!,{defaultPath:'etd-r13-evidencias.json',filters:[{name:'JSON',extensions:['json']}]});
    if(chosen.canceled||!chosen.filePath)return {saved:false};
    experimentalSender(event);
    if(profile!==activeProfile||!identity?.localAllowed())throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
    if(path.extname(chosen.filePath).toLowerCase()!=='.json')throw new Error('REPORT_EXTENSION_MISMATCH');
    const fresh=ExperimentalEvidencePage.parse(await backendRequest(route,'POST',args));
    if(profile!==activeProfile||!identity?.localAllowed()||fresh.items.length!==args.observation_ids.length||fresh.items.some((r,i)=>r.observation_id!==args.observation_ids[i]||r.scan_id!==initial.items[i].scan_id))throw new Error('EXPERIMENTAL_RESULT_MISMATCH');
    await fs.writeFile(chosen.filePath,JSON.stringify({scope:'R13_OBSERVATIONAL_CONTEXT_NOT_ATTACK_VERDICT',engine_version:'R13.1',scientific_approved:false,production_approved:false,exported_at_utc:new Date().toISOString(),items:fresh.items},null,2),{flag:'wx',mode:0o600});
    return {saved:true};
  });
  ipcMain.handle('etd:experimental-unload', async event => {
    experimentalSender(event);
    return ExperimentalStatus.parse(await backendRequest('/api/v1/model/experimental/unload', 'POST', {}));
  });
  ipcMain.handle('etd:model-state', async (event) => {
    allowedIpcSender(event);
    return ModelStateSchema.parse(await backendRequest('/api/v1/model/active'));
  });
  ipcMain.handle('etd:analysis-history', async (event, input: unknown): Promise<{
    items: DetectionResult[]; total: number; limit: number; offset: number;
  }> => {
    allowedIpcSender(event);
    const req = AnalysisHistoryRequestSchema.parse(input);
    const params = new URLSearchParams({ limit: String(req.limit), offset: String(req.offset) });
    if (req.scan_id) params.set('scan_id', req.scan_id);
    return AnalysisPageSchema.parse(await backendRequest(`/api/v1/analyses?${params.toString()}`));
  });
  ipcMain.handle('etd:analysis-details', async (event, input: unknown) => {
    allowedIpcSender(event);
    const parsed = AnalysisIdRequestSchema.parse(input);
    return DetectionSchema.parse(await backendRequest(`/api/v1/analyses/${parsed.analysis_id}`));
  });
  ipcMain.handle('etd:reference-history', async (event): Promise<TrustedReference[]> => {
    allowedIpcSender(event);
    return z.array(ReferenceSchema).parse(await backendRequest('/api/v1/references'));
  });
  ipcMain.handle('etd:reference-monitor-latest', async (event, input:unknown) => {
    allowedIpcSender(event);
    const profile = activeProfile;
    const args = ReferenceMonitorRequest.parse(input);
    const query = new URLSearchParams(args);
    const result = ReferenceMonitorSnapshotSchema.nullable().parse(await backendRequest(`/api/v1/references/monitor/latest?${query}`));
    if (profile !== activeProfile || !identity?.localAllowed()) throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
    return result;
  });
  ipcMain.handle('etd:reference-monitor-export', async (event,input:unknown) => {
    allowedIpcSender(event);
    const profile=activeProfile;
    const {scan_id}=z.object({scan_id:z.string().uuid()}).strict().parse(input);
    const route=`/api/v1/references/monitor/scans/${scan_id}`;
    await authorizeLocalAdmin('models','GET',route,'');
    const chosen=await dialog.showSaveDialog(mainWindow!,{defaultPath:`etd-comparacao-${scan_id}.json`,filters:[{name:'JSON',extensions:['json']}]});
    if(chosen.canceled||!chosen.filePath)return {saved:false};
    if(profile!==activeProfile||!identity?.localAllowed())throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
    if(path.extname(chosen.filePath).toLowerCase()!=='.json')throw new Error('REPORT_EXTENSION_MISMATCH');
    // Fetch again under a fresh grant; never trust a renderer-supplied result.
    const snapshot=ReferenceMonitorSnapshotSchema.parse(await backendRequest(route));
    if(profile!==activeProfile||!identity?.localAllowed()||snapshot.scan_id!==scan_id)throw new Error('ADMIN_AUTH_CONTEXT_CHANGED');
    const result={scope:'CURRENT_REFERENCE_COMPARISON_NOT_ATTACK_VERDICT',scientific_approved:false,production_approved:false,
      exported_at_utc:new Date().toISOString(),snapshot};
    await fs.writeFile(chosen.filePath,JSON.stringify(result,null,2),{flag:'wx',mode:0o600});
    return {saved:true};
  });
  ipcMain.handle('etd:reference-compare', async (event, input:unknown) => {
    allowedIpcSender(event);
    const {observation_id}=ReferenceComparisonRequest.parse(input);
    return ReferenceComparisonSchema.parse(await backendRequest(`/api/v1/references/observations/${observation_id}/compare`));
  });
  ipcMain.handle('etd:reference-manage', async (event, input:unknown) => {
    allowedIpcSender(event);
    const {limit,offset}=ReferencePageRequest.parse(input);
    return ReferencePageSchema.parse(await backendRequest(`/api/v1/references/manage?limit=${limit}&offset=${offset}`));
  });
  ipcMain.handle('etd:reference-approve', async (event, input:unknown) => {
    allowedIpcSender(event);
    return ReferenceEntrySchema.parse(await backendRequest('/api/v1/references','POST',ReferenceApprovalSchema.parse(input)));
  });
  ipcMain.handle('etd:reference-revoke', async (event, input:unknown) => {
    allowedIpcSender(event);
    const {reference_id,confirmation}=ReferenceRevokeSchema.parse(input);
    return ReferenceEntrySchema.parse(await backendRequest(`/api/v1/references/${reference_id}/revoke`,'POST',{confirmation}));
  });
  ipcMain.handle('etd:analyze-scan', async (event, input: unknown) => {
    allowedIpcSender(event);
    const parsed = IdRequestSchema.parse(input);
    return ScanAnalysisSummarySchema.parse(await backendRequest(
      `/api/v1/analysis/scans/${parsed.scan_id}`, 'POST', {},
    ));
  });
  ipcMain.handle('etd:list-networks', async (event, options: unknown): Promise<ObservationsPage> => {
    allowedIpcSender(event);
    const { limit, offset } = z.object({ limit: SCAN_LIMIT, offset: SCAN_OFFSET }).strict().parse(options);
    return ObservationPageSchema.parse(await backendRequest(`/api/v1/networks?limit=${limit}&offset=${offset}`)) as ObservationsPage;
  });
}

async function createMainWindow(): Promise<void> {
  const renderer = selectRenderer();
  mainWindow = new BrowserWindow({
    width: 930, height: 650, minWidth: 640, minHeight: 440,
    backgroundColor: '#FAFAFA', show: false,
    icon: path.join(rendererRoot, 'brand', process.platform === 'win32' ? 'app-icon.ico' : 'app-icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      nodeIntegration: false,
      contextIsolation: true,
      sandbox: true,
      webSecurity: true,
      devTools: !app.isPackaged && process.env.ETD_APP_ENV !== 'production',
      additionalArguments: academicEdition() ? ['--etd-academic-evaluation'] : [],
    },
  });
  mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  mainWindow.webContents.on('will-attach-webview', event => event.preventDefault());
  mainWindow.webContents.on('will-navigate', (event) => event.preventDefault());
  // The renderer is local-only. HTTP(S) resources are disallowed outside the
  // strictly opt-in localhost Vite development origin (never in packaged builds).
  mainWindow.webContents.session.webRequest.onBeforeRequest({urls:['http://*/*','https://*/*']},
    (details, callback) => {
      let permitted = false;
      if (!app.isPackaged && process.env.ETD_APP_ENV !== 'production' && rendererOrigin) {
        try { permitted = new URL(details.url).origin === rendererOrigin; } catch { /* deny */ }
      }
      callback({cancel: !permitted});
    });
  mainWindow.once('ready-to-show', () => mainWindow?.show());
  if (renderer.url) await mainWindow.loadURL(renderer.url);
  else if (renderer.file) await mainWindow.loadFile(renderer.file);
}

function stopProfileBackend(): void {
  technicalAdmin = false;
  backend?.kill();
  backend = undefined;
  backendSecret = undefined;
  importGateSecret = undefined;
  backendPort = undefined;
  activeProfile = undefined;
}
async function activateProfile(status: AuthStatus): Promise<void> {
  const accountId = status.account?.id;
  if (!identity?.localAllowed() || !accountId) {stopProfileBackend();return;}
  if (activeProfile === accountId && backend && backendPort && backend.exitCode===null && !backend.killed) return;
  stopProfileBackend();
  try { await prepareBackend(accountId);activeProfile = accountId; }
  catch(error) { stopProfileBackend();throw error; }
}
function shutdownBackend(): void {
  if (stopping) return;
  stopping = true;
  identity?.cancelGoogle();
  stopProfileBackend();
}

// Only the lock owner may initialize identity, backend, IPC and renderer.
// A Windows protocol launch forwards argv to the existing instance; the
// losing process must not register any startup or shutdown lifecycle hooks.
const singleInstance = app.requestSingleInstanceLock();
if (!singleInstance) app.quit();
else {
  // Windows/Linux can open the protocol while the application is not running.
  // Keep the URL out of logs and wait until secure identity is initialized.
  const startupRedirect = authRedirectFromArguments(process.argv);
  if (startupRedirect) pendingDeepLinks.push(startupRedirect);
  app.on('second-instance', (_event, commandLine) => {
    const url = authRedirectFromArguments(commandLine);
    if (url) receiveAuthRedirect(url);
    if (mainWindow?.isMinimized()) mainWindow.restore();
    mainWindow?.focus();
  });
  app.on('open-url', (event, url) => {event.preventDefault();receiveAuthRedirect(url);});
  app.whenReady().then(async () => {
    session.defaultSession.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
    session.defaultSession.setPermissionCheckHandler(() => false);
    try {
      identity = new DesktopIdentity();
      await identity.initialize();
      const initialState = await identity.status();
      if (identity.localAllowed()) await activateProfile(initialState);
      registerIpc();
      await createMainWindow();
      // Process cold-start deep links only after IPC and the trusted window exist.
      identityReady=true;
      for (const url of pendingDeepLinks.splice(0)) receiveAuthRedirect(url);
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'Unknown startup failure';
      dialog.showErrorBox('Evil Twin Detector — inicialização', reason);
      shutdownBackend();
      app.quit();
    }
  }).catch((error) => {
    console.error('Desktop initialization error:', error instanceof Error ? error.name : 'unknown');
    shutdownBackend();
    app.quit();
  });
  app.on('window-all-closed', () => app.quit());
  app.on('before-quit', shutdownBackend);
}
