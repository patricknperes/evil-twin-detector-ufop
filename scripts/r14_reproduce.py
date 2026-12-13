#!/usr/bin/env python3
"""R14.04a: offline transfer evaluation of the unchanged R13.01 logic.
No network activity, no production DB, no training, no trusted references.
The PCAP is only read as a byte stream; only advertised metadata is used.
120 s nonoverlapping windows approximate the minimum periodic scan interval;
30 s is a prespecified sensitivity analysis, not a calibration or alternative
chosen by results. Windows are NOT native Windows scans. No ground-truth label
is used to build observations, history, configuration, or model inputs.
"""
from __future__ import annotations
import argparse, collections, datetime as dt, hashlib, json, math, pathlib
import re, shutil, struct, subprocess, sys, uuid, zipfile, zlib
from decimal import Decimal
sys.dont_write_bytecode=True
ARCHIVE_SHA='09568f63cacfbb3ae5a423fbced2e57699573cc1507c402932031ae918f6675f'
META_SHA='fb18a5ac1af36a82f4cd5fb4678a6fd117078ffe8954cb8a593fd75c54f2037c'
MODEL_SHA='01e14eeac393f0917e790fb6b8e407890caa802f2ebc58beabbed6b9da0c353e'
THRESHOLD=3.4316514739359705
ROOT='WPA3 Attacks Dataset/Rogue infrastructure attacks/'
CAPTURES={'EvilTwin':ROOT+'EvilTwin attack/evilTwin.pcap','RogueAP':ROOT+'RogueAP attack/RogueAP.pcap'}
COUNTS={'EvilTwin':{'Normal':6110,'EvilTwin':2133},'RogueAP':{'Normal':2875,'RogueAP':3153}}
PINS={
'services/local-api/app/etd_local_api/correlation.py':'2949c4a6706db921b564461fa07bc81a6989644e2707d36da405b7687b466fa7',
'services/local-api/app/etd_local_api/models.py':'93bf6d821daae107fc9ab14855d780e01a270d538d5852965174ee63e4e31fb0',
# R11 consolidated academic loader retained in R13.01.
'services/local-api/app/etd_local_api/experimental_candidate.py':'4dac93775a74d38bde5906b8e8d9189fffb5ba06666a71ecf5d3990f2e14ed9d',
'services/local-api/app/etd_local_api/academic_runtime.py':'955a4c3c15d009cdcf739dfccd14085284ec55d2275e20d91da8637645f61761',
'services/local-api/app/etd_local_api/experimental_inference.py':'e8f8d59c5da8e5fd10eee798a4b6ad9cdf9dec9e56947894c5dd89fe4ad883f5',
'services/local-api/app/etd_local_api/collectors/windows.py':'2f6c64df75c52cdf6a3405a867e8463af8700943f38331ef48a58be89a1a207f',
'services/local-api/app/etd_local_api/collectors/radio_signature.py':'abd8b30911caa7c96c6339230a1062494f95f52cd4b3427d3cc55c3b633e2037',
'research/features/scoring.py':'314469928ccb6e563b509ef500125679910699a7b70db7ceb998a21706ddfc16',
'research/features/extraction.py':'7cc371c3d320fde1d631e1b3aee79777600f6959dc9d1bf89709df6b2fb6adaf',
'research/features/feature_schema.json':'08df9e699efe1d2412ef175bca728bb3069c4c59a368124ab9d01f47c7857a09',
'apps/desktop/renderer/src/shared/utils/r13Decision.ts':'3e9cbbea61fff39c0b4562de4b7a4fa8d04158df66b6aad035487b68624494b2',
'apps/desktop/renderer/src/shared/utils/wifiProtection.ts':'8bde98366b281c941d9ff8073d8d1b3fe2ec1b27f212e9f6c3fe986cd0b7b48a'}
JS=r'''
const fs=require('node:fs'),ts=require('typescript'),path=require('node:path');
function load(name){const p=path.join(process.cwd(),'apps/desktop/renderer/src/shared/utils',name+'.ts');
 const source=fs.readFileSync(p,'utf8'); const result=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 const m={exports:{}};new Function('module','exports',result.outputText)(m,m.exports);return m.exports;}
const {r13Decision}=load('r13Decision'),{assessWifiProtection}=load('wifiProtection');
const rows=JSON.parse(fs.readFileSync(0,'utf8'));
const none=assessWifiProtection({security_protocol:null,authentication_type:null,cipher:null,is_cached:false});
const result=rows.map(r=>{const c=r.context,p=assessWifiProtection(r.protection),a={candidate:{analysis:r.analysis}};
 const neutral={...c,peer_bssids:0,peer_config_conflicts:0,peer_conflict_scans:0,historical_changes:[],technical_comparison:'UNAVAILABLE'};
 const withoutFingerprint={...c,historical_changes:c.historical_changes.filter(x=>!['PMF','TECHNICAL_PROFILE'].includes(x)),technical_comparison:(c.historical_changes.includes('BEACON_INTERVAL')?'DIFFERENT':'UNAVAILABLE')};
 return {id:r.id,protection:p.state,svm_decision:r13Decision(neutral,none,a).state,
 protection_only:r13Decision(neutral,p).state,
 protection_context:r13Decision(withoutFingerprint,p).state,
 protection_context_fingerprint:r13Decision(c,p).state,
 full_available:r13Decision(c,p,a).state};});
process.stdout.write(JSON.stringify(result));
'''

def sha(path):
    h=hashlib.sha256()
    with path.open('rb') as f:
        for chunk in iter(lambda:f.read(1024*1024),b''):h.update(chunk)
    return h.hexdigest()

def pin_sources(root):
    # Compare all files before doing expensive archive I/O. No files are changed.
    actual={}; problems=[]
    for name,want in PINS.items():
        p=root/name
        if not p.is_file():
            problems.append({'path':name,'expected':want,'actual':'MISSING'})
            continue
        got=hashlib.sha256(p.read_bytes().replace(b'\r\n',b'\n')).hexdigest()
        actual[name]=got
        if got!=want:problems.append({'path':name,'expected':want,'actual':got})
    if problems:
        print(json.dumps({'status':'R14_04A_SOURCE_MISMATCH','differences':problems},indent=2),flush=True)
        raise ValueError('R13.01 source verification failed; do not replace any file')
    return actual

def load_metadata(path):
    if sha(path)!=META_SHA:raise ValueError('R14.03 JSONL hash mismatch; do not edit/re-export')
    records={c:{} for c in CAPTURES};labels={c:{} for c in CAPTURES}
    with path.open(encoding='utf-8') as f:
        for line in f:
            r=json.loads(line);c=r['capture'];fid=r['frame_number'];y=r.pop('label_reference')
            if c not in records or type(fid)is not int or fid<1 or fid in records[c] or y not in ('Normal',c):raise ValueError('Invalid metadata row')
            if r['alignment'] not in ('strict','rounding_candidate') or r['transmitter_matches_bssid'] is not True:raise ValueError('Invalid alignment')
            if not all(re.fullmatch(p,r[k] or '') for k,p in [('ap_id',r'AP_[0-9]+'),('ssid_id',r'SSID_[0-9]+')]):raise ValueError('Missing pseudonym')
            records[c][fid]=r;labels[c][fid]=y
    if {c:dict(collections.Counter(v.values())) for c,v in labels.items()}!=COUNTS:raise ValueError('Unexpected source label counts')
    return records,labels

def num(x):
    s=str(x).strip()
    if not s:raise ValueError('Missing numeric value')
    if s.lower().startswith('0x'):return int(s,16)
    v=Decimal(s)
    if not v.is_finite() or v!=v.to_integral_value():raise ValueError('Nonintegral radio value')
    return int(v)

def truth(x):return str(x).strip().lower() in ('1','true','yes','0x0001','0x1')

def pcap_records(stream):
    h=stream.read(24)
    if len(h)!=24:raise ValueError('Truncated PCAP header')
    fmt={b'\xd4\xc3\xb2\xa1':('<',1000),b'\xa1\xb2\xc3\xd4':('>',1000),b'\x4d\x3c\xb2\xa1':('<',1),b'\xa1\xb2\x3c\x4d':('>',1)}.get(h[:4])
    if fmt is None:raise ValueError('Unsupported PCAP magic')
    e,scale=fmt;major,minor,_,_,snap,link=struct.unpack(e+'HHIIII',h[4:])
    if (major,minor)!=(2,4) or link!=127 or not 0<snap<=16*1024*1024:raise ValueError('Expected audited radiotap PCAP')
    i=0
    while True:
        h=stream.read(16)
        if not h:break
        if len(h)!=16:raise ValueError('Truncated packet header')
        sec,frac,cap,orig=struct.unpack(e+'IIII',h);i+=1
        if cap>snap or cap>orig or frac*scale>=1_000_000_000:raise ValueError('Invalid packet header')
        payload=stream.read(cap)
        if len(payload)!=cap:raise ValueError('Truncated packet')
        yield i,sec*1_000_000_000+frac*scale,orig,payload

def decode_ad(payload,features):
    """Extract only management-frame metadata, with Radiotap FCS boundaries."""
    if len(payload)<8 or payload[0]!=0:raise ValueError('RADIOTAP_HEADER_UNAVAILABLE')
    rt=int.from_bytes(payload[2:4],'little');present=int.from_bytes(payload[4:8],'little')
    off=8;last=present
    while last&(1<<31):
        if off+4>rt or off>256:raise ValueError('RADIOTAP_BITMAP_INVALID')
        last=int.from_bytes(payload[off:off+4],'little');off+=4
    if rt>len(payload) or rt<off:raise ValueError('RADIOTAP_LENGTH_INVALID')
    if present&1:off=(off+7)//8*8+8 # first field: aligned TSFT
    if not present&2 or off>=rt:raise ValueError('RADIOTAP_FLAGS_UNAVAILABLE')
    flags=payload[off];frame=payload[rt:]
    if flags&0x40 or truth(features.get('wlan.fcs.bad_checksum','')):raise ValueError('BAD_FCS')
    if flags&0x10:
        if len(frame)<4 or zlib.crc32(frame[:-4])!=int.from_bytes(frame[-4:],'little'):raise ValueError('BAD_OR_UNVERIFIED_FCS')
        frame=frame[:-4]
    if len(frame)<36:raise ValueError('TRUNCATED_ADVERTISEMENT')
    fc=int.from_bytes(frame[:2],'little');subtype=(fc>>4)&15
    if fc&0x000f or subtype not in (5,8) or fc&0xc700:raise ValueError('UNSUPPORTED_ADVERTISEMENT_HEADER')
    if subtype!=num(features['wlan.fc.type_subtype']) or int.from_bytes(frame[22:24],'little')>>4!=num(features['wlan.seq']):raise RuntimeError('PCAP metadata mismatch (subtype/sequence)')
    if int.from_bytes(frame[22:24],'little')&15:raise ValueError('FRAGMENTED_ADVERTISEMENT')
    bssid=frame[16:22];ta=frame[10:16]
    if bssid!=ta or bssid==b'\0'*6 or bssid[0]&1:raise RuntimeError('PCAP identity mismatch')
    beacon,capability=struct.unpack('<HH',frame[32:36]);ies=frame[36:]
    ssids=[];pos=0
    while pos<len(ies):
        if pos+2>len(ies):raise ValueError('TRUNCATED_IE')
        eid,size=ies[pos:pos+2];pos+=2
        if pos+size>len(ies):raise ValueError('TRUNCATED_IE')
        if eid==0:ssids.append(ies[pos:pos+size])
        pos+=size
    if len(ssids)!=1 or not ssids[0] or len(ssids[0])>32 or not any(ssids[0]):raise ValueError('SSID_IE_UNAVAILABLE')
    from etd_local_api.collectors.windows import parse_information_elements
    from etd_local_api.collectors.radio_signature import advertised_profile
    p,a,c,q=parse_information_elements(ies,bool(capability&0x10))
    signature=advertised_profile(ies,capability) if not q else None
    return bssid,ssids[0],p,a,c,list(q),beacon,signature

def bind_identity(mapping,reverse,pseudonym,raw):
    if mapping.get(pseudonym,raw)!=raw or reverse.get(raw,pseudonym)!=pseudonym:raise RuntimeError('Pseudonym mapping is not bijective')
    mapping[pseudonym]=raw;reverse[raw]=pseudonym

def enrich(stream,records):
    apmap={};aprev={};ssmap={};ssrev={};first=None;seen=set();stats=collections.Counter(); last=None
    for fid,t,orig,packet in pcap_records(stream):
        if first is None:first=t
        if fid not in records:continue
        r=records[fid];f=r['features'];seen.add(fid)
        if orig!=num(f['frame.len']) or abs(Decimal(t-first)/Decimal(10**9)-Decimal(r['relative_time_seconds']))>Decimal('.001'):
            raise ValueError('PCAP frame length or relative time no longer matches R14.03')
        if last is not None and t<last:raise ValueError('Selected PCAP timestamps out of order')
        last=t
        r['epoch_ns']=t;r['relative_ns']=t-first;r['quality_flags']=[];r['raw_metadata']={}
        r['security_protocol']=r['authentication_type']=r['cipher']=None
        r['radio']={'rssi_dbm':num(f['radiotap.dbm_antsignal']),'channel':num(f['wlan_radio.channel']),'frequency_mhz':num(f['radiotap.channel.freq'])}
        if r['radio']['frequency_mhz']!=num(f['wlan_radio.frequency']):r['quality_flags'].append('FREQUENCY_DISAGREEMENT')
        if len(packet)!=orig:r['quality_flags'].append('TRUNCATED_PACKET');stats['TRUNCATED_PACKET']+=1;continue
        try:bssid,ssid,p,a,c,q,beacon,signature=decode_ad(packet,f)
        except ValueError as exc:
            code=str(exc);r['quality_flags'].append(code);stats[code]+=1;continue
        bind_identity(apmap,aprev,r['ap_id'],bssid);bind_identity(ssmap,ssrev,r['ssid_id'],ssid)
        r.update(security_protocol=p,authentication_type=a,cipher=c)
        r['quality_flags'].extend(q);r['raw_metadata']['beacon_interval_tu']=beacon
        if signature:r['raw_metadata']['r13_radio_signature']=signature
        stats['decoded_ie']+=1;stats['signature_available']+=int(signature is not None and signature.get('digest') is not None)
        stats['pmf_available']+=int(signature is not None and signature.get('pmf')!='UNAVAILABLE')
        for flag in q:stats[flag]+=1
    if seen!=set(records):raise ValueError('Missing audited advertisement in PCAP')
    return dict(stats)

def iso(t):return dt.datetime.fromtimestamp(t//10**9,dt.timezone.utc).replace(microsecond=(t%10**9)//1000).isoformat()

def synthetic_mac(ap):
    # In-memory surrogate preserves equality only; never represents a real MAC.
    n=int(ap.split('_')[1]);return '02:00:'+':'.join(f'{x:02x}' for x in n.to_bytes(4,'big'))

def score(r,model):
    # This is offline replay, not a native scan authorization/freshness check.
    f=r['radio']; flags=list(r['quality_flags'])
    from research.features.extraction import channel_from_frequency
    if f['channel']!=channel_from_frequency(f['frequency_mhz']):flags.append('RADIO_CHANNEL_MISMATCH')
    if flags:return {'eligibility':'INSUFFICIENT_CONTEXT','results':{},'missing_reasons':{'offline_quality':','.join(flags)}}
    return model.analyze({**f,'record_digest':str(r['frame_number']),'environment_digest':r['capture'],'session_digest':r['capture'], 'dataset_id':'R14_OFFLINE_REPLAY','is_cached':False,'quality_flags':[],'availability_flags':{}})

def node_decisions(root,inputs):
    node=shutil.which('node')
    if not node:raise RuntimeError('Node.js unavailable in current shell')
    p=subprocess.run([node,'-e',JS],cwd=root,input=json.dumps(inputs,allow_nan=False),text=True,encoding='utf-8',capture_output=True,check=False)
    if p.returncode:raise RuntimeError('Renderer decision failed: '+p.stderr[-1800:])
    out=json.loads(p.stdout)
    if [x['id'] for x in out]!=[x['id'] for x in inputs]:raise ValueError('Renderer output mismatch')
    return out

def reconstruct(root,capture,rows,width,analyses):
    from sqlalchemy import create_engine
    from sqlalchemy.orm import Session
    from etd_local_api.models import Base,LocalScan,WifiObservationRow
    from etd_local_api.correlation import evaluate
    # Only capture data, no application DB and no independently approved reference.
    # One most recent observed advertisement per BSSID per fixed window. No label
    # information is read during representative selection or decision execution.
    buckets=collections.defaultdict(list)
    for r in rows.values():buckets[r['relative_ns']//(width*10**9)].append(r)
    engine=create_engine('sqlite:///:memory:');Base.metadata.create_all(engine)
    items=[];inputs=[]
    try:
        with Session(engine) as db:
            for w,frames in sorted(buckets.items()):
                scan=str(uuid.uuid4());start=min(r['epoch_ns'] for r in frames);end=max(r['epoch_ns'] for r in frames)
                db.add(LocalScan(scan_id=scan,platform='WINDOWS',interface_id='OFFLINE_R14_'+capture,requested_at_utc=iso(start),finished_at_utc=iso(end),status='COMPLETED',source='MANUAL',duration_ms=(end-start)/1e6,error_code=None));db.flush()
                groups=collections.defaultdict(list)
                for r in frames:groups[r['ap_id']].append(r)
                for ap,group in sorted(groups.items()):
                    r=max(group,key=lambda x:(x['epoch_ns'],x['frame_number']));obsid=str(uuid.uuid4());f=r['radio']
                    q=list(r['quality_flags']);
                    if len({x['ssid_id'] for x in group})!=1:q.append('SSID_CHANGED_WITHIN_WINDOW')
                    obs=WifiObservationRow(observation_id=obsid,scan_id=scan,captured_at_utc=iso(r['epoch_ns']),platform='WINDOWS',collector_version='OFFLINE_R14_NOT_NATIVE_SCAN',interface_id='OFFLINE_R14_'+capture,ssid=r['ssid_id'],bssid=synthetic_mac(ap),signal_dbm=float(f['rssi_dbm']),channel=f['channel'],frequency_mhz=f['frequency_mhz'],security_protocol=r['security_protocol'],authentication_type=r['authentication_type'],cipher=r['cipher'],is_connected=None,raw_metadata=r['raw_metadata'],availability_flags={'is_connected':'OFFLINE_REPLAY'},quality_flags=q,is_cached=False)
                    db.add(obs);items.append((w,ap,r,group,obs))
            db.flush()
            contexts=evaluate(db,[x[-1] for x in items])
            for w,ap,r,group,o in items:
                ctx=contexts[o.observation_id].model_dump(mode='json');ctx.pop('evaluated_at_utc',None)
                inputs.append({'id':f'{capture}:{width}:{w}:{ap}','context':ctx,'analysis':analyses[r['frame_number']],'protection':{k:getattr(o,k) for k in ('security_protocol','authentication_type','cipher','is_cached')}})
        decisions=node_decisions(root,inputs)
        return [{'window':w,'ap_id':ap,'ssid_id':r['ssid_id'],'selected_frame':r['frame_number'],'source_frames':[x['frame_number'] for x in group], 'radio':r['radio'],'analysis':i['analysis'],'context':i['context'],'advertised_configuration':i['protection'],'decisions':d} for (w,ap,r,group,_),i,d in zip(items,inputs,decisions)]
    finally:engine.dispose()

def ratio(a,b):return a/b if b else None

def metrics(items):
    # This is a warning-indication endpoint, not a safe/unsafe classifier.
    tp=tn=fp=fn=0
    for y,warning in items:
        tp+=int(y and warning);tn+=int(not y and not warning);fp+=int(not y and warning);fn+=int(y and not warning)
    r=ratio(tp,tp+fn);s=ratio(tn,tn+fp)
    return {'n':len(items),'tp':tp,'tn':tn,'fp':fp,'fn':fn,'recall':r,'specificity':s,'false_positive_rate':ratio(fp,fp+tn),'precision':ratio(tp,tp+fp),'accuracy':ratio(tp+tn,len(items)),'f1':ratio(2*tp,2*tp+fp+fn),'balanced_accuracy':(r+s)/2 if r is not None and s is not None else None}

def svm_warning(a):return a['results'].get('one_class_svm',{}).get('state')=='ANOMALY_INDICATION'

def summarize(items,labels):
    for r in items:
        counts=collections.Counter(labels[f] for f in r['source_frames']);r['labels']=dict(counts)
        r['window_label']=next(iter(counts)) if len(counts)==1 else 'MIXED'
        r['representative_frame_label']=labels[r['selected_frame']]
        del r['source_frames']
    common=[r for r in items if r['window_label']!='MIXED' and r['analysis']['eligibility']=='ELIGIBLE' and r['context']['quality']=='COMPARABLE']
    secondary=[r for r in items if r['analysis']['eligibility']=='ELIGIBLE' and r['context']['quality']=='COMPARABLE']
    variants=['svm_decision','protection_only','protection_context','protection_context_fingerprint','full_available']
    warning_states={'ATTENTION','INVESTIGATE'}
    return {'window_ap_observations':len(items),'homogeneous':sum(r['window_label']!='MIXED' for r in items),'mixed_excluded_from_primary':sum(r['window_label']=='MIXED' for r in items),'svm_eligible':sum(r['analysis']['eligibility']=='ELIGIBLE' for r in items),'context_comparable':sum(r['context']['quality']=='COMPARABLE' for r in items),'paired_primary_n':len(common),'paired_primary_coverage':ratio(len(common),len(items)),
      'paired_primary_labels':dict(collections.Counter(r['window_label'] for r in common)),
      'svm_only_numeric':metrics([(r['window_label']!='Normal',svm_warning(r['analysis'])) for r in common]),
      'variants_warning_metrics_same_cohort':{v:metrics([(r['window_label']!='Normal',r['decisions'][v] in warning_states) for r in common]) for v in variants},
      'investigate_only_primary':metrics([(r['window_label']!='Normal',r['decisions']['full_available']=='INVESTIGATE') for r in common]),
      'representative_frame_label_secondary_not_window_ground_truth':{'n':len(secondary),'svm':metrics([(r['representative_frame_label']!='Normal',svm_warning(r['analysis'])) for r in secondary]),'hybrid':metrics([(r['representative_frame_label']!='Normal',r['decisions']['full_available'] in warning_states) for r in secondary])},
      'states_all_observations':{v:dict(collections.Counter(r['decisions'][v] for r in items)) for v in variants},
      'protection_states_all':dict(collections.Counter(r['decisions']['protection'] for r in items)),
      'context_coverage':{'same_ssid_peers':sum(r['context']['peer_bssids']>0 for r in items),'peer_conflicts':sum(r['context']['peer_config_conflicts']>0 for r in items),'history_comparable':sum(r['context']['comparable_ap_scans']>0 for r in items),'technical_comparable':sum(r['context']['technical_comparison']!='UNAVAILABLE' for r in items),'rssi_history_available':sum(r['context']['rssi_samples']>=5 for r in items)},
      'details':items}

def main():
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--zip',required=True,type=pathlib.Path);p.add_argument('--model',required=True,type=pathlib.Path);p.add_argument('--project',default=pathlib.Path.cwd(),type=pathlib.Path);p.add_argument('--metadata',type=pathlib.Path);a=p.parse_args()
    archive=a.zip.resolve();root=a.project.resolve();modelpath=a.model.resolve();meta=(a.metadata or archive.parent/'ETD_R14_03_Quadros_Privados.jsonl').resolve()
    verified_pins=pin_sources(root);print('R14_04A_R13_SOURCES_OK',flush=True)
    if sha(archive)!=ARCHIVE_SHA:raise ValueError('Audited ZIP SHA256 mismatch')
    sys.path[:0]=[str(root/'services/local-api/app'),str(root/'packages/contracts/python'),str(root)]
    from etd_local_api.experimental_candidate import load_candidate,INVENTORY_HASH
    if INVENTORY_HASH!=MODEL_SHA or sha(modelpath/'inventory.json')!=MODEL_SHA:raise ValueError('R10 model pin mismatch')
    model=load_candidate(modelpath)
    if model.thresholds!={'one_class_svm':THRESHOLD} or model.version!='0.2.0-candidate':raise ValueError('R10 threshold mismatch')
    print('R14_04_FROZEN_MODEL_OK',flush=True)
    records,labels=load_metadata(meta);print('R14_04_METADATA_OK',flush=True)
    report={'status':'R14_04_OFFLINE_EVALUATION_COMPLETED_NOT_APPROVED','scope':'CAPTURE_TRANSFER_NO_INDEPENDENT_AP_GROUND_TRUTH','archive_sha256':ARCHIVE_SHA,'metadata_sha256':META_SHA,'model_inventory_sha256':MODEL_SHA,'threshold':THRESHOLD,'script_revision':'R14.04a','source_pins_lf_normalized':verified_pins,'scientific_approved':False,'production_approved':False,'training_changed':False,'sealed_test_scored':False,'native_scan_verified':False,'trusted_reference_available':False,'primary_window_seconds':120,'sensitivity_window_seconds':30,'warning_endpoint':'ATTENTION or INVESTIGATE; INCONCLUSIVE and UNVERIFIED are not assurances of safety','primary_label_rule':'Homogeneous original labels within an AP/window; mixed windows excluded only from paired primary metrics, retained in state counts. No ground truth for whole AP.','limitations':['Two correlated captures, not independent attack trials.','Reconstructed scans use last observed advertisement per BSSID in each fixed window; not atomic Native Wi-Fi observations.','Pseudonymous identities preserve equality within each capture; capture histories kept separate. No verified reference or authorization.','Offline is_cached=false models direct packet capture only, not a Windows freshness check.','Protection warnings can reflect insecure legitimate configurations, not attack detection.','Raw IE parser and signature are unchanged R13.01; malformed or unavailable fields are not imputed.','Model scores use same candidate loader, feature extraction and scorer; no training or threshold adjustment.','Metrics conditional on comparable, homogeneous observations; coverage and all verdicts reported. No release or statistical independence claim.'],'datasets':{}}
    with zipfile.ZipFile(archive) as z:
        for capture,member in CAPTURES.items():
            print('Reading '+capture+' PCAP advertisements...',flush=True)
            if z.namelist().count(member)!=1:raise ValueError('Ambiguous PCAP path')
            with z.open(member) as stream:quality=enrich(stream,records[capture])
            print('Scoring '+capture+' original model...',flush=True)
            analyses={fid:score(r,model) for fid,r in records[capture].items()}
            elig=[fid for fid,v in analyses.items() if v['eligibility']=='ELIGIBLE']
            result={'advertisements':len(analyses),'raw_decode_quality':quality,'frame_svm_eligible':len(elig),'frame_svm_excluded':len(analyses)-len(elig),'frame_svm_coverage_by_label':dict(collections.Counter(labels[capture][fid] for fid in elig)), 'frame_svm_descriptive':metrics([(labels[capture][fid]!='Normal',svm_warning(analyses[fid])) for fid in elig]),'windows':{}}
            for width in (120,30):
                items=reconstruct(root,capture,records[capture],width,analyses);result['windows'][str(width)]=summarize(items,labels[capture]);print(f'{capture}: {width}s windows, {len(items)} AP observations',flush=True)
            report['datasets'][capture]=result
    out=archive.parent/('ETD_R14_04_Resultado_'+dt.datetime.now().strftime('%Y%m%d_%H%M%S')+'.json')
    with out.open('x',encoding='utf-8') as f:json.dump(report,f,indent=2,allow_nan=False)
    print(json.dumps({'status':report['status'],'output':str(out),'summary':{c:{'frame_svm':v['frame_svm_descriptive'],'paired_primary_n':v['windows']['120']['paired_primary_n'],'svm':v['windows']['120']['svm_only_numeric'],'hybrid_available':v['windows']['120']['variants_warning_metrics_same_cohort']['full_available']} for c,v in report['datasets'].items()}},indent=2))
if __name__=='__main__':main()
