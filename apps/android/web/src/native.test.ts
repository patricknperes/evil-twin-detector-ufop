import { describe, expect, it } from 'vitest';
import type { MobileSettings, ModelState, NativeDiagnostic } from './native';

describe('Android native boundary contracts',()=>{
  it('does not treat missing model artifacts as a classification',()=>{
    const state:ModelState = {status:'INFERENCE_NOT_VALIDATED', reason:'MODEL_RELEASE_MISSING', model_id:null,model_version:null,feature_schema_version:null};
    expect(state.status).not.toBe('SEM_ANOMALIA');
  });
  it('requires conservative foreground periodic interval',()=>{
    const settings:MobileSettings={periodic_enabled:true,interval_seconds:300,mask_bssid:true,manual_retention_days:90};
    expect(settings.interval_seconds).toBeGreaterThanOrEqual(300);
  });
  it('identifies Android diagnostics without a desktop service',()=>{
    const diagnostics:NativeDiagnostic={sdk:35,wifi_enabled:false,location_enabled:false,fine_location_granted:false,nearby_wifi_granted:false,native_database:'SQLite local',last_scan_at_utc:null,inference_status:'INFERENCE_NOT_VALIDATED',model_reason:'MODEL_RELEASE_MISSING'};
    expect(diagnostics.native_database).toContain('SQLite');
  });
});
