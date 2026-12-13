/** Validate public-only credentials without trusting decoded JWT claims for authorization. */
export function validatePublicIdentity(urlValue: string, keyValue: string) {
  const url = new URL(urlValue.trim());
  const key = keyValue.trim();
  if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash || url.pathname !== '/')
    throw Error('PUBLIC_CONFIG_INVALID');
  if (!/^sb_publishable_[A-Za-z0-9_-]{10,}$/.test(key)) {
    const parts = key.split('.');
    if (parts.length !== 3 || parts.some(p => !/^[A-Za-z0-9_-]+$/.test(p))) throw Error('PUBLIC_CONFIG_INVALID');
    let role: unknown;
    try { role = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8')).role; } catch { throw Error('PUBLIC_CONFIG_INVALID'); }
    if (role !== 'anon') throw Error('PUBLIC_CONFIG_INVALID');
  }
  return {supabaseUrl:url.origin,publishableKey:key};
}
export function validateGoogleAuthorizeUrl(raw: string, providerOrigin: string): string {
  const url = new URL(raw);
  if (url.origin !== providerOrigin || url.protocol !== 'https:' || url.username || url.password || url.hash ||
      url.pathname !== '/auth/v1/authorize' || url.searchParams.getAll('provider').length !== 1 ||
      url.searchParams.get('provider') !== 'google') throw Error('AUTH_BROWSER_UNAVAILABLE');
  return url.href;
}
/** Serializes identity operations and native callbacks in the main process. */
export class IdentityQueue {
  private tail: Promise<void> = Promise.resolve();
  run<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.tail.then(operation);
    this.tail = result.then(()=>undefined,()=>undefined);
    return result;
  }
}
