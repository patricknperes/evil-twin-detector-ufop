"""Operational wire views: remove research data before leaving the local API.
Internal domain contracts and stored scientific evidence remain unchanged.
"""
PUBLIC_CODES = frozenset({'BSSID_NOT_IN_APPROVED_REFERENCE', 'SECURITY_DIFFERS_FROM_APPROVED_REFERENCE',
    'UNKNOWN_NETWORK', 'APPROVED_REFERENCE_NOT_FOUND', 'SSID_UNAVAILABLE', 'MODEL_UNAVAILABLE', 'MODEL_NOT_ACTIVATED'})


def technical_read(path: str) -> bool:
    roots = ('/api/v1/ui/networks', '/api/v1/ui/analyses', '/api/v1/networks', '/api/v1/analyses',
             '/api/v1/analysis/scans', '/api/v1/observability/alerts', '/api/v1/observability/evidence')
    return any(path == root or path.startswith(root + '/') for root in roots)


def project(value):
    if isinstance(value, list):
        return [project(item) for item in value]
    if not isinstance(value, dict):
        return value
    # Do not traverse raw metadata, feature vectors or other arbitrary data.
    out = {k: (v if k in {"raw_metadata", "feature_values", "availability_flags"} else project(v))
           for k, v in value.items()}
    if 'analysis_id' in out and 'feature_values' in out:
        for k in ('reference_id', 'anomaly_score', 'threshold', 'model_id', 'model_version', 'artifact_sha256', 'processing_ms'):
            out[k] = None
        out['feature_values'] = {}
        if out['eligibility'] != 'ELIGIBLE':
            out['eligibility'] = 'INSUFFICIENT_CONTEXT'
        out['evidence_codes'] = [c for c in out['evidence_codes'] if c in PUBLIC_CODES]
        if value['status'] == 'CONTEXTO_INSUFICIENTE' and any(c.startswith('MODEL_') for c in value['evidence_codes']):
            out['evidence_codes'] = ['MODEL_UNAVAILABLE']
        out['explanation'] = {'SUSPEITA': 'Alterações observadas; não confirma ataque.',
                              'SEM_ANOMALIA': 'Sem desvio observado; não garante segurança.',
                              'CONTEXTO_INSUFICIENTE': 'Análise inconclusiva.', 'ERRO': 'Falha na análise.'}.get(value['status'], 'Não analisado.')
    if 'observation_id' in out and 'raw_metadata' in out:
        out['raw_metadata'] = {}
        out['quality_flags'] = []
        out['availability_flags'] = {k: 'UNAVAILABLE' for k in out['availability_flags'] if value.get(k) is None}
        out['collector_version'] = 'local'
    if 'available' in out and 'artifact_sha256' in out:
        for k in ('model_id', 'model_version', 'feature_schema_version', 'artifact_sha256', 'threshold'):
            out[k] = None
        out['reason_code'] = None if out['available'] else 'MODEL_UNAVAILABLE'
    if 'alert_id' in out:
        out['model_version'] = None
        out['reference_id'] = None
        out['message'] = 'Alterações observadas; verifique a origem da rede. Não confirma ataque.'
    if 'evidence' in out:
        out['evidence'] = [e for e in out['evidence'] if e.get('code') in PUBLIC_CODES]
        for k in ('feature_duration_ms', 'inference_duration_ms', 'processing_duration_ms'):
            if k in out:
                out[k] = None
    return out
