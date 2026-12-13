import type { AdminMe, AuthMode } from '@etd/contracts';
export type Route = 'dashboard' | 'scan' | 'networks' | 'history' | 'observability' | 'model' | 'diagnostics' | 'settings' | 'security' | 'admin' | 'imports' | 'science' | 'datasets' | 'training' | 'evaluation' | 'metrics';
type Access = 'local' | 'admin' | 'admin-mfa';
export const routes: Array<{ id: Route; label: string; access: Access }> = [
  { id: 'dashboard', label: 'Dashboard', access: 'local' },
  { id: 'scan', label: 'Varreduras', access: 'local' },
  { id: 'networks', label: 'Redes', access: 'local' },
  { id: 'history', label: 'Histórico', access: 'local' },
  { id: 'observability', label: 'Alertas', access: 'local' },
  { id: 'science', label: 'Coleta científica', access: 'admin-mfa' },
  { id: 'datasets', label: 'Datasets', access: 'admin-mfa' },
  { id: 'training', label: 'Treinamento', access: 'admin-mfa' },
  { id: 'evaluation', label: 'Avaliação', access: 'admin-mfa' },
  { id: 'model', label: 'Modelos', access: 'admin-mfa' },
  { id: 'metrics', label: 'Métricas e relatórios', access: 'admin-mfa' },
  { id: 'imports', label: 'Importações', access: 'admin-mfa' },
  { id: 'diagnostics', label: 'Diagnósticos', access: 'admin-mfa' },
  { id: 'settings', label: 'Configurações', access: 'local' },
  { id: 'security', label: 'Conta e segurança', access: 'local' },
  { id: 'admin', label: 'Administração', access: 'admin' },
];
export function accessFor(mode: AuthMode, me: AdminMe | null) {
  const local = mode === 'AUTHENTICATED' || mode === 'OFFLINE_LIMITED';
  const admin = mode === 'AUTHENTICATED' && me?.role === 'MASTER_ADMIN';
  return { local, admin, privileged: admin && me?.aal === 'aal2' };
}
export function visibleRoutes(mode: AuthMode, me: AdminMe | null) {
  const access = accessFor(mode, me);
  return routes.filter(r => access.local && (r.access === 'local' || (r.access === 'admin' ? access.admin : access.privileged)))
    .map(r => ({id:r.id, label:!access.privileged && r.id === 'dashboard' ? 'Visão geral' : !access.privileged && r.id === 'networks' ? 'Redes Wi-Fi' : r.label}));
}
