import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { ExperimentalModelPanel } from '../modules/model/ExperimentalPanels';
import { ExperimentalHistory } from '../modules/model/ExperimentalHistory';
import { installDialogTestShim } from './r21-dialog-setup';

installDialogTestShim();

const model = {mode:'EXPLORATORY', scientific_approved:false, production_approved:false, version:'0.1.0', feature_profile:'radio_frequency_v1', features:['rssi_dbm','channel','frequency_mhz'], thresholds:{one_class_svm:1,isolation_forest:0.2}};
const loaded = {...model, available:true, reason_code:null};
function bridge(experimental:Record<string,unknown>) { Object.defineProperty(window,'etd',{configurable:true,value:{experimental}}); }
afterEach(cleanup);

it('requires explicit authorization before publishing to other local accounts',async()=>{
  const setPublication=vi.fn().mockResolvedValue({enabled:true,authorized_count:9});
  bridge({status:vi.fn().mockResolvedValue(loaded),autoStatus:vi.fn().mockResolvedValue({enabled:false}),publication:vi.fn().mockResolvedValue({enabled:false,authorized_count:0}),setPublication});
  render(<ExperimentalModelPanel/>);
  const button=await screen.findByRole('button',{name:'Publicar modelo neste computador'});
  expect((button as HTMLButtonElement).disabled).toBe(true);
  expect(setPublication).not.toHaveBeenCalled();
  const confirm = screen.getByRole('checkbox',{name:/Confirmo autorização/});
  await waitFor(()=>expect((confirm as HTMLInputElement).disabled).toBe(false));
  fireEvent.click(confirm);
  fireEvent.click(button);
  await screen.findByText('Publicado neste computador',{exact:true});
  expect(screen.getByText('9 APs autorizados',{exact:true})).toBeTruthy();
  expect(screen.getByRole('button',{name:'Como funciona a publicação'})).toBeTruthy();
  expect(setPublication).toHaveBeenCalledWith({enabled:true});
});

it('shows a simplified local result and automatic status without admin controls',async()=>{
  const history=vi.fn().mockResolvedValue({total:1,items:[{analysis:{...model,observation_id:'o',scan_id:'s',missing_reasons:{},eligibility:'ELIGIBLE',results:{one_class_svm:{score:1.1,threshold:1,state:'ANOMALY_INDICATION'},isolation_forest:{score:0.1,threshold:0.2,state:'NO_ALERT'}}},analyzed_at_utc:'2026-12-02T03:00:00Z',ssid:'Rede teste',rssi_dbm:-52,channel:56}]});
  const setPublication=vi.fn(), exportHistory=vi.fn();
  bridge({history,runtime:vi.fn().mockResolvedValue({available:true,automatic:true,shared:true}),setPublication,exportHistory});
  render(<ExperimentalHistory view="dashboard" refreshSeconds={120}/>);
  fireEvent.click(await screen.findByRole('button',{name:/^Avisos \(2\)$/}));
  const notices=screen.getByRole('dialog',{name:'Avisos e informações'});
  expect(within(notices).getByText('Sobre os resultados experimentais')).toBeTruthy();
  expect(within(notices).getByText(/não confirmam ataques nem garantem a segurança da rede/)).toBeTruthy();
  expect(within(notices).getByText('Monitoramento experimental ativo')).toBeTruthy();
  expect(within(notices).getByText('As próximas varreduras serão analisadas para APs autorizados.')).toBeTruthy();
  fireEvent.click(within(notices).getByRole('button',{name:/^Fechar$/}));
  expect(screen.queryByRole('dialog',{name:'Avisos e informações'})).toBeNull();
  expect(screen.getByRole('button',{name:'Resultado experimental: Indício de anomalia'})).toBeTruthy();
  expect(screen.queryByText('One-Class SVM (score / P95)')).toBeNull();
  expect(screen.queryByRole('button',{name:/Exportar página experimental/})).toBeNull();
  expect(screen.queryByRole('button',{name:/Publicar modelo neste computador/})).toBeNull();
  expect(exportHistory).not.toHaveBeenCalled();
  expect(setPublication).not.toHaveBeenCalled();
});
