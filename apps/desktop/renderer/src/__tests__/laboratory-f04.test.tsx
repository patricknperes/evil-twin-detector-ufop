import {afterEach,describe,expect,it,vi} from 'vitest';
import {cleanup,fireEvent,render,screen,waitFor} from '@testing-library/react';
import {DatasetsPage,TrainingPage} from '../modules/laboratory/LaboratoryPages';
const old=Object.getOwnPropertyDescriptor(window,'etd');
afterEach(()=>{cleanup();if(old)Object.defineProperty(window,'etd',old);else Reflect.deleteProperty(window,'etd');});
function bridge(value:unknown){Object.defineProperty(window,'etd',{configurable:true,value});}
describe('F04 jobs',()=>{
 it('requires explicit confirmation for assembly',async()=>{
  const labStart=vi.fn().mockResolvedValue({id:'a'.repeat(32)});
  bridge({labList:vi.fn().mockResolvedValue({enabled:true,workspace:'fixture',jobs:[]}),labStart});
  render(<DatasetsPage onNavigate={()=>{}}/>);
  const environment=screen.getByRole('button',{name:'Ambiente de pesquisa'});
  expect(environment.getAttribute('aria-expanded')).toBe('false');
  expect(screen.queryByText('fixture')).toBeNull();
  fireEvent.click(environment);
  expect(await screen.findByText('fixture')).toBeTruthy();
  expect(environment.getAttribute('aria-expanded')).toBe('true');
  fireEvent.click(screen.getByRole('button',{name:'Fechar informações'}));
  expect(screen.queryByText('fixture')).toBeNull();
  expect(environment.getAttribute('aria-expanded')).toBe('false');
  const button=screen.getByRole('button',{name:'Preparar dataset'}) as HTMLButtonElement;
  expect(button.disabled).toBe(true);expect(labStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));expect(button.disabled).toBe(true);
  fireEvent.change(screen.getByRole('textbox'),{target:{value:'b'.repeat(64)}});
  expect(button.disabled).toBe(true);expect(labStart).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('checkbox'));fireEvent.click(button);
  await waitFor(()=>expect(labStart).toHaveBeenCalledWith({operation:'assemble',session_ids:['b'.repeat(64)],dataset_purpose:'NORMAL_CAMPAIGN',confirm:true}));
 });
 it('blocks training in packaged installation',async()=>{
  const labStart=vi.fn();bridge({labList:vi.fn().mockResolvedValue({enabled:false,workspace:null,jobs:[]}),labStart});
  render(<TrainingPage onNavigate={()=>{}}/>);
  await screen.findByText('O processamento científico está disponível somente na instalação com ferramentas de pesquisa.');
  expect((screen.getByRole('button',{name:'Iniciar treinamento'}) as HTMLButtonElement).disabled).toBe(true);
  expect(labStart).not.toHaveBeenCalled();
 });
});
