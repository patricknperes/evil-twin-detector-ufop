import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within, act } from '@testing-library/react';
import { ScientificCollectionPage } from '../ui/ScientificCollectionPage';
import { useState } from 'react';
import { WorkspaceContext, workspaceDetailPath, type WorkspaceDetail } from '../ui/design-system/workspace';

const environment = { environment_id: '00000000-0000-4000-8000-000000000001', code: 'LAB_FIXTURE', description: 'Fixture', created_at_utc: '2026-11-24T01:00:00Z' };
const ap = { ap_id: '00000000-0000-4000-8000-000000000002', environment_id: environment.environment_id,
  label: 'Hotspot', ssid: 'Fixture', masked_bssid: '**:**:**:**:01:01', authorization_note: 'Fixture declaration', created_at_utc: environment.created_at_utc,
  normality_evidence: 'UNVERIFIED', authorization: 'OPERATOR_DECLARED' };
const session = { session_id: '00000000-0000-4000-8000-000000000003', ap_id: ap.ap_id, label: 'A', condition: 'Fixture', purpose: 'PILOT',
  platform: 'WINDOWS', interface_id: 'fixture', target_scans: 10, planned_interval_seconds: 120,
  started_at_utc: environment.created_at_utc, ended_at_utc: null, status: 'ACTIVE', source: 'PERIODIC', training_status: 'BLOCKED',
  normality_evidence: 'UNVERIFIED', source_state: 'LIVE', progress: { total_scans: 10, completed_scans: 10, pending_scans: 0,
    failed_or_cancelled_scans: 0, matched_scans: 9, missing_scans: 1, multiple_match_scans: 0, other_bssid_scans: 1,
    target_observations: 9, quality_flagged_observations: 9, channels: [161], frequencies_mhz: [5805], security_protocols: ['WPA2/WPA3'] } };
function bridge(value: Record<string, unknown>) { Object.defineProperty(window, 'etd', { configurable: true, value }); }
const showDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'showModal');
const closeDescriptor = Object.getOwnPropertyDescriptor(HTMLDialogElement.prototype, 'close');
beforeEach(() => {
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value: function(this: HTMLDialogElement) { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value: function(this: HTMLDialogElement) { this.removeAttribute('open'); } });
});
afterEach(() => {
  cleanup(); vi.restoreAllMocks();
  if (showDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'showModal', showDescriptor); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'showModal');
  if (closeDescriptor) Object.defineProperty(HTMLDialogElement.prototype, 'close', closeDescriptor); else Reflect.deleteProperty(HTMLDialogElement.prototype, 'close');
});

// The history now opens compact cards into a dedicated session detail.
async function openHistoricalSession(label='A') {
  fireEvent.click(await screen.findByRole('button', { name: 'Visualizar sessão' }));
  return within(await screen.findByRole('article', { name: `Detalhes da sessão ${label}` }));
}

describe('v16 local scientific collection', () => {
  it('shows an actual empty profile and submits environment metadata explicitly', async () => {
    const createEnvironment = vi.fn().mockResolvedValue(environment);
    const list = vi.fn().mockResolvedValue({ items: [], active_environment_id: null, training_status: 'BLOCKED' });
    bridge({ science: { list, createEnvironment, details: vi.fn().mockResolvedValue({ environment, access_points: [], sessions: [] }) },
      wifiInterfaces: vi.fn().mockResolvedValue([]), getPeriodic: vi.fn().mockResolvedValue({ enabled: false, interface_id: null, interval_seconds: 120 }) });
    render(<ScientificCollectionPage refreshSeconds={120}/>);
    await screen.findByText('Nenhum ambiente cadastrado.');
    fireEvent.click(screen.getByRole('button', { name: 'Novo ambiente' }));
    fireEvent.change(screen.getByLabelText(/^Código do ambiente/), { target: { value: 'lab_fixture' } });
    fireEvent.change(screen.getByLabelText(/^Descrição do ambiente/), { target: { value: 'Fixture' } });
    fireEvent.click(screen.getByRole('button', { name: 'Cadastrar ambiente' }));
    await waitFor(() => expect(createEnvironment).toHaveBeenCalledWith({ code: 'LAB_FIXTURE', description: 'Fixture' }));
    expect(screen.getByText('Treinamento bloqueado')).toBeTruthy();
  });
  it('displays target matches separately and requires confirmation before closing', async () => {
    const closeSession = vi.fn().mockResolvedValue({ ...session, status: 'FINISHED' });
    bridge({ science: { list: vi.fn().mockResolvedValue({ items: [environment], active_environment_id: environment.environment_id, training_status: 'BLOCKED' }),
      details: vi.fn().mockResolvedValue({ environment, access_points: [ap], sessions: [session] }), closeSession },
      wifiInterfaces: vi.fn().mockResolvedValue([]), getPeriodic: vi.fn().mockResolvedValue({ enabled: false, interface_id: null, interval_seconds: 120 }) });
    render(<ScientificCollectionPage refreshSeconds={120}/>);
    await screen.findByText('Sessão ativa — A');
    expect(screen.getByText(/Outro BSSID observado/)).toBeTruthy();
    const button = screen.getByRole('button', { name: 'Encerrar sessão' }) as HTMLButtonElement;
    expect(button.disabled).toBe(true);
    fireEvent.click(screen.getByLabelText(/Confirmo o encerramento/));
    await waitFor(() => expect(button.disabled).toBe(false));
    fireEvent.click(button);
    await waitFor(() => expect(closeSession).toHaveBeenCalledWith({ session_id: session.session_id, action: 'FINISHED', confirm: true }));
  });
});

it('exports only an unchanged finished session without approving training', async () => {
  const finished = { ...session, status: 'FINISHED', source_state: 'UNCHANGED', ended_at_utc: '2026-11-24T01:20:00Z' };
  const exportSession = vi.fn().mockResolvedValue({ file_path: 'private/observations.jsonl', report_path: 'private/observations.jsonl.quality.json', records: 9, sha256: 'a'.repeat(64), experimental_session_digest:'b'.repeat(64), session_purpose:'PILOT', integrity: 'OK', training_status: 'BLOCKED' });
  bridge({ science: { list: vi.fn().mockResolvedValue({ items: [environment], active_environment_id: null, training_status: 'BLOCKED' }),
    details: vi.fn().mockResolvedValue({ environment, access_points: [ap], sessions: [finished] }), exportSession },
    wifiInterfaces: vi.fn().mockResolvedValue([]), getPeriodic: vi.fn().mockResolvedValue({ enabled: false, interface_id: null, interval_seconds: 120 }) });
  render(<ScientificCollectionPage refreshSeconds={120}/>);
  const detail = await openHistoricalSession();
  fireEvent.click(detail.getByRole('button', { name: 'Exportar JSONL privado' }));
  await waitFor(() => expect(exportSession).toHaveBeenCalledWith({ session_id: session.session_id, confirm: true }));
  expect(await screen.findByText(/Exportação privada: private\/observations.jsonl/)).toBeTruthy();
  expect(screen.getByText('Treinamento bloqueado')).toBeTruthy();
});

it('shows a verified existing export after reopening and does not offer overwrite', async () => {
  const exportSession = vi.fn();
  const finished = { ...session, status: 'FINISHED', source_state: 'UNCHANGED', ended_at_utc: '2026-11-24T01:20:00Z',
    export_state: { status: 'EXPORTED', file_path: 'private/observations.jsonl', report_path: 'private/observations.jsonl.quality.json', records: 9, sha256: 'a'.repeat(64), experimental_session_digest:'b'.repeat(64), session_purpose:'PILOT' } };
  bridge({ science: { list: vi.fn().mockResolvedValue({ items: [environment], active_environment_id: null, training_status: 'BLOCKED' }),
    details: vi.fn().mockResolvedValue({ environment, access_points: [ap], sessions: [finished] }), exportSession },
    wifiInterfaces: vi.fn().mockResolvedValue([]), getPeriodic: vi.fn().mockResolvedValue({ enabled: false, interface_id: null, interval_seconds: 120 }) });
  render(<ScientificCollectionPage refreshSeconds={120}/>);
  const detail = await openHistoricalSession();
  expect(await detail.findByText(/Exportação existente verificada/)).toBeTruthy();
  expect(detail.queryByRole('button', { name: 'Exportar JSONL privado' })).toBeNull();
  expect(exportSession).not.toHaveBeenCalled();
});

it('caps the progress bar but preserves actual counts above the planned target', async () => {
  const finished = { ...session, status: 'FINISHED', source_state: 'UNCHANGED', ended_at_utc: '2026-11-24T01:20:00Z',
    progress: { ...session.progress, total_scans: 11, completed_scans: 11, matched_scans: 11, missing_scans: 0,
      target_observations: 11, quality_flagged_observations: 1 } };
  bridge({ science: { list: vi.fn().mockResolvedValue({ items: [environment], active_environment_id: null, training_status: 'BLOCKED' }),
    details: vi.fn().mockResolvedValue({ environment, access_points: [ap], sessions: [finished] }) },
    wifiInterfaces: vi.fn().mockResolvedValue([]), getPeriodic: vi.fn().mockResolvedValue({ enabled: false, interface_id: null, interval_seconds: 120 }) });
  render(<ScientificCollectionPage refreshSeconds={120}/>);
  const detail = await openHistoricalSession();
  const progress = await detail.findByRole('progressbar', { name: 'Progresso de varreduras concluídas' });
  expect(progress.getAttribute('aria-valuenow')).toBe('100');
  expect(progress.getAttribute('aria-valuetext')).toBe('11 de 10 varreduras concluídas');
  expect(detail.getByText('11 / 10')).toBeTruthy();
  expect(detail.getByText('1 / 11')).toBeTruthy();
  expect(detail.getByText(/Existem ressalvas de qualidade/)).toBeTruthy();
});

it('keeps both closure actions disabled while scans are pending even after confirmation', async () => {
  const closeSession = vi.fn();
  const pending = { ...session, progress: { ...session.progress, pending_scans: 1, total_scans: 11 } };
  bridge({ science: { list: vi.fn().mockResolvedValue({ items: [environment], active_environment_id: environment.environment_id, training_status: 'BLOCKED' }),
    details: vi.fn().mockResolvedValue({ environment, access_points: [ap], sessions: [pending] }), closeSession },
    wifiInterfaces: vi.fn().mockResolvedValue([]), getPeriodic: vi.fn().mockResolvedValue({ enabled: false, interface_id: null, interval_seconds: 120 }) });
  render(<ScientificCollectionPage refreshSeconds={120}/>);
  await screen.findByText('Sessão ativa — A');
  fireEvent.click(screen.getByLabelText(/Confirmo o encerramento/));
  expect((screen.getByRole('button', { name: 'Encerrar sessão' }) as HTMLButtonElement).disabled).toBe(true);
  expect((screen.getByRole('button', { name: 'Cancelar sessão' }) as HTMLButtonElement).disabled).toBe(true);
  expect(closeSession).not.toHaveBeenCalled();
});

it('keeps an export with a mismatched key blocked and displays the masked AP identifier', async () => {
  const exportSession = vi.fn();
  const finished = { ...session, status: 'FINISHED', source_state: 'UNCHANGED', ended_at_utc: '2026-11-24T01:20:00Z', export_state: { status: 'KEY_MISMATCH' } };
  bridge({ science: { list: vi.fn().mockResolvedValue({ items: [environment], active_environment_id: null, training_status: 'BLOCKED' }),
    details: vi.fn().mockResolvedValue({ environment, access_points: [ap], sessions: [finished] }), exportSession },
    wifiInterfaces: vi.fn().mockResolvedValue([]), getPeriodic: vi.fn().mockResolvedValue({ enabled: false, interface_id: null, interval_seconds: 120 }) });
  render(<ScientificCollectionPage refreshSeconds={120}/>);
  const detail = await openHistoricalSession();
  expect(await detail.findByText(/Chave diferente da original/)).toBeTruthy();
  expect(detail.getByText(ap.masked_bssid)).toBeTruthy();
  expect(detail.queryByRole('button', { name: 'Exportar JSONL privado' })).toBeNull();
  expect(exportSession).not.toHaveBeenCalled();
});


function setupWorkspace({sessions = [], points = [ap], periodicEnabled = false, extra = {}}: {sessions?: unknown[]; points?: unknown[]; periodicEnabled?: boolean; extra?: Record<string,unknown>} = {}) {
  const science = { list: vi.fn().mockResolvedValue({items:[environment],active_environment_id: sessions.some(s => (s as {status:string}).status === 'ACTIVE') ? environment.environment_id : null,training_status:'BLOCKED'}), details:vi.fn().mockResolvedValue({environment,access_points:points,sessions}), ...extra };
  const configurePeriodic=vi.fn().mockResolvedValue({});
  bridge({science,configurePeriodic,wifiInterfaces:vi.fn().mockResolvedValue([{interface_id:'fixture',description:'Adaptador de teste'}]),getPeriodic:vi.fn().mockResolvedValue({enabled:periodicEnabled,interface_id:periodicEnabled?'fixture':null,interval_seconds:120})});
  render(<ScientificCollectionPage refreshSeconds={120}/>);
  return {configurePeriodic};
}
it('declares an AP only after explicit authorization and sends the original contract', async () => {
  const createAP=vi.fn().mockResolvedValue(ap);
  setupWorkspace({points:[],extra:{createAP}});
  await screen.findByText('Nenhum AP registrado.');
  fireEvent.click(screen.getByRole('button',{name:'Cadastrar AP'}));
  fireEvent.change(screen.getByLabelText(/^Identificação do AP/),{target:{value:'Hotspot'}});
  fireEvent.change(screen.getByLabelText(/^SSID exato/),{target:{value:'Fixture'}});
  fireEvent.change(screen.getByLabelText(/^BSSID exato/),{target:{value:'00:11:22:33:01:01'}});
  fireEvent.change(screen.getByLabelText(/^Evidência declarada de autorização/),{target:{value:'Fixture declaration'}});
  const save=screen.getByRole('button',{name:'Salvar AP declarado'}) as HTMLButtonElement;
  expect(save.disabled).toBe(true);
  fireEvent.click(screen.getByLabelText(/Declaro que possuo autorização/));
  fireEvent.click(save);
  await waitFor(()=>expect(createAP).toHaveBeenCalledWith({environment_id:environment.environment_id,ap:{label:'Hotspot',ssid:'Fixture',bssid:'00:11:22:33:01:01',authorization_note:'Fixture declaration',operator_authorized:true}}));
  await screen.findByText(/AP registrado como declaração/);
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('opens the session modal, submits unchanged parameters and does not activate collection automatically', async () => {
  const startSession=vi.fn().mockResolvedValue(session);
  const {configurePeriodic}=setupWorkspace({extra:{startSession}});
  const trigger=await screen.findByRole('button',{name:'Configurar sessão'}) as HTMLButtonElement;
  await waitFor(()=>expect(trigger.disabled).toBe(false));
  fireEvent.click(trigger);
  fireEvent.change(screen.getByLabelText(/^Nome da sessão/),{target:{value:'A'}});
  fireEvent.change(screen.getByLabelText(/^Condição experimental/),{target:{value:'Fixture'}});
  fireEvent.click(screen.getByRole('button',{name:'Iniciar sessão'}));
  await waitFor(()=>expect(startSession).toHaveBeenCalledWith({environment_id:environment.environment_id,session:{ap_id:ap.ap_id,label:'A',condition:'Fixture',purpose:'PILOT',interface_id:'fixture',target_scans:10,planned_interval_seconds:120}}));
  expect(configurePeriodic).not.toHaveBeenCalled();
  await screen.findByText(/Sessão registrada/);
});
it('blocks new sessions while periodic collection is enabled', async () => {
  setupWorkspace({periodicEnabled:true});
  await screen.findByText(/A coleta periódica já está ligada/);
  expect((screen.getByRole('button',{name:'Configurar sessão'}) as HTMLButtonElement).disabled).toBe(true);
});
it('activates collection only with the interface and interval planned for the active session', async () => {
  const {configurePeriodic}=setupWorkspace({sessions:[session]});
  await screen.findByText('Sessão ativa — A');
  const trigger=screen.getByRole('button',{name:'Ativar coleta periódica'}) as HTMLButtonElement;
  await waitFor(()=>expect(trigger.disabled).toBe(false));
  fireEvent.click(trigger);
  await waitFor(()=>expect(configurePeriodic).toHaveBeenCalledWith({enabled:true,interface_id:'fixture',interval_seconds:120}));
});
it('blocks closure while periodic collection remains enabled', async () => {
  const closeSession=vi.fn();
  setupWorkspace({sessions:[session],periodicEnabled:true,extra:{closeSession}});
  await screen.findByText(/Ativo no adaptador desta sessão/);
  fireEvent.click(screen.getByLabelText(/Confirmo o encerramento/));
  expect((screen.getByRole('button',{name:'Encerrar sessão'}) as HTMLButtonElement).disabled).toBe(true);
  expect(closeSession).not.toHaveBeenCalled();
});
it('keeps failed environment creation visible in its modal and preserves form values', async () => {
  const createEnvironment=vi.fn().mockRejectedValue(new Error('INVALID_INPUT'));
  setupWorkspace({extra:{createEnvironment}});
  await screen.findByText('Pontos de acesso declarados');
  fireEvent.click(screen.getByRole('button',{name:'Novo ambiente'}));
  fireEvent.change(screen.getByLabelText(/^Código do ambiente/),{target:{value:'lab_novo'}});
  fireEvent.change(screen.getByLabelText(/^Descrição do ambiente/),{target:{value:'Fixture'}});
  fireEvent.click(screen.getByRole('button',{name:'Cadastrar ambiente'}));
  await screen.findByText('Verifique os campos informados.');
  expect(screen.getByRole('dialog')).toBeTruthy();
  expect((screen.getByLabelText(/^Código do ambiente/) as HTMLInputElement).value).toBe('lab_novo');
});

// Exercise the actual application workspace, not just the legacy standalone view.
it('keeps the nested session open during post-export reload, then returns to its history', async () => {
  const finished = { ...session, status: 'FINISHED', source_state: 'UNCHANGED', ended_at_utc: '2026-11-24T01:20:00Z' };
  const receipt = { file_path: 'private/observations.jsonl', report_path: 'private/observations.jsonl.quality.json', records: 9, sha256: 'a'.repeat(64), experimental_session_digest: 'b'.repeat(64), session_purpose: 'PILOT', integrity: 'OK', training_status: 'BLOCKED' };
  const initial = { environment, access_points: [ap], sessions: [finished] };
  const verified = { ...initial, sessions: [{ ...finished, export_state: { ...receipt, status: 'EXPORTED' } }] };
  let resolveReload!: (value: typeof verified) => void;
  const deferred = new Promise<typeof verified>(resolve => { resolveReload = resolve; });
  // The pending response represents a refresh AFTER export, not an arbitrary second query.
  let exportStarted = false;
  const details = vi.fn().mockImplementation(() => exportStarted ? deferred : Promise.resolve(initial));
  const exportSession = vi.fn().mockImplementation(async () => { exportStarted = true; return receipt; });
  bridge({ science: { list: vi.fn().mockResolvedValue({ items: [environment], active_environment_id: null, training_status: 'BLOCKED' }), details, exportSession },
    wifiInterfaces: vi.fn().mockResolvedValue([]), getPeriodic: vi.fn().mockResolvedValue({ enabled: false, interface_id: null, interval_seconds: 120 }) });
  function Host() {
    const [detail,setDetail] = useState<WorkspaceDetail|null>(null);
    return <WorkspaceContext.Provider value={{route:'science',setDetail,currentDetail:detail}}><div data-testid="science-crumb">{workspaceDetailPath(detail).map(item=>item.label).join(' / ')}</div><ScientificCollectionPage refreshSeconds={120}/></WorkspaceContext.Provider>;
  }
  render(<Host/>);
  fireEvent.click(await screen.findByRole('button',{name:'Mais ações: Visualizar ambiente LAB_FIXTURE'}));
  fireEvent.click(screen.getByRole('button',{name:/^Visualizar$/}));
  // The featured header adds its actions when details arrive and can replace the initial tab DOM.
  // Wait for the actual environment data, then obtain the current tab before clicking.
  await screen.findByText(ap.masked_bssid);
  fireEvent.click(screen.getByRole('tab',{name:'Sessões'}));
  await waitFor(()=>expect(screen.getByRole('tab',{name:'Sessões'}).getAttribute('aria-selected')).toBe('true'));
  const detail = await openHistoricalSession();
  expect(screen.getByTestId('science-crumb').textContent).toBe('Detalhes do ambiente / Detalhes da sessão');
  expect(screen.queryByRole('button',{name:'Visualizar sessão'})).toBeNull();
  fireEvent.click(detail.getByRole('button',{name:'Exportar JSONL privado'}));
  await waitFor(()=>expect(exportSession).toHaveBeenCalledWith({session_id:session.session_id,confirm:true}));
  await screen.findByText('Consultando detalhes da sessão…');
  expect(screen.getByTestId('science-crumb').textContent).toBe('Detalhes do ambiente / Detalhes da sessão');
  expect(screen.queryByRole('button',{name:'Exportar JSONL privado'})).toBeNull();
  await act(async()=>resolveReload(verified));
  const restored = within(await screen.findByRole('article',{name:'Detalhes da sessão A'}));
  expect(await restored.findByText(/Exportação existente verificada/)).toBeTruthy();
  expect(restored.queryByRole('button',{name:'Exportar JSONL privado'})).toBeNull();
  expect(exportSession).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button',{name:'Voltar à lista'}));
  expect(await screen.findByRole('button',{name:'Visualizar sessão'})).toBeTruthy();
  expect(screen.getByTestId('science-crumb').textContent).toBe('Detalhes do ambiente');
});
