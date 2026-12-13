import { describe, expect, it } from 'vitest';
import { MappingSchema } from '../../../electron/import-mapping-schema';

const partialMapping = {
  ssid: 'network_name',
  bssid: 'mac_address',
  captured_at_utc: 'timestamp',
  platform: 'platform',
  interface_id: 'interface',
};

const completeMapping = {
  ...partialMapping,
  signal_dbm: 'rssi',
  channel: 'channel',
  frequency_mhz: 'frequency',
  security_protocol: 'security',
  authentication_type: 'authentication',
  cipher: 'cipher',
};

describe('F07 historical import mapping regression', () => {
  it('accepts an empty mapping for staged imports', () => {
    expect(MappingSchema.parse({})).toEqual({});
  });

  it('accepts a partial mapping', () => {
    expect(
      MappingSchema.parse(partialMapping),
    ).toEqual(partialMapping);
  });

  it('accepts a complete mapping', () => {
    expect(
      MappingSchema.parse(completeMapping),
    ).toEqual(completeMapping);
  });

  it('rejects unknown mapping fields', () => {
    expect(
      MappingSchema.safeParse({
        ...partialMapping,
        unknown_field: 'column',
      }).success,
    ).toBe(false);
  });

  it('rejects empty column names', () => {
    expect(
      MappingSchema.safeParse({
        ssid: '',
      }).success,
    ).toBe(false);
  });

  it('rejects column names exceeding 128 characters', () => {
    expect(
      MappingSchema.safeParse({
        ssid: 'x'.repeat(129),
      }).success,
    ).toBe(false);
  });

  it('rejects non-string mapping values', () => {
    expect(
      MappingSchema.safeParse({
        ssid: 123,
      }).success,
    ).toBe(false);
  });

  it('rejects null mapping values', () => {
    expect(
      MappingSchema.safeParse({
        ssid: null,
      }).success,
    ).toBe(false);
  });

  it('rejects arrays instead of mapping objects', () => {
    expect(
      MappingSchema.safeParse([]).success,
    ).toBe(false);
  });
});