/** Dedicated schemas for the local-only scientific collection bridge. */
import { z } from 'zod';

const id = z.string().uuid();
const short = z.string().trim().min(1).max(100);
const note = z.string().trim().min(1).max(1000);
const count = z.number().int().nonnegative();
const timestamp = z.string().min(1).max(40);
export const ScienceEnvironmentInput = z.object({
  code: z.string().regex(/^[A-Z0-9][A-Z0-9_-]{0,63}$/), description: note,
}).strict();
export const ScienceAPInput = z.object({
  label: short, ssid: z.string().min(1).max(256),
  bssid: z.string().regex(/^(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}$/),
  authorization_note: note, operator_authorized: z.literal(true),
}).strict();
export const ScienceSessionInput = z.object({
  ap_id: id, label: short, condition: note,
  purpose: z.enum(['PILOT', 'NORMAL_CAMPAIGN', 'CONTROLLED_LAB']),
  interface_id: z.string().min(1).max(128), target_scans: z.number().int().min(1).max(1000),
  planned_interval_seconds: z.number().int().min(120).max(86400),
}).strict();
export const ScienceEnvironmentId = z.object({ environment_id: id }).strict();
export const ScienceAPRequest = ScienceEnvironmentId.extend({ ap: ScienceAPInput }).strict();
export const ScienceSessionRequest = ScienceEnvironmentId.extend({ session: ScienceSessionInput }).strict();
export const ScienceCloseRequest = z.object({
  session_id: id, action: z.enum(['FINISHED', 'CANCELLED']), confirm: z.literal(true),
}).strict();
export const ScienceEnvironment = ScienceEnvironmentInput.extend({ environment_id: id, created_at_utc: timestamp }).strict();
export const ScienceAP = z.object({
  ap_id: id, environment_id: id, label: short, ssid: z.string(), masked_bssid: z.string(),
  authorization_note: note, created_at_utc: timestamp,
  normality_evidence: z.literal('UNVERIFIED'), authorization: z.literal('OPERATOR_DECLARED'),
}).strict();
const ScienceProgress = z.object({
  total_scans: count, completed_scans: count, pending_scans: count, failed_or_cancelled_scans: count,
  matched_scans: count, missing_scans: count, multiple_match_scans: count,
  other_bssid_scans: count, target_observations: count, quality_flagged_observations: count,
  channels: z.array(z.number().int()), frequencies_mhz: z.array(z.number().int()), security_protocols: z.array(z.string()),
}).strict();
const ScienceExportState = z.discriminatedUnion('status', [
  z.object({ status: z.literal('EXPORTED'), file_path: z.string(), report_path: z.string(), records: count,
    sha256: z.string().regex(/^[a-f0-9]{64}$/),
    experimental_session_digest: z.string().regex(/^[a-f0-9]{64}$/),
    session_purpose: z.enum(['PILOT','NORMAL_CAMPAIGN','CONTROLLED_LAB','LEGACY_UNCLASSIFIED']) }).strict(),
  z.object({ status: z.enum(['NOT_EXPORTED', 'KEY_REQUIRED', 'KEY_MISMATCH', 'INVALID']) }).strict(),
]);
export const ScienceSession = ScienceSessionInput.extend({
  purpose: z.enum(['PILOT','NORMAL_CAMPAIGN','CONTROLLED_LAB','LEGACY_UNCLASSIFIED']),
  export_state: ScienceExportState.optional(),
  session_id: id, platform: z.enum(['WINDOWS', 'LINUX']), started_at_utc: timestamp, ended_at_utc: timestamp.nullable(),
  status: z.enum(['ACTIVE', 'FINISHED', 'CANCELLED']), source: z.literal('PERIODIC'),
  training_status: z.literal('BLOCKED'), normality_evidence: z.literal('UNVERIFIED'),
  progress: ScienceProgress, source_state: z.enum(['LIVE', 'UNCHANGED', 'CHANGED_OR_REMOVED']),
}).strict();
export const ScienceList = z.object({
  items: z.array(ScienceEnvironment), active_environment_id: id.nullable(), training_status: z.literal('BLOCKED'),
}).strict();
export const ScienceDetails = z.object({
  environment: ScienceEnvironment, access_points: z.array(ScienceAP), sessions: z.array(ScienceSession),
}).strict();

export const ScienceExportRequest = z.object({ session_id: id, confirm: z.literal(true) }).strict();
export const ScienceExportResult = z.object({ file_path: z.string(), report_path: z.string(), records: count,
  experimental_session_digest: z.string().regex(/^[a-f0-9]{64}$/),
  session_purpose: z.enum(['PILOT','NORMAL_CAMPAIGN','CONTROLLED_LAB','LEGACY_UNCLASSIFIED']),
  sha256: z.string().regex(/^[a-f0-9]{64}$/), integrity: z.literal('OK'), training_status: z.literal('BLOCKED') }).strict();
export type ScientificSession = z.infer<typeof ScienceSession>;
export interface ScientificActions {
  list: () => Promise<z.infer<typeof ScienceList>>;
  details: (input: z.infer<typeof ScienceEnvironmentId>) => Promise<z.infer<typeof ScienceDetails>>;
  createEnvironment: (input: z.infer<typeof ScienceEnvironmentInput>) => Promise<z.infer<typeof ScienceEnvironment>>;
  createAP: (input: z.infer<typeof ScienceAPRequest>) => Promise<z.infer<typeof ScienceAP>>;
  startSession: (input: z.infer<typeof ScienceSessionRequest>) => Promise<ScientificSession>;
  exportSession: (input: z.infer<typeof ScienceExportRequest>) => Promise<z.infer<typeof ScienceExportResult>>;
  closeSession: (input: z.infer<typeof ScienceCloseRequest>) => Promise<ScientificSession>;
}
