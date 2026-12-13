import type { ReactNode } from 'react';
import { Inbox, Search, CircleAlert, ShieldAlert, RadioTower, type LucideIcon } from 'lucide-react';
import { Button } from './actions';
import {SectionHeader} from './SectionHeader';
import {EmptyIllustration,type EmptyIllustrationId} from './EmptyIllustration';
export function Card({ children, title, description, actions, className='', headingLevel=3 }: {children?:ReactNode;title?:ReactNode;description?:ReactNode;actions?:ReactNode;className?:string;headingLevel?:2|3}) {
  return <section className={`etd-card ${className}`}>{(title || description || actions) && <SectionHeader title={title} subtitle={description} actions={actions} headingLevel={headingLevel} className="etd-card-head"/>}{children}</section>;
}
export function MetricCard({ label,value,unit,hint,icon:Icon }: {label:string;value:ReactNode;unit?:string;hint?:ReactNode;icon?:LucideIcon}) {
  return <div className="etd-card"><div className="etd-metric-label flex items-center gap-2">{Icon&&<Icon size={20} aria-hidden="true"/>}{label}</div><div className="etd-metric">{value}{unit&&<span className="etd-unit"> {unit}</span>}</div>{hint&&<div className="etd-caption">{hint}</div>}</div>;
}
export type EmptyKind='initial'|'no-observations'|'no-results'|'error'|'permission';
const empties: Record<EmptyKind,{icon:LucideIcon;title:string;description:string}> = {
  initial:{icon:Inbox,title:'Nenhuma sessão cadastrada',description:'Cadastre uma sessão para iniciar a coleta.'},
  'no-observations':{icon:RadioTower,title:'Nenhuma observação retornada',description:'A varredura terminou sem observações disponíveis. Isso não indica segurança da rede.'},
  'no-results':{icon:Search,title:'Nenhum resultado encontrado',description:'Ajuste a pesquisa ou os filtros para consultar outras observações.'},
  error:{icon:CircleAlert,title:'Não foi possível concluir a varredura',description:'Verifique o diagnóstico e tente novamente.'},
  permission:{icon:ShieldAlert,title:'Permissão necessária',description:'Esta operação requer uma permissão disponível para sua conta.'},
};
export function EmptyState({kind='initial',title,description,action,icon,children,illustration}: {kind?:EmptyKind;illustration?:EmptyIllustrationId;title?:ReactNode;description?:ReactNode;action?:{label:string;onClick:()=>void;variant?:'primary'|'secondary';disabled?:boolean};icon?:LucideIcon;children?:ReactNode}) {
  const preset=empties[kind]; const Icon=icon??preset.icon;
  const art=kind==='error'||(kind==='permission'&&illustration!=='security')?undefined:illustration;
  return <div role={kind==='error'?'alert':undefined} className={`etd-empty grid justify-items-center gap-2${art?' etd-empty-illustrated':''}`}>{art?<EmptyIllustration id={art}/>:<Icon size={48} strokeWidth={2} aria-hidden="true"/>}<h3>{title??preset.title}</h3><div className="etd-empty-copy">{description??preset.description}</div>{children}{action&&<Button variant={action.variant??"secondary"} disabled={action.disabled} onClick={action.onClick}>{action.label}</Button>}</div>;
}
