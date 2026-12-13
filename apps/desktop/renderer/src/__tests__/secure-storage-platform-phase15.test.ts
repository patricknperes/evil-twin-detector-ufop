import { describe, expect, it, vi } from 'vitest';

import {
  supportsPersistentEncryptedStorage,
} from '../../../electron/storage-capability';

describe('Electron safeStorage portability', () => {
  it.each(['win32', 'darwin'])(
    'uses asynchronous OS encryption on %s',
    async platform => {
      const legacy = vi.fn(() => {
        throw new Error('Legacy method invoked');
      });

      const linuxOnly = vi.fn(() => {
        throw new Error('Linux-only method invoked');
      });

      const asyncAvailable = vi.fn(
        async () => true,
      );

      expect(
        await supportsPersistentEncryptedStorage(platform, {
          isAsyncEncryptionAvailable: asyncAvailable,
          isEncryptionAvailable: legacy,
          getSelectedStorageBackend: linuxOnly,
        }),
      ).toBe(true);

      expect(asyncAvailable).toHaveBeenCalledOnce();
      expect(legacy).not.toHaveBeenCalled();
      expect(linuxOnly).not.toHaveBeenCalled();
    },
  );

  it('rejects unavailable encryption', async () => {
    for (const platform of ['win32', 'darwin', 'linux']) {
      expect(
        await supportsPersistentEncryptedStorage(platform, {
          isAsyncEncryptionAvailable: async () => false,
          isEncryptionAvailable: () => false,
        }),
      ).toBe(false);
    }
  });

  it('preserves approved Linux key stores', async () => {
    for (const backend of [
      'gnome_libsecret',
      'kwallet',
      'kwallet5',
      'kwallet6',
    ]) {
      const asyncAvailable = vi.fn(
        async () => true,
      );

      expect(
        await supportsPersistentEncryptedStorage('linux', {
          isAsyncEncryptionAvailable: asyncAvailable,
          isEncryptionAvailable: () => true,
          getSelectedStorageBackend: () => backend,
        }),
      ).toBe(true);

      expect(asyncAvailable).not.toHaveBeenCalled();
    }
  });

  it('rejects unsafe or unknown Linux key stores', async () => {
    for (const backend of [
      'basic_text',
      'unknown',
      '',
      'unrecognized_backend',
    ]) {
      expect(
        await supportsPersistentEncryptedStorage('linux', {
          isAsyncEncryptionAvailable: async () => true,
          isEncryptionAvailable: () => true,
          getSelectedStorageBackend: () => backend,
        }),
      ).toBe(false);
    }
  });

  it('rejects Linux without backend inspection', async () => {
    expect(
      await supportsPersistentEncryptedStorage('linux', {
        isAsyncEncryptionAvailable: async () => true,
        isEncryptionAvailable: () => true,
      }),
    ).toBe(false);
  });

  it('rejects Linux without legacy capability inspection', async () => {
    expect(
      await supportsPersistentEncryptedStorage('linux', {
        isAsyncEncryptionAvailable: async () => true,
        getSelectedStorageBackend: () => 'gnome_libsecret',
      }),
    ).toBe(false);
  });

  it('rejects unsupported platforms', async () => {
    expect(
      await supportsPersistentEncryptedStorage('freebsd', {
        isAsyncEncryptionAvailable: async () => true,
      }),
    ).toBe(false);
  });

  it('fails closed when async encryption throws', async () => {
    expect(
      await supportsPersistentEncryptedStorage('win32', {
        isAsyncEncryptionAvailable: async () => {
          throw new Error('Encryption unavailable');
        },
      }),
    ).toBe(false);
  });

  it('fails closed when Linux backend inspection throws', async () => {
    expect(
      await supportsPersistentEncryptedStorage('linux', {
        isAsyncEncryptionAvailable: async () => true,
        isEncryptionAvailable: () => true,
        getSelectedStorageBackend: () => {
          throw new Error('Backend unavailable');
        },
      }),
    ).toBe(false);
  });
});