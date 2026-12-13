import { describe, expect, it } from 'vitest';
import { ObservationSchema } from '../../../electron/observation-schema';

const observation = {
  observation_id: '11111111-1111-4111-8111-111111111111',
  scan_id: '22222222-2222-4222-8222-222222222222',
  captured_at_utc: '2026-11-29T19:54:08Z',
  platform: 'WINDOWS',
  collector_version: '2.0.0-v22',
  interface_id: 'test-interface',
  ssid: 'ETD_TEST_NETWORK',
  bssid: '02:00:00:00:00:01',
  signal_dbm: -67,
  channel: 161,
  frequency_mhz: 5805,
  security_protocol: 'WPA2',
  authentication_type: 'PSK',
  cipher: 'CCMP',
  is_connected: true,
  raw_metadata: {},
  availability_flags: {},
  quality_flags: [],
  is_cached: false,
};

describe('F07 observation IPC schema regression', () => {
  it('accepts a complete observation returned by the backend', () => {
    expect(ObservationSchema.parse(observation)).toEqual(observation);
  });

  it('preserves the connected state', () => {
    const result = ObservationSchema.parse({
      ...observation,
      is_connected: false,
    });

    expect(result.is_connected).toBe(false);
  });

  it('accepts an unavailable connected state as null', () => {
    const result = ObservationSchema.parse({
      ...observation,
      is_connected: null,
    });

    expect(result.is_connected).toBeNull();
  });

  it('preserves observation quality flags', () => {
    const result = ObservationSchema.parse({
      ...observation,
      quality_flags: ['SCAN_CACHED_OBSERVATION'],
      is_cached: true,
    });

    expect(result.quality_flags).toEqual([
      'SCAN_CACHED_OBSERVATION',
    ]);
  });

  it('rejects an observation without is_connected', () => {
    const { is_connected, ...incomplete } = observation;

    expect(
      ObservationSchema.safeParse(incomplete).success,
    ).toBe(false);
  });

  it('rejects an observation without quality_flags', () => {
    const { quality_flags, ...incomplete } = observation;

    expect(
      ObservationSchema.safeParse(incomplete).success,
    ).toBe(false);
  });

  it('rejects an invalid connected state', () => {
    expect(
      ObservationSchema.safeParse({
        ...observation,
        is_connected: 'true',
      }).success,
    ).toBe(false);
  });

  it('rejects invalid quality flags', () => {
    expect(
      ObservationSchema.safeParse({
        ...observation,
        quality_flags: [123],
      }).success,
    ).toBe(false);
  });

  it('rejects unknown fields to preserve strict validation', () => {
    expect(
      ObservationSchema.safeParse({
        ...observation,
        unexpected_field: true,
      }).success,
    ).toBe(false);
  });
});