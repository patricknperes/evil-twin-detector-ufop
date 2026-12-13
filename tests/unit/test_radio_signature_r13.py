"""Artificial IE byte fixtures; parser checks, not wireless experiments."""
from etd_local_api.collectors.radio_signature import advertised_profile

def ie(n,data):return bytes((n,len(data)))+data

def rsn(cap):
    return ie(48,b'\x01\x00\x00\x0f\xac\x04\x01\x00\x00\x0f\xac\x04\x01\x00\x00\x0f\xac\x02'+cap)

def test_normalization_order_and_ignored_dynamic_elements():
    a=advertised_profile(ie(1,b'\x82\x84')+ie(3,b'\x06')+rsn(b'\x80\x00'),0x11)
    b=advertised_profile(rsn(b'\x80\x00')+ie(3,b'\x0b')+ie(1,b'\x84\x82')+ie(221,b'ignored'),0x11)
    assert a==b and a['pmf']=='CAPABLE'
    assert advertised_profile(ie(1,b'\x82')+rsn(b'\xc0\x00'),0x11)['pmf']=='REQUIRED'
    assert advertised_profile(ie(1,b'\x82')+rsn(b'\x00\x00'),0x11)['pmf']=='NOT_CAPABLE'
    assert advertised_profile(ie(1,b'\x82')+rsn(b''),0x11)['pmf']=='UNAVAILABLE'

def test_malformed_and_duplicate_rsn():
    for invalid in (b'',b'\x01',b'\x01\x04\x82',rsn(b'\x40\x00'),rsn(b'\x80\x00')*2,ie(48,b'\x01\x00'),rsn(b'\x80')):
        assert advertised_profile(invalid,0x11) is None
