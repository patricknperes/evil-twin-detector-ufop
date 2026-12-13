import { expect, it } from 'vitest';
import { ExperimentalStatus, ExperimentalAnalysisResult } from '../../../electron/experimental-ipc';
const model = {mode:'EXPLORATORY', scientific_approved:false, production_approved:false, version:'0.2.0-candidate',
  feature_profile:'radio_frequency_v1', features:['rssi_dbm','channel','frequency_mhz'], thresholds:{one_class_svm:3.4316514739359705}};
const result = {...model, observation_id:'11111111-1111-4111-8111-111111111111',scan_id:'22222222-2222-4222-8222-222222222222',
  missing_reasons:{},eligibility:'ELIGIBLE',results:{one_class_svm:{score:3.4316514739359705,threshold:3.4316514739359705,state:'NO_ALERT'}}};
it('accepts R10 only with SVM and preserves the equality rule',()=>{
  expect(ExperimentalStatus.safeParse({...model,available:true,reason_code:null}).success).toBe(true);
  expect(ExperimentalAnalysisResult.safeParse(result).success).toBe(true);
  expect(ExperimentalAnalysisResult.safeParse({...result,results:{...result.results,isolation_forest:result.results.one_class_svm}}).success).toBe(false);
  expect(ExperimentalAnalysisResult.safeParse({...result,results:{one_class_svm:{...result.results.one_class_svm,state:'ANOMALY_INDICATION'}}}).success).toBe(false);
  expect(ExperimentalAnalysisResult.safeParse({...result,version:'0.1.0'}).success).toBe(false);
});
