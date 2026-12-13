import { forwardRef, useId, useState, type InputHTMLAttributes, type SelectHTMLAttributes, type TextareaHTMLAttributes, type ReactNode } from 'react';
import { Eye, EyeOff, Search, ChevronDown } from 'lucide-react';
import { Button } from './actions';
type FieldMeta = { label: string; hint?: string; error?: string; id?: string };
function useField(meta: FieldMeta, describedBy?: string) {
  const generated = useId(); const id = meta.id ?? generated;
  return { id, hintId: meta.hint ? `${id}-hint` : undefined, errorId: meta.error ? `${id}-error` : undefined, describedBy: [describedBy, meta.hint && `${id}-hint`, meta.error && `${id}-error`].filter(Boolean).join(' ') || undefined };
}
function Field({ label, hint, error, id, required, children }: FieldMeta & { id: string; required?: boolean; children: ReactNode }) {
  return <div className="etd-field grid gap-1"><label htmlFor={id}>{label}{required && <span aria-hidden="true"> *</span>}</label>{children}{hint && <span className="etd-caption" id={`${id}-hint`}>{hint}</span>}{error && <span className="etd-error" id={`${id}-error`}>{error}</span>}</div>;
}
export type InputProps = InputHTMLAttributes<HTMLInputElement> & FieldMeta;
export const Input = forwardRef<HTMLInputElement, InputProps>(function Input({ label, hint, error, id, required, className = '', 'aria-describedby': description, 'aria-invalid': invalid, ...props }, ref) {
  const meta = useField({label,hint,error,id},description);
  return <Field {...{label,hint,error,required}} id={meta.id}><input {...props} ref={ref} id={meta.id} required={required} className={`etd-control ${className}`} aria-invalid={error ? true : invalid} aria-describedby={meta.describedBy}/></Field>;
});
export const SearchInput = forwardRef<HTMLInputElement, Omit<InputProps,'type'>>(function SearchInput({label,hint,error,id,required,className='', 'aria-describedby':description,'aria-invalid':invalid,...props},ref){
  const meta = useField({label,hint,error,id},description);
  return <Field {...{label,hint,error,required}} id={meta.id}><div className="etd-inputwrap flex items-center gap-2"><Search size={20} aria-hidden="true"/><input {...props} ref={ref} id={meta.id} type="search" required={required} aria-invalid={error ? true : invalid} aria-describedby={meta.describedBy} className={`etd-control ${className}`}/></div></Field>;
});
export const PasswordInput = forwardRef<HTMLInputElement, Omit<InputProps,'type'> & {visible?: boolean; onVisibilityChange?: (value: boolean) => void}>(function PasswordInput({label,hint,error,id,required,disabled,className='',visible: controlledVisible,onVisibilityChange, 'aria-describedby':description,'aria-invalid':invalid,...props},ref){
  const [localVisible,setLocalVisible] = useState(false);
  const visible = controlledVisible ?? localVisible;
  const toggleVisibility = () => { if (controlledVisible === undefined) setLocalVisible(!visible); onVisibilityChange?.(!visible); };
  const meta = useField({label,hint,error,id},description);
  return <Field {...{label,hint,error,required}} id={meta.id}><div className="etd-inputwrap etd-password-wrap flex items-center gap-2"><input {...props} ref={ref} id={meta.id} type={visible ? 'text':'password'} required={required} disabled={disabled} aria-invalid={error ? true : invalid} aria-describedby={meta.describedBy} className={`etd-control ${className}`}/><Button variant="icon" className="etd-input-icon" disabled={disabled} aria-label={visible?'Ocultar senha':'Mostrar senha'} aria-pressed={visible} onClick={toggleVisibility}>{visible?<EyeOff size={18} aria-hidden="true"/>:<Eye size={18} aria-hidden="true"/>}</Button></div></Field>;
});
export const Select = forwardRef<HTMLSelectElement, SelectHTMLAttributes<HTMLSelectElement> & FieldMeta>(function Select({label,hint,error,id,required,children,className='',multiple,size, 'aria-describedby':description,'aria-invalid':invalid,...props},ref){
  const meta=useField({label,hint,error,id},description);
  const single = !multiple && (size === undefined || size <= 1);
  const control = <select {...props} ref={ref} id={meta.id} required={required} multiple={multiple} size={size} aria-invalid={error ? true : invalid} aria-describedby={meta.describedBy} className={`etd-control ${className}`}>{children}</select>;
  return <Field {...{label,hint,error,required}} id={meta.id}>{single?<div className="etd-select-wrap">{control}<ChevronDown size={16} aria-hidden="true"/></div>:control}</Field>;
});
export const Textarea = forwardRef<HTMLTextAreaElement, TextareaHTMLAttributes<HTMLTextAreaElement> & FieldMeta>(function Textarea({label,hint,error,id,required,className='', 'aria-describedby':description,'aria-invalid':invalid,...props},ref){
  const meta=useField({label,hint,error,id},description);
  return <Field {...{label,hint,error,required}} id={meta.id}><textarea {...props} ref={ref} id={meta.id} required={required} aria-invalid={error ? true : invalid} aria-describedby={meta.describedBy} className={`etd-control ${className}`}/></Field>;
});
