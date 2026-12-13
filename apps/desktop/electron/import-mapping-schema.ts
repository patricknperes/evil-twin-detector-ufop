import { z } from 'zod';

const ImportFields = z.enum([
  'ssid',
  'bssid',
  'captured_at_utc',
  'platform',
  'interface_id',
  'signal_dbm',
  'channel',
  'frequency_mhz',
  'security_protocol',
  'authentication_type',
  'cipher',
]);

export const MappingSchema = z.partialRecord(
  ImportFields,
  z.string().min(1).max(128),
);