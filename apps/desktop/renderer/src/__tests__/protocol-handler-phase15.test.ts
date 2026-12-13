/** Regression: Electron's development protocol must point at compiled main.js. */
import { describe, expect, it } from 'vitest';
import { authRedirectFromArguments, developmentRendererFromCallbackLaunch, DEV_RENDERER_FLAG, protocolLaunch } from '../../../electron/protocol-handler';

describe('Phase 15 Windows native auth callback registration', () => {
  it('passes the app entry point to Electron in development', () => {
    expect(protocolLaunch('win32', false,
      'C:\\app\\electron.exe', 'C:\\project\\apps\\desktop\\dist-electron\\main.js',
    )).toEqual({
      executable: 'C:\\app\\electron.exe',
      args: ['C:\\project\\apps\\desktop\\dist-electron\\main.js'],
    });
  });
  it('registers a credential-free development renderer flag for callbacks', () => {
    expect(protocolLaunch('win32', false, 'electron.exe', 'main.js', 'http://127.0.0.1:5173/')).toEqual({
      executable: 'electron.exe', args: ['main.js', DEV_RENDERER_FLAG],
    });
    expect(protocolLaunch('win32', false, 'electron.exe', 'main.js', 'https://not-local.example/')).toEqual({
      executable: 'electron.exe', args: ['main.js'],
    });
  });
  it('restores Vite only for native callback launches, never for normal or packaged startup', () => {
    const callback='eviltd://auth/callback?code=example&nonce=example';
    expect(developmentRendererFromCallbackLaunch(['electron.exe','main.js',DEV_RENDERER_FLAG,callback], false))
      .toBe('http://127.0.0.1:5173/');
    expect(developmentRendererFromCallbackLaunch(['electron.exe','main.js',DEV_RENDERER_FLAG], false)).toBeNull();
    expect(developmentRendererFromCallbackLaunch(['electron.exe','main.js',callback], false)).toBeNull();
    expect(developmentRendererFromCallbackLaunch(['electron.exe','main.js',DEV_RENDERER_FLAG,callback], true)).toBeNull();
    expect(developmentRendererFromCallbackLaunch(['electron.exe','main.js',DEV_RENDERER_FLAG,
      'eviltd://auth/callback?'+ 'x'.repeat(8200)], false)).toBeNull();
  });
  it('leaves packaged and non-Windows handlers to their OS registration', () => {
    for (const platform of ['win32', 'linux', 'darwin']) {
      expect(protocolLaunch(platform, true, 'electron.exe', 'main.js')).toBeNull();
    }
    for (const platform of ['linux', 'darwin']) {
      expect(protocolLaunch(platform, false, 'electron.exe', 'main.js')).toBeNull();
    }
  });
  it('extracts callback from both cold-start and second-instance argv', () => {
    const callback = 'eviltd://auth/callback?code=example&nonce=example';
    expect(authRedirectFromArguments(['electron.exe', 'main.js', callback])).toBe(callback);
    expect(authRedirectFromArguments(['electron.exe', callback])).toBe(callback);
  });
  it('does not mistake unrelated URLs or ambiguous multiple redirects for callbacks', () => {
    expect(authRedirectFromArguments(['electron.exe', 'eviltd://other/callback'])).toBeNull();
    expect(authRedirectFromArguments(['electron.exe', 'https://example.com'])).toBeNull();
    expect(authRedirectFromArguments(['electron.exe',
      'eviltd://auth/callback?code=a', 'eviltd://auth/callback?code=b'])).toBeNull();
    expect(authRedirectFromArguments(['eviltd://auth/callback?' + 'x'.repeat(8200)])).toBeNull();
  });
  it('rejects incomplete handler registration', () => {
    expect(() => protocolLaunch('win32', false, 'electron.exe', '')).toThrow('AUTH_PROTOCOL_REGISTRATION_FAILED');
  });
});
