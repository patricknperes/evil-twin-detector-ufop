import { installDialogTestShim } from './r21-dialog-setup';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { CandidateMonitorPanel } from '../modules/model/CandidateMonitorPanel';
import { CandidateMonitorStart, CandidateMonitorSnapshot, type CandidateMonitorActions } from '../../../electron/experimental-ipc';
const token='11111111-1111-4111-8111-111111111111';
const started_at_utc='2026-12-05T12:00:00Z';
const snapshot={scan_id:'22222222-2222-4222-8222-222222222222',finished_at_utc:started_at_utc,
  version:'0.2.0-candidate' as const,total:3,newly_analyzed:1,already_recorded:0,skipped_unauthorized:2,eligible:1,indications:1};
function mockActions(){return {start:vi.fn().mockResolvedValue({token,started_at_utc}),poll:vi.fn().mockResolvedValue(snapshot),stop:vi.fn().mockResolvedValue({stopped:true})} satisfies CandidateMonitorActions;}
async function activate(){
  fireEvent.click(screen.getByRole('button',{name:'Ativar inferência periódica experimental'}));
  expect((screen.getByRole('button',{name:'Confirmar ativação'}) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox',{name:/Confirmo a análise/}));
  await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Confirmar ativação'}));});
}
afterEach(()=>{cleanup();vi.useRealTimers();});
describe('R11.05.02 candidate monitor',()=>{
  it('requires confirmation and polls only while active',async()=>{
    vi.useFakeTimers();const actions=mockActions();
    render(<CandidateMonitorPanel interfaceId="fixture" actions={actions}/>);
    fireEvent.click(screen.getByRole('button',{name:'Ativar inferência periódica experimental'}));
    expect((screen.getByRole('button',{name:'Confirmar ativação'}) as HTMLButtonElement).disabled).toBe(true);
    fireEvent.click(screen.getByRole('button',{name:'Cancelar'}));
    expect(actions.start).not.toHaveBeenCalled();expect(actions.poll).not.toHaveBeenCalled();
    await activate();expect(actions.start).toHaveBeenCalledWith({interface_id:'fixture',confirmation:'AUTHORIZED_EXPERIMENTAL_PERIODIC'});
    expect(actions.poll).toHaveBeenCalledWith({token});
    expect(screen.getByText(/Indício de anomalia estatística experimental/)).toBeTruthy();
    await act(async()=>{await vi.advanceTimersByTimeAsync(15000);});expect(actions.poll).toHaveBeenCalledTimes(2);
    await act(async()=>{fireEvent.click(screen.getByRole('button',{name:'Desativar inferência periódica experimental'}));});
    expect(actions.stop).toHaveBeenCalledWith({token});
    await act(async()=>{await vi.advanceTimersByTimeAsync(30000);});expect(actions.poll).toHaveBeenCalledTimes(2);
    expect(screen.queryByText(/Indício de anomalia estatística experimental/)).toBeNull();
  });
  it('stops polling on error or unmount',async()=>{
    vi.useFakeTimers();const actions=mockActions();actions.poll.mockResolvedValueOnce(snapshot).mockRejectedValue(new Error('EXPERIMENTAL_MODEL_NOT_LOADED'));
    const {unmount}=render(<CandidateMonitorPanel interfaceId="fixture" actions={actions}/>);
    await activate();await act(async()=>{await vi.advanceTimersByTimeAsync(15000);});
    expect(screen.getByText(/Acompanhamento interrompido/)).toBeTruthy();
    await act(async()=>{await vi.advanceTimersByTimeAsync(30000);});expect(actions.poll).toHaveBeenCalledTimes(2);
    actions.poll.mockResolvedValue(snapshot);await activate();unmount();
    expect(actions.stop).toHaveBeenLastCalledWith({token});
    await act(async()=>{await vi.advanceTimersByTimeAsync(30000);});expect(actions.poll).toHaveBeenCalledTimes(3);
  });
  it('rejects inconsistent counts and missing confirmation',()=>{
    expect(CandidateMonitorSnapshot.safeParse(snapshot).success).toBe(true);
    expect(CandidateMonitorSnapshot.safeParse({...snapshot,total:4}).success).toBe(false);
    expect(CandidateMonitorStart.safeParse({interface_id:'fixture'}).success).toBe(false);
  });
});

installDialogTestShim();
