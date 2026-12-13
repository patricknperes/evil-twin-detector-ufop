/** Aggregate context only; no identifiers or private raw metadata. */
import { z } from 'zod';
export const CorrelationSchema=z.object({
  version:z.literal('R13.1'),evaluated_at_utc:z.string(),quality:z.enum(['COMPARABLE','INSUFFICIENT']),scope_complete:z.boolean(),
  peer_bssids:z.number().int().min(0).max(8192),peer_config_conflicts:z.number().int().min(0).max(8192),
  prior_scans:z.number().int().min(0).max(12),comparable_ap_scans:z.number().int().min(0).max(12),peer_conflict_scans:z.number().int().min(0).max(13),
  historical_changes:z.array(z.enum(['PROTOCOL','AUTHENTICATION','CIPHER','BEACON_INTERVAL','PMF','TECHNICAL_PROFILE'])).max(6),
  technical_comparison:z.enum(['MATCH','DIFFERENT','UNAVAILABLE']),pmf:z.enum(['REQUIRED','CAPABLE','NOT_CAPABLE','UNAVAILABLE']),
  rssi_samples:z.number().int().min(0).max(12),rssi_median_dbm:z.number().finite().nullable(),rssi_mad_db:z.number().finite().nonnegative().nullable(),rssi_deviation_db:z.number().finite().nullable(),
  history_hours:z.literal(24),history_limit:z.literal(12),
}).strict().refine(v=>v.peer_config_conflicts<=v.peer_bssids && v.comparable_ap_scans<=v.prior_scans && v.rssi_samples<=v.comparable_ap_scans && v.peer_conflict_scans<=v.comparable_ap_scans+1);
export type Correlation=z.infer<typeof CorrelationSchema>;
