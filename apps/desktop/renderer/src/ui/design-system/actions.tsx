import { forwardRef, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { Loader } from './loading';
import { Copy, RefreshCw, Plus, X, ArrowUpRight } from 'lucide-react';
export type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'icon';
export type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & { variant?: ButtonVariant; loading?: boolean; loadingText?: string; icon?: ReactNode };
export const Button = forwardRef<HTMLButtonElement, ButtonProps>(function Button({ variant = 'primary', loading = false, loadingText = 'Processando…', icon, disabled, children, className = '', type = 'button', ...props }, ref) {
  return <button {...props} ref={ref} type={type} className={`etd-btn etd-btn-${variant} inline-flex items-center justify-center gap-2 ${className}`} disabled={disabled || loading} aria-busy={loading || props['aria-busy'] || undefined}>{loading ? <Loader decorative size="small"/> : icon}{loading ? loadingText : children}</button>;
});
export function IconButton({ label, children, ...props }: Omit<ButtonProps, 'aria-label' | 'variant'> & { label: string }) {
  return <Button {...props} variant="icon" aria-label={label} title={props.title??label}>{children}</Button>;
}

export const RefreshButton = forwardRef<HTMLButtonElement, Omit<ButtonProps,'variant'|'icon'|'children'|'aria-label'> & {label?:string}>(function RefreshButton({label='Atualizar',className='',loading=false,...props},ref){
  return <Button {...props} ref={ref} variant="icon" aria-label={label} title={label} aria-busy={loading||undefined} disabled={props.disabled||loading} className={`etd-refresh-button ${className}`}><RefreshCw size={18} aria-hidden="true" className={loading?'etd-refresh-spinning':undefined}/></Button>;
});

export function CopyButton({value,label='Copiar',onCopied,onError}:{value:string;label?:string;onCopied?:()=>void;onError?:(error:unknown)=>void}) {
  return <IconButton label={label} onClick={()=>{void (async()=>{try{await navigator.clipboard.writeText(value);onCopied?.();}catch(error){onError?.(error);}})();}}><Copy size={18} aria-hidden="true"/></IconButton>;
}

/** Shared creation action; in a page it floats above the global footer. */
export function FloatingAddButton({children,className='',...props}:Omit<ButtonProps,'variant'|'icon'>) {
  return <div className="etd-fab-slot"><Button {...props} aria-label={props['aria-label']??(typeof children==='string'?children:'Adicionar')} title={props.title??(typeof children==='string'?children:'Adicionar')} className={`etd-fab ${className}`} icon={<Plus size={20} aria-hidden="true"/>}><span className="etd-fab-label">{children}</span></Button></div>;
}
export function BackIconButton({label='Voltar à lista',...props}:Omit<ButtonProps,'variant'|'icon'|'children'|'aria-label'>&{label?:string}) {
  return <IconButton {...props} label={label} className={`etd-back-icon ${props.className??''}`}><X size={22} aria-hidden="true"/></IconButton>;
}

/** Compact navigation action; never substitutes for a destructive or primary operation. */
export function NavigationLink({label,onClick,disabled=false}:{label:string;onClick:()=>void;disabled?:boolean}){
 return <Button variant="icon" className="etd-navigation-link" aria-label={label} onClick={onClick} disabled={disabled}><ArrowUpRight size={18} aria-hidden="true"/><span className="etd-navigation-tip" aria-hidden="true">{label}</span></Button>;
}
