import { z } from 'zod';

export const ReferenceApprovalSchema = z.object({
  interface_id:z.string().min(1).max(128),
  ssid:z.string().min(1).max(32),
  allowed_bssids:z.array(z.string().regex(/^(?:[0-9a-f]{2}:){5}[0-9a-f]{2}$/i)).min(1).max(64),
  expected_security:z.array(z.string().trim().min(1).max(80)).min(1).max(16),
  confirmation:z.literal('APPROVE_VERIFIED_LOCAL_APS'),
}).strict();
export const ReferenceRevokeSchema = z.object({
  reference_id:z.string().uuid(), confirmation:z.literal('REVOKE_REFERENCE'),
}).strict();
export const ReferencePageRequest = z.object({
  limit:z.number().int().min(1).max(100), offset:z.number().int().min(0).max(1000000),
}).strict();

export const ReferenceComparisonRequest = z.object({observation_id:z.string().uuid()}).strict();
export const ReferenceComparisonSchema = z.object({
  observation_id:z.string().uuid(), scan_id:z.string().uuid(), compared_at_utc:z.string(),
  reference_id:z.string().uuid().nullable(), reference_version:z.string().nullable(),
  reference_approved_at_utc:z.string().nullable(),
  status:z.enum(['MATCH','DIFFERENT','NO_REFERENCE','INSUFFICIENT_CONTEXT']),
  reasons:z.array(z.enum(['SSID_UNAVAILABLE','NO_ACTIVE_REFERENCE','REFERENCE_CONTEXT_DIFFERENT',
    'OBSERVATION_PRECEDES_REFERENCE','FRESHNESS_NOT_CONFIRMED','QUALITY_FLAGS_PRESENT','IDENTITY_FIELDS_MISSING',
    'BSSID_NOT_IN_APPROVED_REFERENCE','SECURITY_DIFFERS_FROM_APPROVED_REFERENCE'])),
}).strict();
export type ReferenceComparison = z.infer<typeof ReferenceComparisonSchema>;

// Read-only snapshot of new completed scans; no model invocation.
export const ReferenceMonitorRequest = z.object({
  interface_id:z.string().min(1).max(128), after:z.string().datetime(),
}).strict();
export const ReferenceMonitorSnapshotSchema = z.object({
  scan_id:z.string().uuid(), source:z.enum(['MANUAL','PERIODIC']),
  requested_at_utc:z.string(), finished_at_utc:z.string(), compared_at_utc:z.string(),
  counts:z.object({MATCH:z.number().int().nonnegative(),DIFFERENT:z.number().int().nonnegative(),
    NO_REFERENCE:z.number().int().nonnegative(),INSUFFICIENT_CONTEXT:z.number().int().nonnegative()}).strict(),
  total:z.number().int().nonnegative(),
  divergences:z.array(ReferenceComparisonSchema.extend({ssid:z.string(),status:z.literal('DIFFERENT')})).max(20),
}).strict().refine(value=>Object.values(value.counts).reduce((a,b)=>a+b,0)===value.total &&
  value.divergences.length===Math.min(value.counts.DIFFERENT,20) &&
  value.divergences.every(row=>row.scan_id===value.scan_id),{message:'Reference monitor snapshot mismatch'});
export type ReferenceMonitorInput = z.infer<typeof ReferenceMonitorRequest>;
export type ReferenceMonitorSnapshot = z.infer<typeof ReferenceMonitorSnapshotSchema>;
