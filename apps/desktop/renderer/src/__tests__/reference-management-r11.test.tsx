import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReferenceEntry } from '../../../electron/preload';
import { ReferenceApprovalSchema, ReferenceRevokeSchema } from '../../../electron/reference-ipc';
import { ReferenceManagementPanel } from '../modules/model/ReferenceManagementPanel';

import { installDialogTestShim } from './r21-dialog-setup';
installDialogTestShim();

const ref:ReferenceEntry={status:'ACTIVE',reference:{reference_id:'11111111-1111-4111-8111-111111111111',
  version:'test',context_id:'WINDOWS:wifi-fixture',ssid:'Rede-fixture',allowed_bssids:['02:00:00:00:AB:CD'],
  expected_security:['WPA2'],approved_by:'test',approved_at_utc:'2026-12-05T00:00:00Z',frozen:true}};
function setup(initial:ReferenceEntry[]=[]){
  let items=initial;
  const actions={
    list:vi.fn(async()=>({items,total:items.length,limit:30,offset:0})),
    approve:vi.fn(async()=>{items=[ref];return ref;}),
    revoke:vi.fn(async()=>{const revoked:ReferenceEntry={...ref,status:'REVOKED'};items=[revoked];return revoked;})
  };
  Object.defineProperty(window,'etd',{configurable:true,value:{wifiInterfaces:vi.fn().mockResolvedValue([{interface_id:'wifi-fixture',description:'Adaptador teste'}])}});
  render(<ReferenceManagementPanel actions={actions} maskBssid refreshSeconds={120}/>);
  return actions;
}
afterEach(()=>{cleanup();vi.restoreAllMocks();});
describe('R11.03 reference management',()=>{
  it('requires explicit confirmation after editing and sends only approved input',async()=>{
    const actions=setup();
    await screen.findByText('Nenhuma referência nesta página.');
    fireEvent.click(screen.getByRole('button',{name:'Cadastrar referência'}));
    await screen.findByText('Adaptador teste');
    fireEvent.change(screen.getByLabelText(/Adaptador Wi-Fi/),{target:{value:'wifi-fixture'}});
    fireEvent.change(screen.getByLabelText(/SSID verificado/),{target:{value:'Rede-fixture'}});
    fireEvent.change(screen.getByLabelText(/BSSIDs legítimos/),{target:{value:'02:00:00:00:AB:CD'}});
    fireEvent.change(screen.getByLabelText(/Protocolos de segurança verificados/),{target:{value:'WPA2'}});
    const button=screen.getByRole('button',{name:'Aprovar referência'}) as HTMLButtonElement;
    const check=screen.getByRole('checkbox') as HTMLInputElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(check);expect(button.disabled).toBe(false);
    fireEvent.change(screen.getByLabelText(/SSID verificado/),{target:{value:'Rede-fixture-2'}});
    expect(check.checked).toBe(false);expect(button.disabled).toBe(true);
    fireEvent.change(screen.getByLabelText(/SSID verificado/),{target:{value:'Rede-fixture'}});
    fireEvent.click(check);fireEvent.click(button);
    await waitFor(()=>expect(actions.approve).toHaveBeenCalledWith({interface_id:'wifi-fixture',ssid:'Rede-fixture',
      allowed_bssids:['02:00:00:00:AB:CD'],expected_security:['WPA2'],confirmation:'APPROVE_VERIFIED_LOCAL_APS'}));
    await screen.findByText('Ativa');
    expect(screen.queryByText('02:00:00:00:AB:CD')).toBeNull();
    expect(screen.getByText('**:**:**:**:AB:CD')).toBeTruthy();
  });
  it('revokes only after confirmation; cancel preserves the record',async()=>{
    const actions=setup([ref]);
    fireEvent.click(await screen.findByRole('button',{name:'Mais ações: referência'}));fireEvent.click(screen.getByRole('button',{name:'Revogar'}));
    expect(actions.revoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Cancelar'}));
    expect(actions.revoke).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button',{name:'Mais ações: referência'}));fireEvent.click(screen.getByRole('button',{name:'Revogar'}));
    fireEvent.click(screen.getByRole('button',{name:'Confirmar revogação'}));
    await screen.findByText('Revogada');
    expect(actions.revoke).toHaveBeenCalledWith({reference_id:ref.reference.reference_id,confirmation:'REVOKE_REFERENCE'});
    fireEvent.click(screen.getByRole('button',{name:'Mais ações: referência'}));expect(screen.queryByRole('button',{name:'Revogar'})).toBeNull();expect(screen.getByRole('button',{name:'Visualizar referência'})).toBeTruthy();
  });
  it('rejects forged fields or missing confirmation at IPC boundary',()=>{
    const input={interface_id:'wifi-fixture',ssid:'test',allowed_bssids:['02:00:00:00:AB:CD'],expected_security:['WPA2'],confirmation:'APPROVE_VERIFIED_LOCAL_APS'};
    expect(ReferenceApprovalSchema.safeParse(input).success).toBe(true);
    expect(ReferenceApprovalSchema.safeParse({...input,approved_by:'forged'}).success).toBe(false);
    expect(ReferenceApprovalSchema.safeParse({...input,confirmation:undefined}).success).toBe(false);
    expect(ReferenceRevokeSchema.safeParse({reference_id:'invalid',confirmation:'REVOKE_REFERENCE'}).success).toBe(false);
  });
});
