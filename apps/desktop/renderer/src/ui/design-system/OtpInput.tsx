import { useId } from 'react';
/** Single accessible input; decorative slots do not duplicate the code in editable controls. */
export function OtpInput({value,onChange,disabled=false}:{value:string;onChange:(value:string)=>void;disabled?:boolean}) {
 const id=useId();
 return <div className="etd-r2209-otp"><label htmlFor={id}>Código de 6 dígitos</label><input id={id} className="etd-control" value={value} disabled={disabled} type="text" inputMode="numeric" autoComplete="one-time-code" maxLength={6} pattern="[0-9]{6}" onChange={e=>onChange(e.target.value.replace(/\D/g,'').slice(0,6))}/><span className="etd-caption">Use o código temporário do autenticador.</span></div>;
}
