"""Factual local performance measurements, explainable evidence and non-alarmist alerts.

No inferences are performed here. This module never labels a Wi-Fi network malicious.
"""
from __future__ import annotations

import hashlib
import hmac
import os
import secrets
import sys
from datetime import date, datetime, timedelta, timezone
from typing import Literal
from uuid import UUID, uuid4

from fastapi import APIRouter, Depends, HTTPException, Query
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import (AlertEventRow, AnalysisPerformanceRow, AnalysisResultRow,
                     DeviceSetting, LocalScan, ScanPerformanceRow, WifiObservationRow)

ALERT_POLICY_KEY = 'alerts_policy_v1'
ALERT_SALT_KEY = 'alerts_dedup_salt_v1'

# Operational observational evidence is not a post-hoc mathematical model explanation.
EVIDENCE = {
    'UNKNOWN_NETWORK': ('Rede sem referência', 'SSID não está associado a uma referência local aprovada.', 'CONTEXTO'),
    'SSID_UNAVAILABLE': ('SSID indisponível', 'O coletor não informou um SSID utilizável.', 'QUALIDADE'),
    'BSSID_NOT_IN_APPROVED_REFERENCE': ('BSSID inesperado', 'BSSID observado não consta na referência local aprovada; ambientes legítimos podem ter vários APs.', 'OBSERVAVEL'),
    'SECURITY_DIFFERS_FROM_APPROVED_REFERENCE': ('Segurança diferente', 'A configuração de segurança difere da referência local; não é prova de ataque.', 'OBSERVAVEL'),
    'MODEL_UNAVAILABLE': ('Modelo indisponível', 'Não há modelo científico aprovado para esta inferência.', 'ELEGIBILIDADE'),
    'MODEL_NOT_ACTIVATED': ('Modelo não ativado', 'O modelo não recebeu liberação científica para uso.', 'ELEGIBILIDADE'),
    'APPROVED_REFERENCE_NOT_FOUND': ('Sem referência aprovada', 'Falta referência local aprovada no contexto desta rede.', 'ELEGIBILIDADE'),
    'REFERENCE_NOT_FROZEN': ('Referência não congelada', 'Referência local ainda não está consolidada.', 'ELEGIBILIDADE'),
    'ATOMIC_SCAN_NOT_CONFIRMED': ('Varredura não atômica', 'Não é possível confirmar que os registros vieram da mesma varredura.', 'QUALIDADE'),
    'BAND_UNVERIFIED': ('Banda não confirmada', 'Faltam informações confiáveis de frequência para este perfil.', 'QUALIDADE'),
    'MIXED_BANDS': ('Bandas diferentes', 'O conjunto de observações contém bandas distintas.', 'QUALIDADE'),
    'MISSING_SSID_OR_BSSID_IN_ATOMIC_SCAN': ('Identificação insuficiente', 'Faltam SSID/BSSID completos no contexto da varredura.', 'QUALIDADE'),
    'MISSING_SECURITY_IN_ATOMIC_SCAN': ('Segurança indisponível', 'Informações necessárias de segurança estão ausentes.', 'QUALIDADE'),
    'ZERO_RSSI_REVIEW_REQUIRED': ('Sinal precisa de revisão', 'Valor de sinal marcado como duvidoso pelo coletor.', 'QUALIDADE'),
    'INFERENCE_FAILED': ('Erro na inferência', 'O mecanismo não concluiu a análise.', 'ERRO'),
    'REFERENCE_CONTEXT_MISMATCH': ('Referência incompatível', 'O registro não corresponde ao contexto da referência escolhida.', 'ELEGIBILIDADE'),
    'UNAVAILABLE_OR_INVALID': ('Campo inválido', 'Atributo obrigatório não está disponível ou está fora dos limites.', 'QUALIDADE'),
}


def explain_codes(codes: list[str]) -> list[dict[str, str]]:
    result = []
    for raw in dict.fromkeys(codes[:50]):
        if raw in EVIDENCE:
            title, detail, kind = EVIDENCE[raw]
        else:
            title, detail, kind = ('Diagnóstico técnico', 'Consulte a disponibilidade de dados e a versão do modelo.', 'ELEGIBILIDADE')
        result.append({'code': raw, 'title': title, 'detail': detail, 'kind': kind})
    return result


class StrictModel(BaseModel):
    model_config = ConfigDict(extra='forbid')


class AlertPolicy(StrictModel):
    enabled: bool = True
    cooldown_seconds: int = Field(default=1800, ge=60, le=86400)
    # Deliberately in-app only. Native OS notifications require explicit platform policy.
    channel: Literal['IN_APP'] = 'IN_APP'


class AlertView(StrictModel):
    alert_id: UUID
    analysis_id: UUID
    observation_id: UUID
    created_at_utc: datetime
    state: Literal['NEW', 'ACKNOWLEDGED', 'DISMISSED']
    acknowledged_at_utc: datetime | None
    model_version: str
    reference_id: UUID
    evidence: list[dict[str, str]]
    message: str = 'Observação elegível com desvio acima do limiar. Não confirma ataque.'


class AlertPage(StrictModel):
    items: list[AlertView]
    total: int
    unread: int
    limit: int
    offset: int


class ScanPerformanceView(StrictModel):
    scan_id: UUID
    platform: str
    requested_at_utc: datetime
    scan_duration_ms: float | None
    normalize_duration_ms: float | None
    persistence_duration_ms: float | None
    analysis_duration_ms: float | None
    end_to_end_ms: float | None
    process_cpu_delta_ms: float | None
    memory_rss_bytes: int | None
    memory_reason_code: str | None
    observation_count: int
    eligible_count: int | None


class PerformancePage(StrictModel):
    items: list[ScanPerformanceView]
    total: int
    limit: int
    offset: int


class Overview(StrictModel):
    scan_count: int
    observation_count: int
    analysis_count: int
    eligible_count: int
    suspicious_count: int
    inconclusive_count: int
    alert_count: int
    unread_alerts: int
    instrumented_scans: int
    mean_end_to_end_ms: float | None
    mean_inference_ms: float | None
    coverage_ratio: float | None
    historical_import_jobs: int | None = None
    limitations: list[str]


def policy_for(db: Session) -> AlertPolicy:
    stored = db.get(DeviceSetting, ALERT_POLICY_KEY)
    if stored is None:
        return AlertPolicy()
    try:
        return AlertPolicy.model_validate(stored.value)
    except ValueError:
        return AlertPolicy(enabled=False)


def save_policy(db: Session, policy: AlertPolicy) -> AlertPolicy:
    db.merge(DeviceSetting(key=ALERT_POLICY_KEY,
                           value=policy.model_dump(mode='json'),
                           updated_at_utc=datetime.now(timezone.utc).isoformat()))
    db.commit()
    return policy


def rss_bytes() -> tuple[int | None, str | None]:
    """Measure current process RSS, not historical peak or a machine-wide estimate."""
    if sys.platform.startswith('linux'):
        try:
            with open('/proc/self/statm', encoding='ascii') as stream:
                resident_pages = int(stream.read().split()[1])
            return resident_pages * os.sysconf('SC_PAGE_SIZE'), None
        except (OSError, ValueError, IndexError):
            return None, 'RSS_NOT_AVAILABLE'
    if sys.platform == 'win32':
        try:
            import ctypes
            from ctypes import wintypes

            class ProcessMemoryCounters(ctypes.Structure):
                _fields_ = [('cb', wintypes.DWORD), ('PageFaultCount', wintypes.DWORD),
                            ('PeakWorkingSetSize', ctypes.c_size_t), ('WorkingSetSize', ctypes.c_size_t),
                            ('QuotaPeakPagedPoolUsage', ctypes.c_size_t), ('QuotaPagedPoolUsage', ctypes.c_size_t),
                            ('QuotaPeakNonPagedPoolUsage', ctypes.c_size_t), ('QuotaNonPagedPoolUsage', ctypes.c_size_t),
                            ('PagefileUsage', ctypes.c_size_t), ('PeakPagefileUsage', ctypes.c_size_t)]
            counter = ProcessMemoryCounters()
            counter.cb = ctypes.sizeof(counter)
            handle = ctypes.windll.kernel32.GetCurrentProcess()
            if ctypes.windll.psapi.GetProcessMemoryInfo(handle, ctypes.byref(counter), counter.cb):
                return int(counter.WorkingSetSize), None
        except (AttributeError, OSError, ValueError):
            pass
    return None, 'RSS_UNAVAILABLE_ON_PLATFORM'


def upsert_scan_metrics(db: Session, *, scan_id: UUID, observation_count: int,
                        scan_ms: float | None, normalize_ms: float | None, persistence_ms: float | None,
                        end_to_end_ms: float | None, process_cpu_ms: float | None) -> None:
    rss, reason = rss_bytes()
    row = db.get(ScanPerformanceRow, str(scan_id))
    if row is None:
        row = ScanPerformanceRow(scan_id=str(scan_id), normalized_at_utc=datetime.now(timezone.utc).isoformat(),
                                 observation_count=0, metric_version='phase11')
        db.add(row)
    row.observation_count = observation_count
    row.scan_duration_ms = scan_ms
    row.eligible_count = db.scalar(select(func.count()).select_from(AnalysisResultRow)
       .join(WifiObservationRow, AnalysisResultRow.observation_id == WifiObservationRow.observation_id)
       .where(WifiObservationRow.scan_id == str(scan_id), AnalysisResultRow.eligibility == 'ELIGIBLE')) or 0
    row.normalize_duration_ms = normalize_ms
    row.persistence_duration_ms = persistence_ms
    row.end_to_end_ms = end_to_end_ms
    row.process_cpu_delta_ms = process_cpu_ms
    row.memory_rss_bytes = rss
    row.memory_reason_code = reason
    db.commit()


def add_eligible_alert(db: Session, result, observation, *, cached: bool) -> bool:
    """Append one event after scoring; no alert from cached or inconclusive observations."""
    if (result.status.value != 'SUSPEITA' or result.eligibility.value != 'ELIGIBLE'
            or result.origin != 'LIVE_SCAN' or cached or result.anomaly_score is None
            or result.threshold is None or result.anomaly_score <= result.threshold
            or not result.reference_id or not result.model_version or not observation.bssid
            or not policy_for(db).enabled):
        return False
    salt_setting = db.get(DeviceSetting, ALERT_SALT_KEY)
    if salt_setting is None:
        salt_setting = DeviceSetting(key=ALERT_SALT_KEY, value={'hex': secrets.token_hex(32)},
                                    updated_at_utc=datetime.now(timezone.utc).isoformat())
        db.add(salt_setting)
        db.flush()
    key_material = f'{result.reference_id}|{result.model_version}|{observation.bssid.strip().upper()}'.encode('utf-8')
    digest = hmac.new(bytes.fromhex(salt_setting.value['hex']), key_material, hashlib.sha256).hexdigest()
    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(seconds=policy_for(db).cooldown_seconds)).isoformat()
    previous = db.scalar(select(AlertEventRow.alert_id).where(
        AlertEventRow.dedup_key == digest, AlertEventRow.created_at_utc >= cutoff).limit(1))
    if previous:
        return False
    db.add(AlertEventRow(alert_id=str(uuid4()), analysis_id=str(result.analysis_id),
                         observation_id=str(result.observation_id), dedup_key=digest,
                         created_at_utc=now.isoformat(), state='NEW', acknowledged_at_utc=None,
                         model_version=result.model_version, reference_id=str(result.reference_id),
                         evidence_codes=list(result.evidence_codes)))
    return True


def _view(row: AlertEventRow) -> AlertView:
    return AlertView(alert_id=row.alert_id, analysis_id=row.analysis_id,
                     observation_id=row.observation_id, created_at_utc=row.created_at_utc,
                     state=row.state, acknowledged_at_utc=row.acknowledged_at_utc,
                     model_version=row.model_version, reference_id=row.reference_id,
                     evidence=explain_codes(row.evidence_codes))


def build_observability_router(get_session) -> APIRouter:
    router = APIRouter(prefix='/api/v1/observability', tags=['observability'])

    @router.get('/evidence/{analysis_id}')
    def analysis_evidence(analysis_id: UUID, db: Session = Depends(get_session)):
        row = db.get(AnalysisResultRow, str(analysis_id))
        if row is None:
            raise HTTPException(404, 'Analysis not found')
        perf = db.get(AnalysisPerformanceRow, str(analysis_id))
        return {'analysis_id': str(analysis_id), 'evidence': explain_codes(row.evidence_codes),
                'explanation_scope': 'OBSERVATIONAL_NOT_CAUSAL',
                'feature_duration_ms': perf.feature_duration_ms if perf else None,
                'inference_duration_ms': perf.inference_duration_ms if perf else None,
                'processing_duration_ms': row.processing_ms}

    @router.get('/alert-policy', response_model=AlertPolicy)
    def get_alert_policy(db: Session = Depends(get_session)):
        return policy_for(db)

    @router.put('/alert-policy', response_model=AlertPolicy)
    def update_alert_policy(value: AlertPolicy, db: Session = Depends(get_session)):
        return save_policy(db, value)

    @router.get('/alerts', response_model=AlertPage)
    def alerts(db: Session = Depends(get_session), limit: int = Query(20, ge=1, le=100),
               offset: int = Query(0, ge=0, le=1000000),
               state: Literal['NEW', 'ACKNOWLEDGED', 'DISMISSED'] | None = None):
        query = select(AlertEventRow)
        count = select(func.count()).select_from(AlertEventRow)
        if state:
            query = query.where(AlertEventRow.state == state)
            count = count.where(AlertEventRow.state == state)
        total = db.scalar(count) or 0
        unread = db.scalar(select(func.count()).select_from(AlertEventRow).where(AlertEventRow.state == 'NEW')) or 0
        rows = db.scalars(query.order_by(AlertEventRow.created_at_utc.desc(), AlertEventRow.alert_id.desc())
                          .limit(limit).offset(offset)).all()
        return AlertPage(items=[_view(row) for row in rows], total=total, unread=unread,
                         limit=limit, offset=offset)

    @router.post('/alerts/{alert_id}/state', response_model=AlertView)
    def update_alert(alert_id: UUID, state: Literal['ACKNOWLEDGED', 'DISMISSED'],
                     db: Session = Depends(get_session)):
        row = db.get(AlertEventRow, str(alert_id))
        if row is None:
            raise HTTPException(404, 'Alert not found')
        if row.state != 'NEW':
            raise HTTPException(409, 'Alert already handled')
        row.state = state
        row.acknowledged_at_utc = datetime.now(timezone.utc).isoformat()
        db.commit()
        return _view(row)

    @router.get('/performance', response_model=PerformancePage)
    def performance(db: Session = Depends(get_session), limit: int = Query(20, ge=1, le=100),
                    offset: int = Query(0, ge=0, le=1000000),
                    platform: Literal['WINDOWS', 'LINUX'] | None = None):
        stmt = select(LocalScan, ScanPerformanceRow).join(
            ScanPerformanceRow, LocalScan.scan_id == ScanPerformanceRow.scan_id)
        if platform:
            stmt = stmt.where(LocalScan.platform == platform)
        total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
        rows = db.execute(stmt.order_by(LocalScan.requested_at_utc.desc())
                          .limit(limit).offset(offset)).all()
        return PerformancePage(items=[ScanPerformanceView(
            scan_id=s.scan_id, platform=s.platform, requested_at_utc=s.requested_at_utc,
            scan_duration_ms=m.scan_duration_ms, normalize_duration_ms=m.normalize_duration_ms,
            persistence_duration_ms=m.persistence_duration_ms,
            analysis_duration_ms=m.analysis_duration_ms, end_to_end_ms=m.end_to_end_ms,
            process_cpu_delta_ms=m.process_cpu_delta_ms, memory_rss_bytes=m.memory_rss_bytes,
            memory_reason_code=m.memory_reason_code, observation_count=m.observation_count,
            eligible_count=m.eligible_count) for s,m in rows],
            total=total, limit=limit, offset=offset)

    @router.get('/overview', response_model=Overview)
    def overview(db: Session = Depends(get_session)):
        grouped = dict(db.execute(select(AnalysisResultRow.status, func.count()).group_by(AnalysisResultRow.status)).all())
        total = sum(grouped.values())
        eligible = db.scalar(select(func.count()).select_from(AnalysisResultRow)
                             .where(AnalysisResultRow.eligibility == 'ELIGIBLE')) or 0
        instrumented = db.scalar(select(func.count()).select_from(ScanPerformanceRow)) or 0
        return Overview(scan_count=db.scalar(select(func.count()).select_from(LocalScan)) or 0,
                        observation_count=db.scalar(select(func.count()).select_from(WifiObservationRow)) or 0,
                        analysis_count=total, eligible_count=eligible,
                        suspicious_count=grouped.get('SUSPEITA', 0),
                        inconclusive_count=grouped.get('CONTEXTO_INSUFICIENTE', 0),
                        alert_count=db.scalar(select(func.count()).select_from(AlertEventRow)) or 0,
                        unread_alerts=db.scalar(select(func.count()).select_from(AlertEventRow)
                                                .where(AlertEventRow.state == 'NEW')) or 0,
                        instrumented_scans=instrumented,
                        mean_end_to_end_ms=db.scalar(select(func.avg(ScanPerformanceRow.end_to_end_ms))),
                        mean_inference_ms=db.scalar(select(func.avg(AnalysisPerformanceRow.inference_duration_ms))),
                        coverage_ratio=(eligible / total) if total else None,
                        historical_import_jobs=None,
                        limitations=['Contagens e médias restritas a registros locais efetivamente persistidos.',
                                     'Latência operacional não equivale ao tempo de inferência.',
                                     'Uma anomalia não confirma ataque Evil Twin.'])

    return router
