import { ProdFeaturedCard, type FeaturedCardProps } from './ProdFeaturedCard';
import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight, Menu, LogOut, UserRoundCog, Shield, UserRound, Folder, type LucideIcon } from 'lucide-react';
import { BrandLogo } from '../components/BrandLogo/BrandLogo';
import { Button, IconButton } from './actions';
import { AnchoredDisclosure } from './overlays';
export type NavItem = {id:string;label:string;icon:LucideIcon;disabled?:boolean;group?:string};
/** Only supplied navigation items are rendered, including inside compact flyouts. */
export function Sidebar({items,active,onSelect,collapsed=false,id,navId,navLabel='Navegação principal',footer,className='',showBrand=true,collapsibleGroups=false,groupIcons={}}: {items:readonly NavItem[];active:string;onSelect:(id:string)=>void;collapsed?:boolean;id?:string;navId?:string;navLabel?:string;footer?:ReactNode;className?:string;showBrand?:boolean;collapsibleGroups?:boolean;groupIcons?:Readonly<Record<string,LucideIcon>>}) {
  const [openGroup,setOpenGroup]=useState<string|null>(null);
  const prefix=useId();
  const groups=Array.from(new Set(items.map(item=>item.group??'')));
  // Start closed. Route changes within the visible group must not collapse it.
  const activeGroup=items.find(item=>item.id===active)?.group??null;
  useEffect(()=>{setOpenGroup(current=>current===activeGroup?current:null);},[active,activeGroup]);
  useEffect(()=>{setOpenGroup(null);},[collapsed]);
  useEffect(()=>{if(openGroup!==null&&!groups.includes(openGroup))setOpenGroup(null);},[openGroup,groups]);
  function selectRoute(id:string){setOpenGroup(null);onSelect(id);}
  function routeButton({id,label,icon:Icon,disabled}:NavItem,child=false,select=selectRoute,interactive=true){
    return <button key={id} type="button" className={`etd-nav-item flex items-center gap-2 ${child?'etd-nav-child':''}`} aria-current={active===id?'page':undefined} aria-label={label} title={collapsed?label:undefined} disabled={disabled} tabIndex={interactive?undefined:-1} onClick={()=>{if(interactive)select(id);}}><Icon size={20} aria-hidden="true"/><span className="etd-nav-label" aria-hidden="true">{label}</span></button>;
  }
  return <aside id={id} className={`etd-nav ${collapsed?'etd-nav-compact':''} ${collapsibleGroups?'etd-nav-submenus':''} ${className}`}>{showBrand&&<div className="etd-nav-brand" role="img" aria-label="Evil Twin Detector">
    <BrandLogo variant="horizontal" mode="light" decorative className="etd-brand-wide etd-brand-light"/>
    <BrandLogo variant="horizontal" mode="dark" decorative className="etd-brand-wide etd-brand-dark"/>
    <BrandLogo variant="symbol" mode="light" decorative className="etd-brand-small etd-brand-light"/>
    <BrandLogo variant="symbol" mode="dark" decorative className="etd-brand-small etd-brand-dark"/>
  </div>}<nav id={navId} aria-label={navLabel} className="grid gap-1">{groups.map((group,index)=>{
    const children=items.filter(item=>(item.group??'')===group);
    const GroupIcon=groupIcons[group]??Folder;
    const nested=collapsibleGroups&&!!group&&(!!groupIcons[group]||children.length>1);
    const selected=children.some(item=>item.id===active);
    const expanded=openGroup===group;
    const panelId=`${prefix}-group-${index}`;
    if(!nested)return <div key={group} className="etd-nav-group">{!collapsibleGroups&&group&&<span className="etd-nav-group-label" aria-hidden={collapsed}>{group}</span>}{children.map(item=>routeButton(item))}</div>;
    if(collapsed)return <div key={group} className="etd-nav-group etd-nav-flyout-anchor"><AnchoredDisclosure key={`${group}:${active}`} label={group} icon={<GroupIcon size={20} aria-hidden="true"/>} placement="right" triggerClass="etd-nav-item etd-nav-parent" active={selected} panelClass="etd-menu-items etd-nav-flyout">{close=><><div className="etd-nav-flyout-title">{group}</div>{children.map(item=>routeButton(item,false,route=>{close();selectRoute(route);}))}</>}</AnchoredDisclosure></div>;
    return <div key={group} className="etd-nav-group etd-nav-accordion"><button type="button" className="etd-nav-item etd-nav-parent flex items-center gap-2" data-active={selected?'true':undefined} aria-expanded={expanded} id={`${panelId}-trigger`} aria-controls={panelId} onClick={()=>setOpenGroup(old=>old===group?null:group)}><GroupIcon size={20} aria-hidden="true"/><span className="etd-nav-label">{group}</span><ChevronDown size={16} className="etd-nav-chevron" aria-hidden="true"/></button><div id={panelId} className="etd-nav-children" data-expanded={expanded} aria-hidden={!expanded} ref={node=>{if(node){if(expanded)node.removeAttribute('inert');else node.setAttribute('inert','');}}} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();event.stopPropagation();setOpenGroup(null);document.getElementById(`${panelId}-trigger`)?.focus();}}}><div className="etd-nav-children-clip"><div className="etd-nav-children-list">{children.map(item=>routeButton(item,true,onSelect,expanded))}</div></div></div></div>;
  })}</nav>{footer}</aside>;
}
export function Navbar({title,actions,onToggle,expanded,controls,toggleLabel,toggleIcon,className=''}: {title:ReactNode;actions?:ReactNode;onToggle?:()=>void;expanded?:boolean;controls?:string;toggleLabel?:string;toggleIcon?:ReactNode;className?:string}) {
  return <header className={`etd-navbar flex flex-wrap items-center justify-between gap-2 ${className}`}><div className="etd-navbar-heading flex items-center gap-2">{onToggle&&<IconButton label={toggleLabel??(expanded?'Recolher navegação':'Expandir navegação')} title={toggleLabel} aria-expanded={expanded} aria-controls={controls} onClick={onToggle}>{toggleIcon??<Menu size={20} aria-hidden="true"/>}</IconButton>}<strong>{title}</strong></div><div className="etd-navbar-actions flex flex-wrap items-center gap-2">{actions}</div></header>;
}
export function Shell({sidebar,navbar,children,className=''}: {sidebar:ReactNode;navbar:ReactNode;children:ReactNode;className?:string}) {return <div className={`etd-shell ${className}`}>{sidebar}<div className="etd-shell-main">{navbar}<div className="etd-shell-body">{children}</div></div></div>;}
export type Tab = {id:string;label:string;content:ReactNode;disabled?:boolean};
export function Tabs({tabs,value,onChange,label='Seções',featured}: {tabs:readonly Tab[];value:string;onChange:(id:string)=>void;label?:string;featured?:FeaturedCardProps}) {
  const prefix=useId(); const refs=useRef<Record<string,HTMLButtonElement|null>>({}); const enabled=tabs.filter(t=>!t.disabled); const selected=enabled.find(t=>t.id===value)??enabled[0];
  const tablist=<div className="etd-tabs flex gap-1" role="tablist" aria-label={label} aria-orientation="horizontal">{tabs.map((t,i)=><button type="button" key={t.id} ref={el=>{refs.current[t.id]=el;}} id={`${prefix}-t${i}`} aria-controls={`${prefix}-p${i}`} role="tab" aria-selected={selected?.id===t.id} tabIndex={selected?.id===t.id?0:-1} disabled={t.disabled} className="etd-tab" onClick={()=>onChange(t.id)} onKeyDown={e=>{const index=enabled.findIndex(x=>x.id===t.id);let next:number;if(e.key==='ArrowRight')next=(index+1)%enabled.length;else if(e.key==='ArrowLeft')next=(index+enabled.length-1)%enabled.length;else if(e.key==='Home')next=0;else if(e.key==='End')next=enabled.length-1;else return;e.preventDefault();const target=enabled[next];if(target){onChange(target.id);refs.current[target.id]?.focus();}}}>{t.label}</button>)}</div>;
  return <div className="etd-controlled-tabs">{featured?<ProdFeaturedCard {...featured}>{tablist}</ProdFeaturedCard>:tablist}{tabs.map((t,i)=><div key={t.id} role="tabpanel" tabIndex={selected?.id===t.id?0:undefined} id={`${prefix}-p${i}`} aria-labelledby={`${prefix}-t${i}`} hidden={selected?.id!==t.id} className="etd-tab-panel">{selected?.id===t.id?t.content:null}</div>)}</div>;
}
export function Stepper({steps,current}: {steps:readonly string[];current:number}) {
  return <ol className="etd-stepper flex flex-wrap items-center gap-3" aria-label="Etapas">{steps.map((step,i)=><li className="etd-step flex items-center gap-2" key={i} aria-current={current===i?'step':undefined}><span className="etd-step-number" aria-hidden="true">{i<current?<Check size={16}/>:i+1}</span><span className="etd-sr-only">{i<current?'Concluída: ':i===current?'Atual: ':'Pendente: '}</span>{step}</li>)}</ol>;
}

export function Breadcrumb({items,onHome}:{items:readonly {label:string;onSelect?:()=>void}[];onHome?:()=>void}) {
  return <nav className="etd-breadcrumb flex items-center gap-2" aria-label="Caminho de navegação"><ol className="flex items-center gap-2">{onHome&&<li><IconButton label="Início" title="Início" onClick={onHome}><svg width={16} height={16} viewBox="0 0 24 24" fill="currentColor" aria-hidden="true" focusable="false"><path d="M12 2.8 1.8 11h2.7v10h5.3v-7h4.4v7h5.3V11h2.7Z"/></svg></IconButton></li>}{items.map((item,i)=><li key={i} className="flex items-center gap-2"><ChevronRight size={14} aria-hidden="true"/>{i===items.length-1?<span aria-current="page">{item.label}</span>:item.onSelect?<button type="button" onClick={item.onSelect}>{item.label}</button>:<span>{item.label}</span>}</li>)}</ol></nav>;
}

export function AppFooter({children='Evil Twin Detector | Universidade Federal de Ouro Preto — UFOP'}:{children?:ReactNode}) {return <footer className="etd-app-footer">{children}</footer>;}
export function BottomNavigation({items,active,onSelect}:{items:readonly NavItem[];active:string;onSelect:(id:string)=>void}) {return <nav className="etd-bottom-nav" aria-label="Navegação rápida">{items.map(({id,label,icon:Icon,disabled})=><Button key={id} variant="ghost" disabled={disabled} aria-label={id==='more'?'Mais opções de navegação':`Acesso rápido: ${label}`} aria-current={active===id?'page':undefined} onClick={()=>onSelect(id)}><Icon size={20} aria-hidden="true"/><span>{label}</span></Button>)}</nav>;}
/** Show authenticated profile data without changing the account/session contract. */
export function AccountMenu({name,email,session,accountType='Usuário comum',onAccount,onSignOut}:{name?:string|null;email?:string|null;session:string;accountType?:'Administrador'|'Usuário comum';onAccount?:()=>void;onSignOut:()=>void}) {
  const displayName=name?.trim()||'Conta verificada';
  const displayEmail=email?.trim()||'E-mail indisponível';
  const initial=Array.from(name?.trim()||email?.trim()||'E')[0].toLocaleUpperCase('pt-BR');
  const fullIdentity=`${displayName} — ${accountType}`;
  return <AnchoredDisclosure label="Menu da conta" triggerTitle={fullIdentity} triggerClass="etd-account-trigger" icon={<span className="etd-account-avatar" aria-hidden="true">{initial}</span>} triggerChildren={<><span className="etd-account-summary"><strong className="etd-account-name">{displayName}</strong><span className="etd-account-role">{accountType}</span></span><ChevronDown size={14} aria-hidden="true"/></>} panelClass="etd-menu-items etd-account-menu">{close=><>
    <div className="etd-app-account-text"><div className="etd-account-menu-identity"><strong>{displayName}</strong><span className={`etd-account-profile-icon ${accountType==='Administrador'?'etd-account-profile-admin':''}`} aria-label={accountType} role="img">{accountType==='Administrador'?<Shield size={12} aria-hidden="true"/>:<UserRound size={12} aria-hidden="true"/>}</span></div><span>{displayEmail}</span>{session!=='Sessão autenticada'&&<span>{session}</span>}</div>
    {onAccount&&<Button variant="ghost" icon={<UserRoundCog size={18} aria-hidden="true"/>} onClick={()=>{close();onAccount();}}>Conta e segurança</Button>}
    <Button variant="ghost" icon={<LogOut size={18} aria-hidden="true"/>} onClick={()=>{close();onSignOut();}}>Sair</Button>
  </>}</AnchoredDisclosure>;
}
