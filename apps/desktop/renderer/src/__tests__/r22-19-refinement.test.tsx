import {afterEach,describe,expect,it} from 'vitest';
import {cleanup,fireEvent,render,screen,within} from '@testing-library/react';
import {ContextualAlerts,ToastProvider,useToast} from '../ui/design-system/feedback';
import {Button} from '../ui/design-system/actions';
import {Dialog} from '../ui/design-system/overlays';
import {EvidenceReport} from '../ui/design-system/EvidenceIndicators';
import {networkEvidence} from '../ui/components/StateTag/NetworkEvidenceIndicators';
import {assessWifiProtection} from '../shared/utils/wifiProtection';
import {installDialogTestShim} from './r21-dialog-setup';
installDialogTestShim();afterEach(cleanup);
describe('R22.19 refinements',()=>{
 it('groups adjacent contextual notices in one native dialog and preserves their messages',()=>{
  render(<ToastProvider><ContextualAlerts items={[{id:'a',title:'Aviso A',message:'Mensagem integral A',tone:'warning'},{id:'b',title:'Aviso B',message:'Mensagem integral B',tone:'info'}]}/></ToastProvider>);
  expect(screen.queryByText('Mensagem integral A')).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Avisos (2)'}));const modal=screen.getByRole('dialog',{name:'Avisos e informações'});expect(within(modal).getByText('Mensagem integral A')).toBeTruthy();expect(within(modal).getByText('Mensagem integral B')).toBeTruthy();fireEvent.click(within(modal).getByRole('button',{name:/^Fechar$/}));expect(screen.queryByText('Mensagem integral A')).toBeNull();
 });
 it('queues notifications and does not discard waiting messages when dismissing the first',()=>{
  function Trigger(){const {notify}=useToast();return <Button onClick={()=>{notify({title:'Primeira'});notify({title:'Segunda'});}}>Publicar</Button>;}
  render(<ToastProvider><Trigger/></ToastProvider>);fireEvent.click(screen.getByRole('button',{name:'Publicar'}));expect(screen.getByText('Primeira')).toBeTruthy();expect(screen.queryByText('Segunda')).toBeNull();fireEvent.click(screen.getByRole('button',{name:'Dispensar: Primeira'}));expect(screen.getByText('Segunda')).toBeTruthy();
 });
 it('keeps the modal disclosure in the native top layer',()=>{
  render(<Dialog open onOpenChange={()=>{}} title="Teste" information="Texto integral"/>);const dialog=screen.getByRole('dialog',{name:'Teste'});fireEvent.click(within(dialog).getByRole('button',{name:'Sobre a avaliação'}));const panel=dialog.querySelector('.etd-disclosure-panel');expect(panel).toBeTruthy();expect(panel?.parentElement).toBe(dialog);expect(panel?.textContent).toContain('Texto integral');
 });
 it('shows the six evidence criteria and never converts missing identity/history into safety',()=>{
  const p=assessWifiProtection({security_protocol:'WPA2',authentication_type:'PSK',cipher:'CCMP',is_cached:false});const items=networkEvidence(p);render(<EvidenceReport items={items}/>);expect(screen.getAllByRole('article')).toHaveLength(6);expect(screen.getByText('Origem não verificada')).toBeTruthy();expect(screen.getAllByText('Dados insuficientes').length).toBeGreaterThan(0);
 });
});
