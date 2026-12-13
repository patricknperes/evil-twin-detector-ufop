import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import type { WifiObservation, DetectionResult } from '@etd/contracts';
import type { Correlation } from '../../../electron/correlation-ipc';
import type { ExperimentalEvidenceRow } from '../../../electron/experimental-ipc';
import { NetworkVerdictPanel } from '../modules/networks/NetworkVerdictPanel';
const now='2026-12-06T01:00:00Z';
const config={security_protocol:'WPA2',authentication_type:'PSK',cipher:'CCMP',is_cached:false};
const obs:WifiObservation={...config,observation_id:'fixture-o',scan_id:'fixture-s',captured_at_utc:now,platform:'WINDOWS',collector_version:'fixture',interface_id:'fixture-adapter',ssid:'FIXTURE_ONLY',bssid:'02:00:00:00:00:01',signal_dbm:-66,channel:153,frequency_mhz:5765,is_connected:false,raw_metadata:{},availability_flags:{},quality_flags:[]};
const context:Correlation={version:'R13.1',evaluated_at_utc:now,quality:'COMPARABLE',scope_complete:true,peer_bssids:0,peer_config_conflicts:0,prior_scans:5,comparable_ap_scans:5,peer_conflict_scans:0,historical_changes:[],technical_comparison:'MATCH',pmf:'CAPABLE',rssi_samples:5,rssi_median_dbm:-66,rssi_mad_db:1,rssi_deviation_db:0,history_hours:24,history_limit:12};
const details={observation:obs,analyses:[],matching_observations:[],correlation:context};
const row:ExperimentalEvidenceRow={observation_id:obs.observation_id,scan_id:obs.scan_id,correlation:context,observed_configuration:config,candidate:null,candidate_state:'NOT_ANALYZED',reference:{observation_id:obs.observation_id,scan_id:obs.scan_id,compared_at_utc:now,reference_id:'fixture-reference',reference_version:'fixture',reference_approved_at_utc:now,status:'MATCH',reasons:[]}};
const warning:DetectionResult={analysis_id:'fixture-a',observation_id:obs.observation_id,reference_id:'fixture-reference',analyzed_at_utc:now,origin:'LIVE_SCAN',status:'SUSPEITA',eligibility:'ELIGIBLE',anomaly_score:1,threshold:.5,model_id:'fixture-model',model_version:'fixture',artifact_sha256:'fixture',feature_values:{},evidence_codes:[],explanation:'Fixture only',processing_ms:0};
afterEach(cleanup);
describe('R20 presentation only',()=>{
  it('shows compatibility without inventing an SVM result and preserves masking',()=>{
    const view=render(<NetworkVerdictPanel details={details} administrative maskBssid row={row}/>);
    expect(screen.getByRole('heading',{name:'Possível rede legítima'})).toBeTruthy();
    expect(screen.getByText('Sem resultado estatístico verificável')).toBeTruthy();
    expect(view.container.textContent).not.toContain(obs.bssid!);
  });
  it('discards admin evidence for the common profile',()=>{
    render(<NetworkVerdictPanel details={details} administrative={false} maskBssid row={row}/>);
    expect(screen.getByRole('heading',{name:'Rede não verificada'})).toBeTruthy();
    expect(screen.queryByText(/One-Class SVM/)).toBeNull();
    expect(screen.queryByText('Correspondente ao cadastro')).toBeNull();
  });
  it('does not show compatibility for a stale or failed administrative response',()=>{
    const {rerender}=render(<NetworkVerdictPanel details={details} administrative maskBssid row={{...row,observation_id:'other'}}/>);
    expect(screen.queryByRole('heading',{name:'Possível rede legítima'})).toBeNull();
    rerender(<NetworkVerdictPanel details={details} administrative maskBssid row={row} failed/>);
    expect(screen.queryByRole('heading',{name:'Possível rede legítima'})).toBeNull();
    expect(screen.getByText(/Consulta administrativa falhou/)).toBeTruthy();
  });
  it('does not hide an official suspicion behind a compatibility headline',()=>{
    render(<NetworkVerdictPanel details={{...details,analyses:[warning]}} administrative maskBssid row={row}/>);
    expect(screen.getByRole('heading',{name:'Atenção — existe registro oficial de suspeita'})).toBeTruthy();
    expect(screen.queryByRole('heading',{name:'Possível rede legítima'})).toBeNull();
  });
  it('requires a combined identity and configuration divergence for possible Evil Twin',()=>{
    const mismatch:ExperimentalEvidenceRow={...row,reference:{...row.reference!,status:'DIFFERENT',reasons:['BSSID_NOT_IN_APPROVED_REFERENCE']}};
    const {rerender}=render(<NetworkVerdictPanel details={details} administrative maskBssid row={mismatch}/>);
    expect(screen.getByRole('heading',{name:'Divergências — investigar'})).toBeTruthy();
    rerender(<NetworkVerdictPanel details={details} administrative maskBssid row={{...mismatch,correlation:{...context,historical_changes:['CIPHER']}}}/>);
    expect(screen.getByRole('heading',{name:'Possível Evil Twin'})).toBeTruthy();
  });
});
