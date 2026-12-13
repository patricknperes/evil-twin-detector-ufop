import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CorrelationSchema, type Correlation } from '../../../electron/correlation-ipc';
import type { ExperimentalEvidenceRow } from '../../../electron/experimental-ipc';
import { r13Decision } from '../shared/utils/r13Decision';
import { assessWifiProtection } from '../shared/utils/wifiProtection';
import { CorrelationTag } from '../ui/components/StateTag/CorrelationTag';
import { ObservationEvidenceTable } from '../modules/model/ObservationEvidenceTable';

const context:Correlation={version:'R13.1',evaluated_at_utc:'2026-12-05T12:00:00Z',quality:'COMPARABLE',scope_complete:true,peer_bssids:0,peer_config_conflicts:0,prior_scans:5,comparable_ap_scans:5,peer_conflict_scans:0,historical_changes:[],technical_comparison:'MATCH',pmf:'CAPABLE',rssi_samples:5,rssi_median_dbm:-60,rssi_mad_db:1,rssi_deviation_db:20,history_hours:24,history_limit:12};
const config={security_protocol:'WPA2',authentication_type:'PSK',cipher:'CCMP',is_cached:false};
const protectedWifi=assessWifiProtection(config);
const base={observation_id:'11111111-1111-4111-8111-111111111111',scan_id:'22222222-2222-4222-8222-222222222222'};
const evidence:ExperimentalEvidenceRow={...base,correlation:context,observed_configuration:config,candidate:null,reference:{...base,compared_at_utc:context.evaluated_at_utc,reference_id:'33333333-3333-4333-8333-333333333333',reference_version:'fixture',reference_approved_at_utc:context.evaluated_at_utc,status:'MATCH',reasons:[]},reference_persistence:{prior_comparable:5,prior_divergent:0,complete:true}};
const mismatch:ExperimentalEvidenceRow={...evidence,reference:{...evidence.reference!,status:'DIFFERENT',reasons:['BSSID_NOT_IN_APPROVED_REFERENCE']},reference_persistence:{prior_comparable:5,prior_divergent:3,complete:true}};
const original=Object.getOwnPropertyDescriptor(window,'etd');
afterEach(()=>{cleanup();if(original)Object.defineProperty(window,'etd',original);else Reflect.deleteProperty(window,'etd');});

describe('R13 conservative decisions with artificial fixtures',()=>{
  it('does not treat multiple identical SSIDs, stable fingerprint or large RSSI variation alone as an attack',()=>{
    expect(r13Decision({...context,peer_bssids:2},protectedWifi).state).toBe('UNVERIFIED');
  });
  it('does not let a match erase a configuration conflict',()=>{
    expect(r13Decision({...context,peer_bssids:1,peer_config_conflicts:1,peer_conflict_scans:3},protectedWifi,evidence).state).toBe('INVESTIGATE');
    expect(r13Decision({...context,historical_changes:['CIPHER']},protectedWifi,evidence).state).toBe('ATTENTION');
  });
  it('distinguishes compatibility, recurrence, insufficient quality and incomplete scope',()=>{
    expect(r13Decision(context,protectedWifi,evidence).state).toBe('COMPATIBLE');
    expect(r13Decision(context,protectedWifi,mismatch).label).toMatch(/recorrente/);
    expect(r13Decision({...context,peer_bssids:1,peer_config_conflicts:1,peer_conflict_scans:3},protectedWifi,mismatch).label).toBe('Possível ameaça — investigar');
    expect(r13Decision({...context,quality:'INSUFFICIENT'},protectedWifi,mismatch).state).toBe('INCONCLUSIVE');
    expect(r13Decision({...context,scope_complete:false},protectedWifi,evidence).state).toBe('INCONCLUSIVE');
  });
  it('warns about open security and never implies that it alone proves an attack',()=>{
    expect(r13Decision(context,assessWifiProtection({security_protocol:'OPEN',authentication_type:'OPEN',cipher:'NONE',is_cached:false})).state).toBe('ATTENTION');
  });
  it('displays the limited scope and does not display numeric RSSI summary to common user',()=>{
    render(<CorrelationTag context={context} protection={protectedWifi} details/>);
    expect(screen.getByText('Legitimidade não verificada')).toBeTruthy();
    expect(screen.getByText(/A ausência de indícios não garante segurança/)).toBeTruthy();
    expect(screen.queryByText(/mediana anterior/)).toBeNull();
  });
  it('validates bounded aggregate shape',()=>{
    expect(CorrelationSchema.safeParse(context).success).toBe(true);
    expect(CorrelationSchema.safeParse({...context,prior_scans:13}).success).toBe(false);
    expect(CorrelationSchema.safeParse({...context,peer_config_conflicts:1}).success).toBe(false);
    expect(CorrelationSchema.safeParse({...context,raw_metadata:{}}).success).toBe(false);
  });
  it('queries automatically only in admin view and exports only IDs, not renderer evidence',async()=>{
    const read=vi.fn().mockResolvedValue({items:[evidence]});const analyze=vi.fn();const exportCorrelation=vi.fn().mockResolvedValue({saved:true});
    Object.defineProperty(window,'etd',{configurable:true,value:{experimental:{evidence:read,analyze,exportCorrelation}}});
    const props={observations:[base],rows:[{id:base.observation_id}],columns:[],label:'R13'};
    const {rerender}=render(<ObservationEvidenceTable {...props} administrative={false} automatic/>);
    expect(read).not.toHaveBeenCalled();
    rerender(<ObservationEvidenceTable {...props} administrative automatic/>);
    await screen.findByText('Compatível com referência cadastrada');
    expect(read).toHaveBeenCalledWith({observation_ids:[base.observation_id]});expect(analyze).not.toHaveBeenCalled();
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Exportar evidências (JSON)'}));});
    expect(exportCorrelation).toHaveBeenCalledWith({observation_ids:[base.observation_id]});
    rerender(<ObservationEvidenceTable {...props} administrative={false} automatic/>);
    expect(screen.queryByText('Compatível com referência cadastrada')).toBeNull();
    expect(screen.queryByRole('button',{name:'Exportar evidências (JSON)'})).toBeNull();
  });
});
