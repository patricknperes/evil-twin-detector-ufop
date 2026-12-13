import { Activity, Database, History, LayoutDashboard, LogOut,
  Radar, Settings, UserRoundCog, Wifi, Brain, ChartNoAxesCombined, Users, FileUp, Bell, FlaskConical, ChartLine, Boxes } from 'lucide-react';
import type { Route } from '../../../app/routes';
import type { AuthStatus } from '@etd/contracts';
import { Sidebar as DesignSidebar } from '../../design-system/navigation';
import { Button } from '../../design-system/actions';

const icons = { dashboard: LayoutDashboard, scan: Radar, networks: Wifi, history: History,
  observability: Bell, model: Boxes, science: FlaskConical, datasets: Database, training: Brain, evaluation: ChartLine, metrics: ChartNoAxesCombined, diagnostics: Activity,
  settings: Settings, security: UserRoundCog, admin: Users, imports: FileUp } satisfies Record<Route, typeof Wifi>;
const groupIcons = {Monitoramento: Activity, 'Laboratório': FlaskConical, Sistema: Settings};
const routeGroups: Record<Route,string> = {
  dashboard:'Visão geral', scan:'Monitoramento', networks:'Monitoramento', history:'Monitoramento',
  observability:'Monitoramento', model:'Laboratório', science:'Laboratório', datasets:'Laboratório', training:'Laboratório', evaluation:'Laboratório', metrics:'Laboratório',
  diagnostics:'Sistema', settings:'Sistema', security:'Sistema', admin:'Administração', imports:'Laboratório',
};
export type NavigationItem = { id: Route; label: string };
export interface SidebarProps {
  items: readonly NavigationItem[]; route: Route; collapsed: boolean; onToggle: () => void;
  onNavigate: (route: Route) => void; auth: AuthStatus; onSignOut: () => void;
}
export function Sidebar({ items, route, collapsed, onNavigate, auth, onSignOut, drawer=false }: SidebarProps & {drawer?:boolean}) {
  const sessionLabel = auth.mode === 'OFFLINE_LIMITED' ? 'Sessão local limitada (sem internet)' : 'Sessão autenticada';
  return <DesignSidebar className="etd-app-sidebar" id={drawer?undefined:'desktop-sidebar'} navId="main-navigation" navLabel="Menu principal"
    showBrand={drawer} collapsibleGroups groupIcons={groupIcons} items={items.map(item=>({...item,icon:icons[item.id],group:routeGroups[item.id]}))} active={route} collapsed={collapsed}
    onSelect={id=>{const target=items.find(item=>item.id===id);if(target)onNavigate(target.id);}}
    footer={drawer?<div className="etd-app-account">
      <div className={collapsed?'etd-sr-only':'etd-app-account-text'}><strong>{sessionLabel}</strong><span>{auth.account?.email || 'Conta verificada'}</span></div>
      <Button variant="ghost" className="etd-app-signout" aria-label="Sair" title="Sair" icon={<LogOut size={20} aria-hidden="true"/>} onClick={onSignOut}>{!collapsed&&'Sair'}</Button>
    </div>:undefined}/>;
}
