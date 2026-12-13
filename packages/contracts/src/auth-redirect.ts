/** Shared callback validation. PKCE verifier remains in secure provider storage. */
export interface PendingAuthFlow {
  nonce: string;
  purpose: 'OAUTH' | 'SIGNUP' | 'RESET';
  expires: number;
}
export function parseAuthCallback(raw: string, pending: PendingAuthFlow | null, now = Date.now()): {
  code: string; purpose: PendingAuthFlow['purpose'];
} {
  let url: URL;
  try { url = new URL(raw); } catch { throw new Error('AUTH_REDIRECT_INVALID'); }
  if(url.protocol !== 'eviltd:' || url.hostname !== 'auth' || url.pathname !== '/callback' ||
     url.username || url.password || url.port || url.hash ||
     url.searchParams.has('access_token') || url.searchParams.has('refresh_token') ||
     !pending || now >= pending.expires || pending.expires-now > 3600_000 ||
     url.searchParams.getAll('nonce').length !== 1 || url.searchParams.get('nonce') !== pending.nonce ||
     url.searchParams.getAll('code').length !== 1) throw new Error('AUTH_REDIRECT_INVALID');
  const code=url.searchParams.get('code');
  if(!code || code.length>4096 || !/^[A-Za-z0-9_.~-]+$/.test(code)) throw new Error('AUTH_REDIRECT_INVALID');
  return {code,purpose:pending.purpose};
}
