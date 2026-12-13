import { useId, type InputHTMLAttributes, type ReactNode } from 'react';
type ChoiceProps = Omit<InputHTMLAttributes<HTMLInputElement>, 'type'> & { label: ReactNode };
function Choice({ label, className='', kind, ...props }: ChoiceProps & {kind:'checkbox'|'radio'|'switch'}) {
  return <label className={`etd-choice flex items-center gap-2 ${className}`}><input {...props} className={kind==='switch'?'etd-switch':'etd-check'} type={kind==='radio'?'radio':'checkbox'} role={kind==='switch'?'switch':undefined}/><span>{label}</span></label>;
}
export const Checkbox = (props: ChoiceProps) => <Choice {...props} kind="checkbox"/>;
export const Radio = (props: ChoiceProps) => <Choice {...props} kind="radio"/>;
export const Switch = (props: ChoiceProps) => <Choice {...props} kind="switch"/>;
export function RadioGroup({ label, children, disabled }: {label:string;children:ReactNode;disabled?:boolean}) {
  return <fieldset className="etd-fieldset" disabled={disabled}><legend>{label}</legend>{children}</fieldset>;
}
export function Slider({ label, value, min=0, max=100, step=1, unit='', onChange, disabled }: {label:string;value:number;min?:number;max?:number;step?:number;unit?:string;onChange:(value:number)=>void;disabled?:boolean}) {
  const id=useId();return <div className="etd-field grid gap-1"><div className="flex justify-between gap-2"><label htmlFor={id}>{label}</label><output htmlFor={id}>{value}{unit}</output></div><input className="etd-range" id={id} type="range" {...{min,max,step,value,disabled}} aria-valuetext={`${value}${unit}`} onChange={e=>onChange(e.currentTarget.valueAsNumber)}/></div>;
}
