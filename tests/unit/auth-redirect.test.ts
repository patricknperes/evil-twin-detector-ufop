import { describe, expect, it } from 'vitest';
import { parseAuthCallback } from '../../packages/contracts/src/auth-redirect';
const now=1000000;
const flow={nonce:'nonce128',purpose:'OAUTH' as const,expires:now+360000};
describe('auth callback allowlist and anti-replay envelope',()=>{
  it('accepts only a matching short-lived code and state nonce',()=>{
    expect(parseAuthCallback('eviltd://auth/callback?code=abc123&nonce=nonce128',flow,now))
      .toEqual({code:'abc123',purpose:'OAUTH'});
  });
  for(const url of [
    'https://auth/callback?code=abc123&nonce=nonce128',
    'eviltd://other/callback?code=abc123&nonce=nonce128',
    'eviltd://auth/evil?code=abc123&nonce=nonce128',
    'eviltd://auth/callback?code=abc123&nonce=wrong',
    'eviltd://auth/callback?code=abc123&nonce=nonce128&nonce=nonce128',
    'eviltd://auth/callback?code=abc123&nonce=nonce128#access_token=secret',
    'eviltd://auth/callback?access_token=secret&nonce=nonce128',
  ]) it('rejects an unsafe redirect',()=>{expect(()=>parseAuthCallback(url,flow,now)).toThrow('AUTH_REDIRECT_INVALID');});
  it('rejects missing and expired pending flow',()=>{
    expect(()=>parseAuthCallback('eviltd://auth/callback?code=abc123&nonce=nonce128',null,now)).toThrow();
    expect(()=>parseAuthCallback('eviltd://auth/callback?code=abc123&nonce=nonce128',flow,now+360000)).toThrow();
  });
});
