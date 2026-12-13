"""Profile-local exploratory monitoring; never writes official analyses or alerts."""
from datetime import datetime, timezone
from sqlalchemy import select, func, or_, and_
from sqlalchemy.orm import Session
from .models import ExperimentalResultRow, ScientificAccessPoint, WifiObservationRow
from .repositories import ObservationRepository, ScanRepository
from .inference import _canonical_observation
from .experimental_inference import ExperimentalModelError


def authorized(db, observation, published=None):
    if not observation.ssid or not observation.bssid:
        return False
    if published is not None:
        from .experimental_publication import identity
        return identity(observation.ssid, observation.bssid) in published
    return db.scalar(select(ScientificAccessPoint.ap_id).where(
        ScientificAccessPoint.ssid == observation.ssid,
        func.lower(ScientificAccessPoint.bssid) == observation.bssid.lower(),
    ).limit(1)) is not None


def analyze_one(db, model, observation, published=None):
    if not authorized(db, observation, published):
        raise ExperimentalModelError('EXPERIMENTAL_AP_NOT_AUTHORIZED')
    result = {**model.analyze(_canonical_observation(observation)),
              'observation_id': str(observation.observation_id), 'scan_id': str(observation.scan_id)}
    db.merge(ExperimentalResultRow(observation_id=str(observation.observation_id),
        model_version=result['version'], analyzed_at_utc=datetime.now(timezone.utc).isoformat(), payload=result))
    return result


def analyze_scan(db: Session, model, scan_id, published=None):
    scan = ScanRepository(db).get(scan_id)
    if scan is None or scan.status.value != 'COMPLETED':
        raise ExperimentalModelError('SCAN_NOT_COMPLETED')
    processed = skipped = 0
    offset = 0
    while True:
        observations, total = ObservationRepository(db).page(limit=100, offset=offset, scan_id=scan_id)
        for observation in observations:
            if not authorized(db, observation, published):
                skipped += 1
                continue
            analyze_one(db, model, observation, published)
            processed += 1
        offset += len(observations)
        if offset >= total or not observations:
            break
    db.commit()
    return {'processed': processed, 'skipped_unauthorized': skipped}


def history(db, limit=100, offset=0, scan_id=None, alerts_only=False, observation_id=None, *, include_candidate=False, query=None, result=None):
    # Join to the original observation so deletion/retention also deletes history.
    stmt = select(ExperimentalResultRow, WifiObservationRow).join(WifiObservationRow,
        ExperimentalResultRow.observation_id == WifiObservationRow.observation_id)
    if not include_candidate:
        stmt = stmt.where(ExperimentalResultRow.model_version == "0.1.0")
    if scan_id:
        stmt = stmt.where(WifiObservationRow.scan_id == str(scan_id))
    if observation_id:
        stmt = stmt.where(WifiObservationRow.observation_id == str(observation_id))
    if query and query.strip():
        stmt = stmt.where(func.lower(func.coalesce(WifiObservationRow.ssid, 'Oculto')).contains(query.strip().lower(), autoescape=True))
    p = ExperimentalResultRow.payload
    svm = p['results']['one_class_svm']['state'].as_string()
    forest = p['results']['isolation_forest']['state'].as_string()
    anomaly = or_(svm == 'ANOMALY_INDICATION', forest == 'ANOMALY_INDICATION')
    if alerts_only or result == 'ANOMALY_INDICATION':
        stmt = stmt.where(anomaly)
    if result == 'NO_ALERT':
        stmt = stmt.where(and_(p['eligibility'].as_string() == 'ELIGIBLE', svm == 'NO_ALERT',
            or_(ExperimentalResultRow.model_version == '0.2.0-candidate', forest == 'NO_ALERT')))
    elif result == 'INSUFFICIENT':
        stmt = stmt.where(p['eligibility'].as_string() != 'ELIGIBLE')
    total = db.scalar(select(func.count()).select_from(stmt.subquery())) or 0
    rows = db.execute(stmt.order_by(ExperimentalResultRow.analyzed_at_utc.desc(),
        ExperimentalResultRow.observation_id, ExperimentalResultRow.model_version).limit(limit).offset(offset)).all()
    return {'total': total, 'items': [{'analysis': row.payload, 'analyzed_at_utc': row.analyzed_at_utc,
        'ssid': obs.ssid, 'rssi_dbm': obs.signal_dbm, 'channel': obs.channel} for row, obs in rows]}
