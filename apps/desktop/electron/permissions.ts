/** Privileged local routes; keep in sync with etd_local_api.permissions. */
export function localAdminCapability(route: string): string | null {
  const pathname = route.split('?')[0];
  if (pathname === '/api/v1/science' || pathname.startsWith('/api/v1/science/') || pathname === '/api/v1/laboratory' || pathname.startsWith('/api/v1/laboratory/')) return 'science';
  if (pathname === '/api/v1/references' || pathname.startsWith('/api/v1/references/') || pathname === '/api/v1/model/active') return 'models';
  if (pathname === '/api/v1/model/experimental' || pathname.startsWith('/api/v1/model/experimental/')) return 'models';
  if (pathname === '/api/v1/diagnostics') return 'diagnostics';
  if (pathname === '/api/v1/observability/overview' || pathname === '/api/v1/observability/performance') return 'metrics';
  if (pathname === '/api/v1/reports/export') return 'reports';
  return null;
}

/** Shared endpoints can return full data only with a live administrative grant. */
export function technicalRead(route: string): boolean {
  const pathname = route.split('?')[0];
  return ['/api/v1/ui/networks','/api/v1/ui/analyses','/api/v1/networks','/api/v1/analyses',
    '/api/v1/analysis/scans','/api/v1/observability/alerts','/api/v1/observability/evidence']
    .some(root => pathname === root || pathname.startsWith(root + '/'));
}
