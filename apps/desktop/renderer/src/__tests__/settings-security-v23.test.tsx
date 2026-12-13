import { installDialogTestShim } from './r21-dialog-setup';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { AdminActions, ImportResult } from '@etd/contracts';
import { SettingsPage } from '../modules/settings/SettingsPage';
import { AdministrationPage } from '../modules/security/SecurityPage';
import { HistoricalImportsPage } from '../modules/historicalImports/HistoricalImportsPage';
import { resultRows } from '../modules/historicalImports/importColumns';
const bridge=(value:Record<string,unknown>)=>Object.defineProperty(window,'etd',{configurable:true,value});
afterEach(()=>{cleanup();vi.restoreAllMocks();});
describe('Settings, security and historical imports v23',()=>{
  it('requires confirmed loaded preferences before deleting history and resets confirmation on edit',async()=>{
    const getPreferences=vi.fn().mockResolvedValue({refresh_seconds:10,mask_bssid:true,manual_retention_days:90});
    const purgeHistory=vi.fn().mockResolvedValue({deleted_scans:1,deleted_observations:2,deleted_analyses:0,cutoff_utc:'2026-01-01T00:00:00Z'});
    bridge({getPreferences,purgeHistory});
    render(<SettingsPage administrative={true} refreshSeconds={120} onPreferencesSaved={vi.fn()}/>);
    const open=screen.getByRole('button',{name:'Limpar histórico'}) as HTMLButtonElement;
    expect(open.disabled).toBe(true);
    await waitFor(()=>expect(open.disabled).toBe(false));
    fireEvent.click(open);
    const remove=screen.getByRole('button',{name:'Excluir registros antigos'}) as HTMLButtonElement;
    const confirmation=screen.getByRole('checkbox',{name:'Confirmo a exclusão dos registros antigos.'}) as HTMLInputElement;
    expect(remove.disabled).toBe(true);
    await waitFor(()=>expect(confirmation.disabled).toBe(false));
    fireEvent.click(confirmation);expect(remove.disabled).toBe(false);
    fireEvent.click(screen.getByRole('button',{name:'Cancelar'}));
    fireEvent.click(open);
    expect((screen.getByRole('checkbox',{name:'Confirmo a exclusão dos registros antigos.'}) as HTMLInputElement).checked).toBe(false);
    fireEvent.click(screen.getByRole('button',{name:'Cancelar'}));
    fireEvent.change(screen.getByLabelText(/Prazo da limpeza manual \(dias\)/),{target:{value:'100'}});
    expect(open.disabled).toBe(true);
    expect(purgeHistory).not.toHaveBeenCalled();
  });
  it('does not load administrative records for an aal1 administrator',async()=>{
    const users=vi.fn();
    const actions={me:vi.fn().mockResolvedValue({role:'MASTER_ADMIN',aal:'aal1',mfa_required:true}),mfaFactors:vi.fn().mockResolvedValue({factor_ids:['factor']}),users} as unknown as AdminActions;
    const onOpenSecurity=vi.fn();
    render(<AdministrationPage actions={actions} onMe={vi.fn()} onOpenSecurity={onOpenSecurity}/>);
    expect(await screen.findByText('MFA não verificado')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Detalhes da sessão'}));
    expect(screen.getByText('MASTER_ADMIN',{exact:true})).toBeTruthy();
    expect(screen.getByText('aal1',{exact:true})).toBeTruthy();
    expect(screen.getByRole('heading',{name:'Verificação de segurança necessária'}).closest('.etd-empty-illustrated')).toBeTruthy();
    fireEvent.click(screen.getByRole('button',{name:'Verificar identidade'}));
    expect(onOpenSecurity).toHaveBeenCalledTimes(1);
    expect(users).not.toHaveBeenCalled();
    expect(screen.queryByRole('tablist',{name:'Áreas administrativas'})).toBeNull();
  });
  it('does not display a failed import query as an empty list',async()=>{
    bridge({imports:{list:vi.fn().mockRejectedValue(new Error('STORAGE_ERROR'))},modelState:vi.fn().mockResolvedValue({available:false}),referenceHistory:vi.fn().mockResolvedValue([])});
    render(<HistoricalImportsPage/>);
    expect(await screen.findByRole('alert')).toBeTruthy();
    expect(screen.queryByText('Nenhuma importação nesta conta.')).toBeNull();
  });
  it('masks imported BSSIDs before building grid rows and preserves zero scores',()=>{
    const row:ImportResult={import_id:'i1',source_line:1,captured_at_utc:null,ssid:'Lab',bssid:'00:11:22:33:44:55',status:'SEM_ANOMALIA',reason_code:null,eligibility:null,score:0,threshold:null,reference_id:null,model_version:null,artifact_sha256:null,evidence_codes:[],processing_ms:null,feature_duration_ms:null,inference_duration_ms:null};
    const result=resultRows([row])[0];
    expect(result.bssid).toBe('00:11:22:**:**:**');
    expect(JSON.stringify(result)).not.toContain(row.bssid!);
    expect(result.score).toBe('0.0000');
  });
});

installDialogTestShim();
