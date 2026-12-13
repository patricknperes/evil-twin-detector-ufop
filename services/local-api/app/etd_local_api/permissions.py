"""Central policy for administrative local HTTP operations (F01)."""
from fastapi import HTTPException, Request


def local_admin_capability(path: str) -> str | None:
    if path == '/api/v1/science' or path.startswith('/api/v1/science/') or path == '/api/v1/laboratory' or path.startswith('/api/v1/laboratory/'):
        return 'science'
    if path == '/api/v1/references' or path.startswith('/api/v1/references/') or path == '/api/v1/model/active':
        return 'models'
    if path == '/api/v1/model/experimental' or path.startswith('/api/v1/model/experimental/'):
        return 'models'
    if path == '/api/v1/diagnostics':
        return 'diagnostics'
    if path in {'/api/v1/observability/overview', '/api/v1/observability/performance'}:
        return 'metrics'
    if path == '/api/v1/reports/export':
        return 'reports'
    return None


async def verify_admin_request(request: Request, profile_id: str) -> None:
    verifier = request.app.state.import_grants
    if verifier is None or not profile_id:
        raise HTTPException(status_code=403, detail='ADMIN_GRANT_REQUIRED')
    route = request.url.path + ('?' + request.url.query if request.url.query else '')
    actor = verifier.check(request.headers.get('x-etd-admin-grant', ''), request.method, route, await request.body())
    if actor != profile_id:
        raise HTTPException(status_code=403, detail='ADMIN_AUTH_CONTEXT_CHANGED')
