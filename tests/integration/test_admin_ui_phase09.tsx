import React from 'react';
import {describe,it,expect,vi} from 'vitest';
import {render,screen,waitFor} from '@testing-library/react';
import {AdminPanel} from '../../packages/ui-minimal/src/AdminPanel';
import type {AdminActions} from '@etd/contracts';
function makeActions(role:'USER'|'MASTER_ADMIN',aal:'aal1'|'aal2') {
 const me=vi.fn().mockResolvedValue({role,aal,mfa_required:role==='MASTER_ADMIN'&&aal==='aal1'});
 const users=vi.fn().mockResolvedValue({users:[],page:1,limit:20,has_more:false});
 const actions={me,users,mfaFactors:vi.fn().mockResolvedValue({factor_ids:[]})} as unknown as AdminActions;
 return {actions,users};
}
describe('AdminPanel access gating',()=>{
 it('never requests sensitive user list for ordinary user',async()=>{
  const {actions,users}=makeActions('USER','aal1');
  render(<AdminPanel actions={actions} view="admin"/>);
  await waitFor(()=>expect(screen.getByText(/exigem conta MASTER_ADMIN/)).toBeTruthy());
  expect(users).not.toHaveBeenCalled();
 });
 it('does not load sensitive data for admin without aal2',async()=>{
  const {actions,users}=makeActions('MASTER_ADMIN','aal1');
  render(<AdminPanel actions={actions} view="admin"/>);
  await waitFor(()=>expect(screen.getByText(/exigem conta MASTER_ADMIN/)).toBeTruthy());
  expect(users).not.toHaveBeenCalled();
 });
});
