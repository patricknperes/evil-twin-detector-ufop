"""R13 read-only, bounded observational context; never an attack verdict.

The operational database of the active profile is the only source. No reference,
model or scientific record is consulted here. No writes or new network activity.
"""
from __future__ import annotations

from datetime import datetime, timedelta, timezone
from statistics import median
from typing import Literal
import math
import re

from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import select, func
from sqlalchemy.orm import Session

from .models import LocalScan, WifiObservationRow

VERSION = 'R13.1'
HISTORY_SCANS = 12
HISTORY_HOURS = 24
MAX_ROWS = 512

class Correlation(BaseModel):
    model_config = ConfigDict(extra='forbid')
    version: Literal['R13.1'] = VERSION
    evaluated_at_utc: datetime
    quality: Literal['COMPARABLE', 'INSUFFICIENT'] = 'INSUFFICIENT'
    scope_complete: bool = False
    peer_bssids: int = 0
    peer_config_conflicts: int = 0
    prior_scans: int = 0
    comparable_ap_scans: int = 0
    peer_conflict_scans: int = 0
    historical_changes: list[Literal['PROTOCOL','AUTHENTICATION','CIPHER','BEACON_INTERVAL','PMF','TECHNICAL_PROFILE']] = Field(default_factory=list)
    technical_comparison: Literal['MATCH','DIFFERENT','UNAVAILABLE'] = 'UNAVAILABLE'
    pmf: Literal['REQUIRED','CAPABLE','NOT_CAPABLE','UNAVAILABLE'] = 'UNAVAILABLE'
    rssi_samples: int = 0
    rssi_median_dbm: float | None = None
    rssi_mad_db: float | None = None
    rssi_deviation_db: float | None = None
    history_hours: Literal[24] = HISTORY_HOURS
    history_limit: Literal[12] = HISTORY_SCANS


def stamp(value):
    try:
        dt = datetime.fromisoformat(value.replace('Z','+00:00')) if isinstance(value,str) else value
        return dt.astimezone(timezone.utc) if isinstance(dt,datetime) and dt.tzinfo else None
    except (TypeError, ValueError, OverflowError):
        return None


def mac(value):
    if not isinstance(value,str) or not re.fullmatch(r'(?:[0-9a-fA-F]{2}:){5}[0-9a-fA-F]{2}',value):
        return None
    value=value.lower()
    return value if value!='00:00:00:00:00:00' and not int(value[:2],16)&1 else None


def norm(value):
    return value.strip().upper() if isinstance(value,str) else ''


def config(o):
    p,a,c=map(norm,(o.security_protocol,o.authentication_type,o.cipher))
    if p in {'WPA','WPA1'}: p='WPA_LEGACY'
    if a=='NONE': a='OPEN'
    alias={'GCMP':'GCMP-128','OPEN':'NONE','WEP40':'WEP-40','WEP104':'WEP-104'}
    suites={alias.get(v.strip(),v.strip()) for v in c.split('+')}
    if p not in {'OPEN','WEP','WPA_LEGACY','WPA2','WPA3','WPA2/WPA3','OWE'} or a not in {'OPEN','PSK','SAE','802.1X','OWE'} or not suites <= {'CCMP','CCMP-256','GCMP-128','GCMP-256','TKIP','WEP','WEP-40','WEP-104','NONE'}:
        return None
    if p=='OPEN' and (a!='OPEN' or suites!={'NONE'}): return None
    if p in {'WPA2','WPA3','WPA2/WPA3','OWE'} and ('NONE' in suites or a=='OPEN'): return None
    if p=='WPA2' and a not in {'PSK','802.1X'}: return None
    if p=='WPA3' and a not in {'SAE','802.1X'}: return None
    if p=='WPA2/WPA3' and a not in {'SAE','PSK'}: return None
    if p=='OWE' and a!='OWE': return None
    return (p,a,'+'.join(sorted(suites)))


def usable(o):
    return o.is_cached is False and o.quality_flags == [] and bool(o.ssid and o.ssid.strip() and mac(o.bssid) and stamp(o.captured_at_utc))


def beacon(o):
    v=(o.raw_metadata or {}).get('beacon_interval_tu')
    return v if type(v) is int and 1<=v<=65535 else None


def technical(o):
    v=(o.raw_metadata or {}).get('r13_radio_signature')
    if not isinstance(v,dict) or v.get('schema')!='r13-radio-v1': return None, 'UNAVAILABLE'
    h=v.get('digest'); pmf=v.get('pmf')
    return (h if isinstance(h,str) and re.fullmatch('[0-9a-f]{64}',h) else None,
            pmf if pmf in ('REQUIRED','CAPABLE','NOT_CAPABLE') else 'UNAVAILABLE')


def differences(o,p):
    c1,c2=config(o),config(p)
    return [k for k,a,b in zip(('PROTOCOL','AUTHENTICATION','CIPHER'),c1,c2) if a!=b] if c1 and c2 else []


def peer_stats(o, rows):
    grouped={}
    for r in rows:
        if usable(r) and mac(r.bssid)!=mac(o.bssid): grouped.setdefault(mac(r.bssid),[]).append(r)
    # Ambiguous duplicate observations cannot count as a configuration conflict.
    return len(grouped),sum(len(group)==1 and bool(differences(o,group[0])) for group in grouped.values())


def within(o, s):
    t=stamp(o.captured_at_utc); start=stamp(s.requested_at_utc); end=stamp(s.finished_at_utc)
    return bool(t and start and end and start<=t<=end and o.platform==s.platform and o.interface_id==s.interface_id and o.scan_id==s.scan_id)


def prior_scans(db, s):
    start=stamp(s.requested_at_utc)
    if start is None: return []
    cutoff=start-timedelta(hours=HISTORY_HOURS)
    prior=db.scalars(select(LocalScan).where(LocalScan.scan_id!=s.scan_id,
        LocalScan.platform==s.platform, LocalScan.interface_id==s.interface_id,
        LocalScan.status=='COMPLETED',LocalScan.finished_at_utc.is_not(None),
        LocalScan.requested_at_utc>=cutoff.strftime('%Y-%m-%dT%H:%M:%S'),
        func.julianday(LocalScan.finished_at_utc)<func.julianday(start.isoformat()))
        .order_by(func.julianday(LocalScan.finished_at_utc).desc(),LocalScan.scan_id.desc()).limit(HISTORY_SCANS)).all()
    return [p for p in prior if stamp(p.requested_at_utc) and stamp(p.finished_at_utc) and
            cutoff<=stamp(p.requested_at_utc)<=stamp(p.finished_at_utc)<start]


def reference_persistence(db, o, reference):
    """Administrative only: same exact advertised AP, same active revision.
    An older observation must be after the approval time. No writes."""
    from evil_twin_contracts.models import WifiObservation
    from .repositories import _row_to_contract
    from .reference_comparison import compare_reference
    counts={'prior_comparable':0,'prior_divergent':0,'complete':False}
    s=db.get(LocalScan,o.scan_id)
    if not reference or not s or s.status!='COMPLETED' or not usable(o) or not within(o,s): return counts
    counts['complete']=True
    for p in prior_scans(db,s):
        rows=db.scalars(select(WifiObservationRow).where(WifiObservationRow.scan_id==p.scan_id,
            WifiObservationRow.ssid==o.ssid,func.lower(WifiObservationRow.bssid)==mac(o.bssid),
            WifiObservationRow.interface_id==s.interface_id,WifiObservationRow.platform==s.platform).limit(MAX_ROWS+1)).all()
        if len(rows)>MAX_ROWS: counts['complete']=False; continue
        exact=[r for r in rows if usable(r) and within(r,p)]
        if len(exact)!=1: continue
        status=compare_reference(_row_to_contract(WifiObservation,exact[0]),reference).status
        if status in ('MATCH','DIFFERENT'):
            counts['prior_comparable']+=1
            counts['prior_divergent']+=int(status=='DIFFERENT')
    return counts


def evaluate(db: Session, observations: list[WifiObservationRow]) -> dict[str, Correlation]:
    """Evaluate exact SSIDs across entire completed scan, not current UI page.
    History contains up to 12 prior complete scans within 24h, as of the target.
    Bounded per-scan results; oversized context fails closed, not silently partial.
    """
    now=datetime.now(timezone.utc)
    result={o.observation_id:Correlation(evaluated_at_utc=now) for o in observations}
    grouped={}
    for o in observations:
        if usable(o): grouped.setdefault((o.scan_id,o.ssid),[]).append(o)
    # Cache by scan and SSID for pages showing multiple APs of the same network.
    cache={}
    prior_cache={}
    def read(s, ssid):
        key=(s.scan_id,ssid)
        if key not in cache:
            rows=db.scalars(select(WifiObservationRow).where(WifiObservationRow.scan_id==s.scan_id,
                WifiObservationRow.ssid==ssid, WifiObservationRow.interface_id==s.interface_id,
                WifiObservationRow.platform==s.platform).limit(MAX_ROWS+1)).all()
            cache[key]=None if len(rows)>MAX_ROWS else [r for r in rows if within(r,s)]
        return cache[key]
    for (scan_id,ssid), targets in grouped.items():
        s=db.get(LocalScan,scan_id)
        if not s or s.status!='COMPLETED' or not stamp(s.finished_at_utc) or not stamp(s.requested_at_utc): continue
        current=read(s,ssid)
        if current is None: continue
        # UTC values are written by repositories as canonical UTC; verify actual
        # chronology again in Python, including distinct, strictly earlier scans.
        if scan_id not in prior_cache: prior_cache[scan_id]=prior_scans(db,s)
        prior=prior_cache[scan_id]
        history=[(p,read(p,ssid)) for p in prior]
        for o in targets:
            if not within(o,s) or sum(usable(r) and mac(r.bssid)==mac(o.bssid) for r in current)!=1: continue
            ev=result[o.observation_id]
            ev.quality='COMPARABLE'; ev.scope_complete=all(rows is not None for _,rows in history)
            ev.peer_bssids,ev.peer_config_conflicts=peer_stats(o,current)
            ev.prior_scans=len(prior)
            ev.peer_conflict_scans=int(ev.peer_config_conflicts>0)
            digest,ev.pmf=technical(o)
            earlier=[]
            for p,rows in history:
                if rows is None: continue
                exact=[r for r in rows if usable(r) and mac(r.bssid)==mac(o.bssid)]
                if len(exact)!=1: continue
                prev=exact[0]
                earlier.append(prev)
                if peer_stats(prev,rows)[1]>0: ev.peer_conflict_scans+=1
            ev.comparable_ap_scans=len(earlier)
            # Nearest prior comparable record, not a verified reference.
            previous=next((p for p in earlier if config(p) and config(o)),None)
            if previous:
                ev.historical_changes=differences(o,previous)
                b1,b2=beacon(o),beacon(previous)
                h2,p2=technical(previous)
                compared=[]
                if b1 is not None and b2 is not None:
                    compared.append(b1==b2)
                    if b1!=b2: ev.historical_changes.append('BEACON_INTERVAL')
                if ev.pmf!='UNAVAILABLE' and p2!='UNAVAILABLE' and ev.pmf!=p2: ev.historical_changes.append('PMF')
                if digest and h2 and o.frequency_mhz is not None and o.frequency_mhz==previous.frequency_mhz:
                    compared.append(digest==h2)
                    if digest!=h2: ev.historical_changes.append('TECHNICAL_PROFILE')
                if compared: ev.technical_comparison='MATCH' if all(compared) else 'DIFFERENT'
            # Signal summary is descriptive, same frequency and same AP, never a
            # standalone threat threshold. At least five prior distinct scans.
            values=[float(p.signal_dbm) for p in earlier if p.frequency_mhz==o.frequency_mhz and o.frequency_mhz is not None and p.signal_dbm is not None and math.isfinite(p.signal_dbm) and -150<=p.signal_dbm<=0]
            ev.rssi_samples=len(values)
            if len(values)>=5 and o.signal_dbm is not None and math.isfinite(o.signal_dbm) and -150<=o.signal_dbm<=0:
                mid=median(values); ev.rssi_median_dbm=mid; ev.rssi_mad_db=median(abs(v-mid) for v in values); ev.rssi_deviation_db=float(o.signal_dbm)-mid
    return result
