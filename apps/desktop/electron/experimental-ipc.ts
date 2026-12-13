/** Dedicated local-only contracts for exploratory model inference. */
import { z } from 'zod';
import { ReferenceComparisonSchema } from './reference-ipc';
import { CorrelationSchema } from './correlation-ipc';

const id = z.string().uuid();
const thresholds = z.object({
  one_class_svm: z.number().finite(),
  isolation_forest: z.number().finite(),
}).strict();
const exploratory = z.object({
  mode: z.literal('EXPLORATORY'),
  scientific_approved: z.literal(false),
  production_approved: z.literal(false),
}).strict();
const baseModel = exploratory.extend({
  feature_profile: z.literal('radio_frequency_v1'),
  features: z.tuple([z.literal('rssi_dbm'), z.literal('channel'), z.literal('frequency_mhz')]),
}).strict();
const model = baseModel.extend({version:z.literal('0.1.0'), thresholds}).strict();
const candidate = baseModel.extend({version:z.literal('0.2.0-candidate'), thresholds:z.object({one_class_svm:z.number().finite()}).strict()}).strict();

export const ExperimentalStatus = z.union([
  exploratory.extend({
    available: z.literal(false),
    reason_code: z.literal('EXPERIMENTAL_MODEL_NOT_LOADED'),
  }).strict(),
  model.extend({
    available: z.literal(true),
    reason_code: z.null(),
  }).strict(),
  candidate.extend({available:z.literal(true),reason_code:z.null()}).strict(),
]);

export const ExperimentalAnalysisRequest = z.object({ observation_id: id }).strict();
const score = z.object({
  score: z.number().finite(),
  threshold: z.number().finite(),
  state: z.enum(['ANOMALY_INDICATION', 'NO_ALERT']),
}).strict();
const common = {
  observation_id: id,
  scan_id: id,
  missing_reasons: z.record(z.string(), z.string()),
};
const analysis = model.extend(common).strict();
const candidateAnalysis = candidate.extend(common).strict();

export const ExperimentalAnalysisResult = z.union([
  analysis.extend({
    eligibility: z.literal('ELIGIBLE'),
    results: z.object({ one_class_svm: score, isolation_forest: score }).strict(),
  }).strict(),
  analysis.extend({
    eligibility: z.enum(['INSUFFICIENT_CONTEXT', 'INCOMPATIBLE_SCHEMA',
      'MISSING_REQUIRED_FEATURE', 'COLLECTION_ERROR']),
    results: z.object({}).strict(),
  }).strict(),
  candidateAnalysis.extend({eligibility:z.literal('ELIGIBLE'),results:z.object({one_class_svm:score}).strict()}).strict(),
  candidateAnalysis.extend({eligibility:z.enum(['INSUFFICIENT_CONTEXT','INCOMPATIBLE_SCHEMA','MISSING_REQUIRED_FEATURE','COLLECTION_ERROR']),results:z.object({}).strict()}).strict(),
]).superRefine((value, ctx) => {
  if (value.eligibility !== 'ELIGIBLE') return;
  for (const name of ['one_class_svm', 'isolation_forest'] as const) {
    if (name === 'isolation_forest' && value.version === '0.2.0-candidate') continue;
    const result = name === 'one_class_svm' ? value.results.one_class_svm : value.version === '0.1.0' ? value.results.isolation_forest : undefined;
    const threshold = name === 'one_class_svm' ? value.thresholds.one_class_svm : value.version === '0.1.0' ? value.thresholds.isolation_forest : undefined;
    if (!result) continue;
    if (result.threshold !== threshold) {
      ctx.addIssue({ code: 'custom', path: ['results', name, 'threshold'],
        message: 'Score threshold must match the frozen model threshold' });
    }
    const expected = result.score > result.threshold ? 'ANOMALY_INDICATION' : 'NO_ALERT';
    if (result.state !== expected) {
      ctx.addIssue({ code: 'custom', path: ['results', name, 'state'],
        message: 'State must follow the strict score > threshold rule' });
    }
  }
});

export const ExperimentalPublication = z.object({enabled:z.boolean(), authorized_count:z.number().int().min(0).max(4096)}).strict().refine(v=>v.enabled === (v.authorized_count>0));
export const ExperimentalRuntime = z.object({available:z.boolean(), automatic:z.boolean(), shared:z.boolean()}).strict().refine(v=>!v.automatic || v.available);

export const CandidateMonitorStart = z.object({interface_id:z.string().min(1).max(128), confirmation:z.literal('AUTHORIZED_EXPERIMENTAL_PERIODIC')}).strict();
export const CandidateMonitorToken = z.object({token:id}).strict();
export const CandidateMonitorActivation = CandidateMonitorToken.extend({started_at_utc:z.string()}).strict();
const count = z.number().int().nonnegative();
export const CandidateMonitorSnapshot = z.object({scan_id:id,finished_at_utc:z.string(),version:z.literal('0.2.0-candidate'),total:count,newly_analyzed:count,already_recorded:count,skipped_unauthorized:count,eligible:count,indications:count}).strict().refine(v=>v.total===v.newly_analyzed+v.already_recorded+v.skipped_unauthorized&&v.eligible<=v.newly_analyzed+v.already_recorded&&v.indications<=v.eligible);
export const CandidateMonitorStopped = z.object({stopped:z.literal(true)}).strict();
export interface CandidateMonitorActions {
  start:(input:z.infer<typeof CandidateMonitorStart>)=>Promise<z.infer<typeof CandidateMonitorActivation>>;
  poll:(input:z.infer<typeof CandidateMonitorToken>)=>Promise<z.infer<typeof CandidateMonitorSnapshot>|null>;
  stop:(input:z.infer<typeof CandidateMonitorToken>)=>Promise<z.infer<typeof CandidateMonitorStopped>>;
}
export const ExperimentalEvidenceRequest = z.object({observation_ids:z.array(id).min(1).max(20)}).strict()
  .refine(v=>new Set(v.observation_ids).size===v.observation_ids.length);
export const CandidatePageRequest = z.object({observation_ids:z.array(id).min(1).max(20),confirmation:z.literal('AUTHORIZED_EXPERIMENTAL_PAGE')}).strict()
  .refine(v=>new Set(v.observation_ids).size===v.observation_ids.length);
export const ExperimentalEvidenceRowSchema = z.object({
  observation_id:id, scan_id:id,
  candidate:z.object({analysis:ExperimentalAnalysisResult,analyzed_at_utc:z.string()}).strict().nullable(),
  candidate_state:z.enum(['SCORED','INELIGIBLE','NOT_AUTHORIZED','NOT_LOADED','NOT_ANALYZED','SCAN_NOT_COMPLETED']).optional(),
  reference:ReferenceComparisonSchema.nullable(),
  correlation:CorrelationSchema.optional(),
  reference_persistence:z.object({prior_comparable:z.number().int().min(0).max(12),prior_divergent:z.number().int().min(0).max(12),complete:z.boolean()}).strict().refine(v=>v.prior_divergent<=v.prior_comparable).nullable().optional(),
  observed_configuration:z.object({security_protocol:z.string().nullable(),authentication_type:z.string().nullable(),cipher:z.string().nullable(),is_cached:z.boolean().nullable()}).strict().optional(),
}).strict().refine(row=>
  (!row.candidate || (row.candidate.analysis.version==='0.2.0-candidate' &&
    row.candidate.analysis.observation_id===row.observation_id && row.candidate.analysis.scan_id===row.scan_id)) &&
  (!row.reference || (row.reference.observation_id===row.observation_id && row.reference.scan_id===row.scan_id)) &&
  (!row.candidate_state || (row.candidate ? row.candidate_state===(row.candidate.analysis.eligibility==='ELIGIBLE'?'SCORED':'INELIGIBLE') : !['SCORED','INELIGIBLE'].includes(row.candidate_state))),
  {message:'Evidence identity or model mismatch'});
export const ExperimentalEvidencePage = z.object({items:z.array(ExperimentalEvidenceRowSchema).min(1).max(20)}).strict()
  .refine(v=>new Set(v.items.map(row=>row.observation_id)).size===v.items.length);
export type ExperimentalEvidenceRow = z.infer<typeof ExperimentalEvidenceRowSchema>;
export type ExperimentalEvidence = z.infer<typeof ExperimentalEvidencePage>;
export interface ExperimentalActions {
  evidence?: (input:z.infer<typeof ExperimentalEvidenceRequest>)=>Promise<ExperimentalEvidence>;
  evaluatePage?: (input:z.infer<typeof CandidatePageRequest>)=>Promise<ExperimentalEvidence>;
  exportCorrelation?: (input:z.infer<typeof ExperimentalEvidenceRequest>)=>Promise<{saved:boolean}>;
  candidateMonitor?:CandidateMonitorActions;
  publication: () => Promise<z.infer<typeof ExperimentalPublication>>;
  setPublication: (input: z.infer<typeof ExperimentalAuto>) => Promise<z.infer<typeof ExperimentalPublication>>;
  runtime: () => Promise<z.infer<typeof ExperimentalRuntime> | null>;
  status: () => Promise<z.infer<typeof ExperimentalStatus>>;
  load: () => Promise<z.infer<typeof ExperimentalStatus>>;
  analyze: (input: z.infer<typeof ExperimentalAnalysisRequest>) => Promise<z.infer<typeof ExperimentalAnalysisResult>>;
  unload: () => Promise<z.infer<typeof ExperimentalStatus>>;
  autoStatus: () => Promise<z.infer<typeof ExperimentalAuto>>;
  setAuto: (input: z.infer<typeof ExperimentalAuto>) => Promise<z.infer<typeof ExperimentalAuto>>;
  batch: (input: z.infer<typeof ExperimentalBatchRequest>) => Promise<z.infer<typeof ExperimentalBatchResult>>;
  history: (input: z.infer<typeof ExperimentalHistoryRequest>) => Promise<z.infer<typeof ExperimentalHistoryPage>>;
  exportHistory: (input: z.infer<typeof ExperimentalHistoryRequest>) => Promise<{saved:boolean}>;
}

export const ExperimentalAuto = z.object({enabled: z.boolean()}).strict();
export const ExperimentalBatchRequest = z.object({scan_id: id}).strict();
export const ExperimentalBatchResult = z.object({processed:z.number().int().nonnegative(), skipped_unauthorized:z.number().int().nonnegative()}).strict();
export const ExperimentalHistoryRequest = z.object({limit:z.number().int().min(1).max(200), offset:z.number().int().nonnegative(), scan_id:id.optional(), observation_id:id.optional(), alerts_only:z.boolean().optional(), query:z.string().max(128).optional(), result:z.enum(["NO_ALERT","ANOMALY_INDICATION","INSUFFICIENT"]).optional(), administrative:z.literal(true).optional()}).strict();
export const ExperimentalHistoryPage = z.object({supported:z.literal(false).optional(),total:z.number().int().nonnegative(), items:z.array(z.object({
  analysis:ExperimentalAnalysisResult, analyzed_at_utc:z.string(), ssid:z.string().nullable(),
  rssi_dbm:z.number().finite().nullable(), channel:z.number().int().nullable(),
}).strict())}).strict();
