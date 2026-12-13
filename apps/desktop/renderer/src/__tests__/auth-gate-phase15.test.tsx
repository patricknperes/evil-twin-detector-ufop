/** The login/configuration screen must not invoke authenticated backend IPC. */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import type { DesktopBridge } from '../../../electron/preload';
import type { AuthStatus } from '@etd/contracts';
import { App } from '../App';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

describe('Phase 15 desktop session guard', () => {
  it.each(['CONFIGURATION_REQUIRED', 'SIGNED_OUT', 'SESSION_EXPIRED'] as const)(
    'does not call protected IPC when auth mode is %s', async mode => {
      const status: AuthStatus = {
        mode, account: null, role: 'USER', reason_code: mode === 'CONFIGURATION_REQUIRED' ? 'AUTH_NOT_CONFIGURED' : null,
        verified_at_utc: null, offline_trust_until_utc: null,
      };
      const authStatus = vi.fn().mockResolvedValue(status);
      const getPreferences = vi.fn().mockRejectedValue(new Error('AUTH_SESSION_EXPIRED'));
      const runtimeStatus = vi.fn().mockRejectedValue(new Error('AUTH_SESSION_EXPIRED'));
      Object.defineProperty(window, 'etd', {
        configurable: true,
        value: { auth: { status: authStatus }, getPreferences, runtimeStatus } as unknown as DesktopBridge,
      });
      render(<App />);
      await screen.findByRole('heading', { name: 'Acessar conta' });
      await waitFor(() => expect(authStatus).toHaveBeenCalled());
      expect(getPreferences).not.toHaveBeenCalled();
      expect(runtimeStatus).not.toHaveBeenCalled();
    },
  );
});
