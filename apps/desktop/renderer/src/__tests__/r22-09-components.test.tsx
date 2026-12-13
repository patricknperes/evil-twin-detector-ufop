import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { useState } from 'react';
import { OtpInput } from '../ui/design-system/OtpInput';
import { EvidenceCell } from '../modules/model/ObservationEvidenceTable';
afterEach(cleanup);
describe('R22.09 shared controls',()=>{
 it('uses a single numeric OTP field and accepts six pasted digits',()=>{
  function Fixture(){const [v,set]=useState('');return <OtpInput value={v} onChange={set}/>;}
  render(<Fixture/>);const field=screen.getByLabelText('Código de 6 dígitos') as HTMLInputElement;
  fireEvent.change(field,{target:{value:'12a3456'}});expect(field.value).toBe('123456');
  expect(field.getAttribute('autocomplete')).toBe('one-time-code');
  expect(field.getAttribute('inputmode')).toBe('numeric');
 });
 it('discloses full evidence without replacing missing analysis with a safe verdict',()=>{
  render(<EvidenceCell compact row={{observation_id:'11111111-1111-4111-8111-111111111111',scan_id:'22222222-2222-4222-8222-222222222222',candidate:null,reference:null}}/>);
  expect(screen.queryByText('SVM: Sem resultado registrado')).toBeNull();
  fireEvent.click(screen.getByRole('button',{name:'Informações do parecer híbrido'}));
  expect(screen.getByText('SVM: Sem resultado registrado')).toBeTruthy();
  expect(screen.getByText('Referência: Comparação não realizada')).toBeTruthy();
 });
});
