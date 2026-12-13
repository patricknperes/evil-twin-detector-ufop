import {afterEach,describe,expect,it} from 'vitest';
import {cleanup,fireEvent,render,screen} from '@testing-library/react';
import {EvidenceIndicators,EvidenceReport} from '../ui/design-system/EvidenceIndicators';
import {networkEvidence} from '../ui/components/StateTag/NetworkEvidenceIndicators';
import {assessWifiProtection} from '../shared/utils/wifiProtection';
import {ProdFeaturedCard} from '../ui/design-system/ProdFeaturedCard';
afterEach(cleanup);
const items=()=>networkEvidence(assessWifiProtection({security_protocol:'WPA2',authentication_type:'PSK',cipher:'CCMP',is_cached:false}));
describe('R22.20 shared illustration and header refinements',()=>{
 it('renders six matched pairs of theme assets without replacing actual evidence states',()=>{
  const {container}=render(<EvidenceReport items={items()} layout="cards"/>);
  expect(container.querySelectorAll('.etd-evidence-art-card')).toHaveLength(6);
  expect(container.querySelectorAll('.etd-evidence-art-light')).toHaveLength(6);
  expect(container.querySelectorAll('.etd-evidence-art-dark')).toHaveLength(6);
  expect(screen.getByText('Origem não verificada')).toBeTruthy();
  expect(screen.getAllByText('Dados insuficientes').length).toBeGreaterThan(0);
 });
 it('keeps the table compact and shows the correct artwork and text on hover',()=>{
  const {container}=render(<EvidenceIndicators items={items()}/>);
  expect(container.querySelectorAll('img')).toHaveLength(0);
  const trigger=screen.getByRole('button',{name:/Proteção Wi-Fi:/});
  fireEvent.mouseEnter(trigger);
  const tooltip=screen.getByRole('tooltip');
  expect(tooltip.querySelector('[data-evidence-art="protection"]')).toBeTruthy();
  expect(tooltip.textContent).toContain(items()[0].description);
 });
 it('preserves the shared header structure with and without optional information',()=>{
  const tabs=<div role="tablist" className="etd-tabs"><button role="tab">Resumo</button></div>;
  const {container,rerender}=render(<ProdFeaturedCard title="Teste" sticky={false}>{tabs}</ProdFeaturedCard>);
  expect(container.querySelector('.etd-featured-main')).toBeTruthy();
  expect(container.querySelector('.etd-featured-metrics')).toBeNull();
  rerender(<ProdFeaturedCard title="Teste" sticky={false} metrics={[{label:'Observações',value:25}]} status={<span>Concluída</span>}>{tabs}</ProdFeaturedCard>);
  expect(container.querySelector('.etd-featured-main')).toBeTruthy();
  expect(screen.getByText('25')).toBeTruthy();
  expect(screen.getByRole('tablist')).toBeTruthy();
 });
});
