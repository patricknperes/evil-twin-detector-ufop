import { Menu, X } from 'lucide-react';
import { Navbar, AccountMenu } from '../../design-system/navigation';
import { ThemeToggle } from '../../design-system/ThemeToggle';
import { BrandLogo } from '../../components/BrandLogo/BrandLogo';
import { AlertNotificationCenter } from '../../../modules/observability/alerts/AlertNotificationCenter';
import type { AuthStatus } from '@etd/contracts';
export type ServiceState = 'checking' | 'online' | 'offline';
export function Topbar({ administrative = false, accountIsAdmin = administrative, offlineLimited, onOpenMenu, menuOpen, onToggleSidebar, sidebarCollapsed, onOpenReports, onOpenNetwork, refreshSeconds = 10, auth, onSignOut, onAccount }: {
  page?: string; administrative?: boolean; accountIsAdmin?:boolean; serviceState: ServiceState; offlineLimited: boolean; onOpenMenu?:()=>void; menuOpen?:boolean; onToggleSidebar?:()=>void; sidebarCollapsed?:boolean; onOpenReports?:()=>void; onOpenNetwork?:(id:string)=>void; refreshSeconds?:number; auth?:AuthStatus; onSignOut?:()=>void; onAccount?:()=>void;
}) {
  const ToggleIcon = onOpenMenu ? (menuOpen?X:Menu) : sidebarCollapsed ? Menu : X;
  const email=auth?.account?.email ?? undefined;
  return <Navbar className="etd-app-topbar" onToggle={onOpenMenu??onToggleSidebar} expanded={onOpenMenu?menuOpen:!sidebarCollapsed} controls={onOpenMenu?'mobile-navigation':'main-navigation'}
    toggleLabel={onOpenMenu?'Abrir menu principal':sidebarCollapsed?'Expandir menu lateral':'Recolher menu lateral'} toggleIcon={<ToggleIcon size={20} aria-hidden="true"/>}
    title={<BrandLogo className="etd-header-logo"/>}
    actions={<>
      {offlineLimited && <span className="etd-app-session-tag" title="Sessão local limitada (sem internet)"><span className="etd-session-full">Sessão local limitada (sem internet)</span><span className="etd-session-short" aria-label="Sessão local limitada (sem internet)">Local limitada</span></span>}
      <ThemeToggle/>
      <AlertNotificationCenter key={String(administrative)} administrative={administrative} refreshSeconds={refreshSeconds} onOpenReports={onOpenReports} onOpenNetwork={onOpenNetwork}/>
      {auth&&onSignOut&&<AccountMenu name={auth.account?.display_name} email={email} accountType={accountIsAdmin?'Administrador':'Usuário comum'} session={offlineLimited?'Sessão local limitada (sem internet)':'Sessão autenticada'} onAccount={onAccount} onSignOut={onSignOut}/>}
    </>}/>;
}
