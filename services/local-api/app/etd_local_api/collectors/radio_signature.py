"""Minimal, versioned advertised-radio profile; not a cryptographic identity.
No raw IE bytes, vendor payloads, SSIDs or MAC addresses are retained here.
"""
import hashlib
import json


def advertised_profile(ies: bytes, capability: int) -> dict | None:
    if not ies or len(ies)>65535:
        return None
    offset=0; rates=set(); presence=set(); rsn=None
    while offset<len(ies):
        if offset+2>len(ies): return None
        eid,length=ies[offset:offset+2]; offset+=2
        if offset+length>len(ies): return None
        body=ies[offset:offset+length]; offset+=length
        if eid in (1,50):
            if not body or (eid==1 and len(body)>8): return None
            rates.update(int(v) for v in body)
        elif eid in (45,191):
            if (eid==45 and len(body)!=26) or (eid==191 and len(body)!=12): return None
            presence.add(str(eid))
        elif eid==255 and body and body[0] in (35,108):
            presence.add('ext-'+str(body[0]))
        elif eid==48:
            if rsn is not None: return None
            rsn=body
    pmf='UNAVAILABLE'
    if rsn is not None:
        if len(rsn)<8 or rsn[:2]!=b'\x01\x00': return None
        pos=6
        for _ in range(2):
            if pos+2>len(rsn): return None
            count=int.from_bytes(rsn[pos:pos+2],'little'); pos+=2
            if not 1<=count<=32 or pos+4*count>len(rsn): return None
            pos+=4*count
        # Optional RSN capabilities: do not infer absence if not reported.
        if len(rsn)==pos+1: return None
        if len(rsn)>=pos+2:
            cap=int.from_bytes(rsn[pos:pos+2],'little')
            mfpr=bool(cap & 0x40); mfpc=bool(cap & 0x80)
            if mfpr and not mfpc: return None
            pmf='REQUIRED' if mfpr else 'CAPABLE' if mfpc else 'NOT_CAPABLE'
    if not rates and not presence and pmf=='UNAVAILABLE': return None
    fields={'capability_mask':int(capability)&0x13,'advertised_rates':sorted(rates),'phy_ie_presence':sorted(presence)}
    # PMF is a separate evidence field, not double-counted inside the digest.
    digest=hashlib.sha256(json.dumps(fields,sort_keys=True,separators=(',',':')).encode()).hexdigest() if rates or presence else None
    return {'schema':'r13-radio-v1','digest':digest,'pmf':pmf}
