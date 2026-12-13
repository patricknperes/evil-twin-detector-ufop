import { z } from 'zod';

export const ObservationSchema = z.object({
  observation_id: z.string().uuid(),
  scan_id: z.string().uuid(),
  captured_at_utc: z.string(),
  platform: z.enum(['WINDOWS', 'LINUX', 'ANDROID']),
  collector_version: z.string(),
  interface_id: z.string(),
  ssid: z.string().nullable(),
  bssid: z.string().nullable(),
  signal_dbm: z.number().nullable(),
  channel: z.number().int().nullable(),
  frequency_mhz: z.number().int().nullable(),
  security_protocol: z.string().nullable(),
  authentication_type: z.string().nullable(),
  cipher: z.string().nullable(),
  is_connected: z.boolean().nullable(),
  raw_metadata: z.record(z.string(), z.unknown()),
  availability_flags: z.record(z.string(), z.string()),
  quality_flags: z.array(z.string()),
  is_cached: z.boolean().nullable(),
}).strict();