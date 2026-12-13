import { afterEach,describe,expect,it,vi } from 'vitest';
import { cleanup,fireEvent,render,screen,within } from '@testing-library/react';
import { DataTable,Pagination,type Column } from '../ui/design-system/tables';
import { RowViewAction } from '../ui/design-system/overlays';
import { NetworkEvidenceIndicators,networkEvidence } from '../ui/components/StateTag/NetworkEvidenceIndicators';
import { assessWifiProtection } from '../shared/utils/wifiProtection';
afterEach(cleanup);
const protection=assessWifiProtection({security_protocol:'WPA2',authentication_type:'PSK',cipher:'CCMP',is_cached:false});
describe('R22.18 shared refinements',()=>{
 it('anchors server pagination inside the table, with the range before navigation and a fixed portaled menu',()=>{
  const change=vi.fn();render(<DataTable serverPage label="Consulta" rows={[{id:'1'}]} rowKey={r=>r.id} columns={[{key:'id',label:'ID',render:r=>r.id}]} pagination={<Pagination total={313} offset={20} limit={10} onChange={change}/>}/>);
  const surface=screen.getByRole('table').closest('.etd-complex-table')!;const nav=screen.getByRole('navigation',{name:'Paginação'});
  expect(surface.contains(nav)).toBe(true);expect(nav.firstElementChild?.textContent).toBe('21 - 30 de 313');
  fireEvent.click(within(nav).getByRole('button',{name:'Selecionar página'}));const option=screen.getByRole('button',{name:'32'});
  expect(option.closest<HTMLElement>('.etd-pagination-menu')?.style.position).toBe('fixed');expect(surface.contains(option)).toBe(false);fireEvent.click(option);expect(change).toHaveBeenCalledWith(310);
 });
 it('opens an authorized row by click or keyboard, while the action menu does not open it until selected',()=>{
  const open=vi.fn();const columns:Column<{id:string}>[]=[{key:'id',label:'Nome',render:r=>r.id},{key:'action',label:'Ações',render:r=><RowViewAction context={r.id} onSelect={()=>open(r.id)}/>}];
  render(<DataTable label="Consulta" rows={[{id:'R1'}]} rowKey={r=>r.id} columns={columns}/>);
  const row=screen.getAllByRole('row')[1];fireEvent.click(within(row).getByText('R1'));expect(open).toHaveBeenCalledWith('R1');
  fireEvent.keyDown(row,{key:'Enter'});expect(open).toHaveBeenCalledTimes(2);fireEvent.click(within(row).getByRole('button',{name:'Mais ações: R1'}));expect(open).toHaveBeenCalledTimes(2);fireEvent.click(screen.getByRole('button',{name:'Visualizar'}));expect(open).toHaveBeenCalledTimes(3);
 });
 it('never claims verified identity or enough history without supporting context',()=>{
  const indicators=networkEvidence(protection);expect(indicators).toHaveLength(6);expect(indicators.find(i=>i.id==='identity')?.tone).toBe('neutral');expect(indicators.find(i=>i.id==='history')?.tone).toBe('neutral');expect(indicators.find(i=>i.id==='signal')?.tone).toBe('neutral');expect(indicators[0].tone).toBe('info');
 });
 it('offers an individual explanation by hovering without opening a row',()=>{
  render(<NetworkEvidenceIndicators protection={protection}/>);const button=screen.getByRole('button',{name:'Proteção Wi-Fi: Proteção Wi-Fi identificada'});fireEvent.mouseEnter(button.closest('.etd-menu')!);expect(screen.getByRole('tooltip').textContent).toContain('não comprova legitimidade');
 });
});
