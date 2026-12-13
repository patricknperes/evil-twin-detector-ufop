"""Bounded local CSV/PDF reports. Never execute formulas or fabricate model metrics."""
from __future__ import annotations

import base64
import csv
import hashlib
import io
from datetime import date, datetime, time, timedelta, timezone
from typing import Literal
from xml.sax.saxutils import escape

from fastapi import APIRouter, Depends, HTTPException, Request
from pydantic import BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .models import (AnalysisResultRow, LocalScan, ScanPerformanceRow,
                     WifiObservationRow)
from .inference import InferenceEngine
from .observability import explain_codes

MAX_CSV_ROWS = 5000
MAX_PDF_ROWS = 500


def safe_csv(value: object) -> str:
    """Escape user-provided spreadsheet formulae even after leading whitespace."""
    data = '' if value is None else str(value)
    if data.lstrip(' \t\r\n\ufeff').startswith(('=', '+', '-', '@')) or data.startswith(('\t', '\r', '\n', '\ufeff')):
        return "'" + data
    return data


def mask_ssid(value: str | None) -> str:
    return "[SSID oculto]" if value else ""


def mask_bssid(value: str | None) -> str:
    if not value:
        return ''
    # Preserve OUI only; not sufficient to identify the particular AP.
    groups = value.upper().replace('-', ':').split(':')
    return ':'.join(groups[:3]) + ':**:**:**' if len(groups) == 6 else '**:**:**:**:**:**'


class StrictModel(BaseModel):
    model_config = ConfigDict(extra='forbid')


class ReportQuery(StrictModel):
    source: Literal['SCANS', 'NETWORKS', 'ANALYSES', 'SCIENTIFIC']
    format: Literal['CSV', 'PDF']
    date_from: date | None = None
    date_to: date | None = None
    status: str | None = Field(default=None, max_length=32)
    mask_identifiers: bool = True
    confirm_unmasked: bool = False

    @model_validator(mode='after')
    def validate_request(self):
        if self.date_from and self.date_to and self.date_from > self.date_to:
            raise ValueError('Invalid date interval')
        if not self.mask_identifiers and not self.confirm_unmasked:
            raise ValueError('Explicit authorization required for unmasked BSSID export')
        allow = {
            'SCANS': {'PENDING', 'RUNNING', 'COMPLETED', 'FAILED', 'CANCELLED'},
            'NETWORKS': set(),
            'ANALYSES': {'SEM_ANOMALIA', 'SUSPEITA', 'CONTEXTO_INSUFICIENTE', 'ERRO'},
            'SCIENTIFIC': set(),
        }
        if self.status and self.status not in allow[self.source]:
            raise ValueError('Status does not match report source')
        if self.source == 'SCIENTIFIC' and (self.status or self.date_from or self.date_to):
            raise ValueError('Scientific manifest is not a time-filtered operational history')
        return self


class ReportPayload(StrictModel):
    source: str
    format: str
    generated_at_utc: datetime
    total_records: int
    sha256: str
    content_type: str
    content_base64: str
    limitations: list[str]


def _bound(field, start: date | None, end: date | None):
    limits = []
    if start:
        limits.append(field >= datetime.combine(start, time.min, timezone.utc).isoformat())
    if end:
        limits.append(field < datetime.combine(end + timedelta(days=1), time.min, timezone.utc).isoformat())
    return limits


def _source_rows(db: Session, request: ReportQuery, limit: int):
    """Order and total are measured on the same filtered query, never silently truncated."""
    if request.source == 'SCANS':
        stmt = select(LocalScan, ScanPerformanceRow).outerjoin(
            ScanPerformanceRow, LocalScan.scan_id == ScanPerformanceRow.scan_id)
        stmt = stmt.where(*_bound(LocalScan.requested_at_utc, request.date_from, request.date_to))
        if request.status:
            stmt = stmt.where(LocalScan.status == request.status)
        stmt = stmt.order_by(LocalScan.requested_at_utc.desc(), LocalScan.scan_id.desc())
        headers = ['scan_id', 'requested_at_utc', 'platform', 'state', 'source', 'APs',
                   'scan_ms', 'normalization_ms', 'persistence_ms', 'analysis_ms',
                   'end_to_end_ms', 'process_cpu_delta_ms', 'memory_rss_bytes', 'eligible_count']
        mapping = lambda s, m: [s.scan_id, s.requested_at_utc, s.platform, s.status, s.source,
                                 m.observation_count if m else None, m.scan_duration_ms if m else None,
                                 m.normalize_duration_ms if m else None,
                                 m.persistence_duration_ms if m else None,
                                 m.analysis_duration_ms if m else None,
                                 m.end_to_end_ms if m else None,
                                 m.process_cpu_delta_ms if m else None,
                                 m.memory_rss_bytes if m else None,
                                 m.eligible_count if m else None]
    elif request.source == 'NETWORKS':
        stmt = select(WifiObservationRow).where(*_bound(WifiObservationRow.captured_at_utc, request.date_from, request.date_to))
        stmt = stmt.order_by(WifiObservationRow.captured_at_utc.desc(), WifiObservationRow.observation_id.desc())
        headers = ['observation_id', 'scan_id', 'captured_at_utc', 'platform', 'ssid', 'bssid',
                   'rssi_dbm', 'channel', 'frequency_mhz', 'security_protocol', 'is_cached']
        mapping = lambda o: [o.observation_id, o.scan_id, o.captured_at_utc, o.platform,
                              mask_ssid(o.ssid) if request.mask_identifiers else o.ssid,
                                 mask_bssid(o.bssid) if request.mask_identifiers else o.bssid,
                              o.signal_dbm, o.channel, o.frequency_mhz, o.security_protocol, o.is_cached]
    else:
        stmt = select(AnalysisResultRow, WifiObservationRow).join(
            WifiObservationRow, AnalysisResultRow.observation_id == WifiObservationRow.observation_id)
        stmt = stmt.where(*_bound(AnalysisResultRow.analyzed_at_utc, request.date_from, request.date_to))
        if request.status:
            stmt = stmt.where(AnalysisResultRow.status == request.status)
        stmt = stmt.order_by(AnalysisResultRow.analyzed_at_utc.desc(), AnalysisResultRow.analysis_id.desc())
        headers = ['analysis_id', 'time_utc', 'status', 'eligibility', 'ssid', 'bssid',
                   'score', 'threshold', 'model_version', 'model_sha256', 'reference_id',
                   'evidence_codes', 'processing_ms']
        mapping = lambda a, o: [a.analysis_id, a.analyzed_at_utc, a.status, a.eligibility,
                                 mask_ssid(o.ssid) if request.mask_identifiers else o.ssid,
                                 mask_bssid(o.bssid) if request.mask_identifiers else o.bssid,
                                 a.anomaly_score, a.threshold, a.model_version, a.artifact_sha256,
                                 a.reference_id, ';'.join(a.evidence_codes), a.processing_ms]
    total = db.scalar(select(func.count()).select_from(stmt.order_by(None).subquery())) or 0
    if total > limit:
        raise HTTPException(413, f'REPORT_ROW_LIMIT_EXCEEDED: {limit} (apply date/status filters)')
    records = db.execute(stmt).all()
    return headers, [mapping(*row) for row in records], total


def _manifest_rows(inference: InferenceEngine):
    release = inference.loader.loaded
    if release is None or not inference.state().available:
        raise HTTPException(409, 'SCIENTIFIC_RELEASE_NOT_AVAILABLE')
    man = release.manifest
    rows = [
        ['model_id', man.model_id], ['model_version', man.model_version],
        ['algorithm', man.algorithm], ['feature_schema_version', man.feature_schema_version],
        ['model_sha256', man.model_sha256], ['scaler_sha256', man.scaler_sha256],
        ['split_plan_sha256', man.split_plan_sha256],
        ['dataset_manifest_ids', ';'.join(man.dataset_manifest_ids)],
        ['model_threshold', man.threshold], ['model_manifest_sha256', release.manifest_sha256],
        ['test_results', 'NAO INCLUIDOS: o registro de liberacao do modelo nao comprova avaliacao de ataques reais'],
    ]
    return ['campo', 'valor'], rows, len(rows)


def _csv_bytes(headers: list[str], records: list[list], metadata: list[list[str]]) -> bytes:
    output = io.StringIO(newline='')
    writer = csv.writer(output, lineterminator='\r\n')
    writer.writerows([[safe_csv(field) for field in pair] for pair in metadata])
    writer.writerow([])
    writer.writerow([safe_csv(value) for value in headers])
    writer.writerows([[safe_csv(value) for value in row] for row in records])
    return output.getvalue().encode('utf-8-sig')


def _pdf_bytes(headers: list[str], records: list[list], metadata: list[list[str]]) -> bytes:
    from reportlab.lib import colors
    from reportlab.lib.pagesizes import A4, landscape
    from reportlab.lib.styles import getSampleStyleSheet
    from reportlab.platypus import Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle

    output = io.BytesIO()
    pagesize = landscape(A4)
    doc = SimpleDocTemplate(output, pagesize=pagesize, leftMargin=28, rightMargin=28, topMargin=32, bottomMargin=32)
    styles = getSampleStyleSheet()
    content = [Paragraph('Evil Twin Detector | Relatorio local', styles['Heading2'])]
    for label, value in metadata:
        content.append(Paragraph(f'<b>{escape(label)}</b>: {escape(str(value))}', styles['Normal']))
    content.append(Spacer(1, 12))
    max_display_columns = min(len(headers), 7)
    # Wide sources keep complete fields in CSV; PDF shows a readable subset, explicitly reported.
    if len(headers) > max_display_columns:
        content.append(Paragraph('Tabela PDF resumida: CSV contem todas as colunas.', styles['Italic']))
    table_rows = []
    def cell(v):
        sanitized = ('' if v is None else str(v)).encode('latin-1', 'replace').decode('latin-1')
        return Paragraph(escape(sanitized[:80]), styles['Normal'])
    table_rows.append([cell(h) for h in headers[:max_display_columns]])
    for row in records:
        table_rows.append([cell(value) for value in row[:max_display_columns]])
    widths = [(pagesize[0] - 56) / max_display_columns] * max_display_columns
    table = Table(table_rows, colWidths=widths, repeatRows=1, hAlign='LEFT')
    table.setStyle(TableStyle([
        ('GRID', (0, 0), (-1, -1), .25, colors.grey),
        ('BACKGROUND', (0, 0), (-1, 0), colors.lightgrey),
        ('VALIGN', (0, 0), (-1, -1), 'TOP'),
        ('LEFTPADDING', (0, 0), (-1, -1), 5),
        ('RIGHTPADDING', (0, 0), (-1, -1), 5),
        ('BOTTOMPADDING', (0, 0), (-1, -1), 5),
    ]))
    content.append(table)
    doc.build(content)
    return output.getvalue()


def build_reports_router(get_session) -> APIRouter:
    router = APIRouter(prefix='/api/v1/reports', tags=['reports'])

    @router.post('/export', response_model=ReportPayload)
    def export_report(body: ReportQuery, request: Request, db: Session = Depends(get_session)):
        if body.source == 'SCIENTIFIC':
            # Use actual verified pinned release from the running local service.
            headers, records, total = _manifest_rows(request.app.state.inference)
        else:
            headers, records, total = _source_rows(db, body, MAX_PDF_ROWS if body.format == 'PDF' else MAX_CSV_ROWS)
        now = datetime.now(timezone.utc)
        models = sorted({str(r[8]) for r in records if r[8] is not None}) if body.source == 'ANALYSES' else []
        references = sorted({str(r[10]) for r in records if r[10] is not None}) if body.source == 'ANALYSES' else []
        release = request.app.state.inference.loader.loaded
        verified_dataset_ids = (release.manifest.dataset_manifest_ids
            if release is not None and request.app.state.inference.state().available
               and (body.source == 'SCIENTIFIC' or release.manifest.model_version in models) else [])
        if body.source == 'SCIENTIFIC' and release is not None:
            models = [release.manifest.model_version]
        metadata = [
            ['generated_at_utc', now.isoformat()], ['source', body.source], ['total_records', str(total)],
            ['date_from_utc', str(body.date_from or 'ALL')], ['date_to_utc', str(body.date_to or 'ALL')],
            ['status_filter', body.status or 'ALL'], ['ssid_bssid_masking', str(body.mask_identifiers)],
            ['model_versions_in_selection', '; '.join(models) if models else 'NAO INFORMADO'],
            ['reference_ids_in_selection', '; '.join(references) if references else 'NAO INFORMADO'],
            ['dataset_manifest_ids_verified_for_active_model', '; '.join(verified_dataset_ids) if verified_dataset_ids else 'NAO INFORMADO'],
            ['limitation', 'Uma anomalia nao confirma ataque Evil Twin.'],
            ['limitation', 'Sem rotulos reais independentes nao se afirma recall, precisao, F1 ou AUC de ataques.'],
            ['limitation', 'Tempos de inferencia e tempos de varredura nao sao equivalentes.'],
        ]
        payload = _csv_bytes(headers, records, metadata) if body.format == 'CSV' else _pdf_bytes(headers, records, metadata)
        return ReportPayload(source=body.source, format=body.format, generated_at_utc=now,
                             total_records=total, sha256=hashlib.sha256(payload).hexdigest(),
                             content_type='text/csv; charset=utf-8' if body.format == 'CSV' else 'application/pdf',
                             content_base64=base64.b64encode(payload).decode('ascii'),
                             limitations=[row[1] for row in metadata if row[0] == 'limitation'])
    return router
