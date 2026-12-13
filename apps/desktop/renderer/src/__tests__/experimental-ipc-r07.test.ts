import { describe, expect, it } from 'vitest';
import { ExperimentalStatus, ExperimentalAnalysisRequest, ExperimentalAnalysisResult } from '../../../electron/experimental-ipc';

const base = { mode: 'EXPLORATORY', scientific_approved: false, production_approved: false };
const loaded = { ...base, version: '0.1.0', feature_profile: 'radio_frequency_v1',
  features: ['rssi_dbm', 'channel', 'frequency_mhz'],
  thresholds: { one_class_svm: 1.03836289197202, isolation_forest: 0.15952934410458874 } };
const observation_id = '11111111-1111-4111-8111-111111111111';
const scan_id = '22222222-2222-4222-8222-222222222222';
const result = { ...loaded, observation_id, scan_id, missing_reasons: {}, eligibility: 'ELIGIBLE',
  results: {
    one_class_svm: { score: 1.1, threshold: loaded.thresholds.one_class_svm, state: 'ANOMALY_INDICATION' },
    isolation_forest: { score: loaded.thresholds.isolation_forest, threshold: loaded.thresholds.isolation_forest, state: 'NO_ALERT' },
  } };

describe('R07 experimental IPC contracts', () => {
  it('accepts the unloaded status', () => {
    expect(ExperimentalStatus.safeParse({ ...base, available: false, reason_code: 'EXPERIMENTAL_MODEL_NOT_LOADED' }).success).toBe(true);
  });
  it('accepts the loaded status', () => {
    expect(ExperimentalStatus.safeParse({ ...loaded, available: true, reason_code: null }).success).toBe(true);
  });
  it('rejects scientific or production approval', () => {
    for (const key of ['scientific_approved', 'production_approved']) {
      expect(ExperimentalStatus.safeParse({ ...loaded, available: true, reason_code: null, [key]: true }).success).toBe(false);
    }
  });
  it('rejects incompatible feature order', () => {
    expect(ExperimentalStatus.safeParse({ ...loaded, available: true, reason_code: null, features: ['channel', 'rssi_dbm', 'frequency_mhz'] }).success).toBe(false);
  });
  it('accepts only an observation UUID as input', () => {
    expect(ExperimentalAnalysisRequest.safeParse({ observation_id }).success).toBe(true);
    expect(ExperimentalAnalysisRequest.safeParse({ observation_id: 'invalid' }).success).toBe(false);
    expect(ExperimentalAnalysisRequest.safeParse({ observation_id, rssi_dbm: -51 }).success).toBe(false);
    expect(ExperimentalAnalysisRequest.safeParse({ observation_id, path: 'model.joblib' }).success).toBe(false);
  });
  it('accepts scores and the strict threshold equality rule', () => {
    expect(ExperimentalAnalysisResult.safeParse(result).success).toBe(true);
  });
  it('rejects inconsistent score classifications', () => {
    expect(ExperimentalAnalysisResult.safeParse({ ...result, results: { ...result.results,
      isolation_forest: { ...result.results.isolation_forest, state: 'ANOMALY_INDICATION' } } }).success).toBe(false);
  });
  it('rejects a divergent threshold', () => {
    expect(ExperimentalAnalysisResult.safeParse({ ...result, results: { ...result.results,
      one_class_svm: { ...result.results.one_class_svm, threshold: 1.0 } } }).success).toBe(false);
  });
  it('rejects non-finite or incomplete scores', () => {
    expect(ExperimentalAnalysisResult.safeParse({ ...result, results: { ...result.results,
      one_class_svm: { ...result.results.one_class_svm, score: Infinity } } }).success).toBe(false);
    expect(ExperimentalAnalysisResult.safeParse({ ...result, results: { one_class_svm: result.results.one_class_svm } }).success).toBe(false);
  });
  it('accepts an ineligible observation only without scores', () => {
    const invalid = { ...result, eligibility: 'INSUFFICIENT_CONTEXT', missing_reasons: { freshness: 'CACHED_OBSERVATION' } };
    expect(ExperimentalAnalysisResult.safeParse({ ...invalid, results: {} }).success).toBe(true);
    expect(ExperimentalAnalysisResult.safeParse(invalid).success).toBe(false);
  });
});
