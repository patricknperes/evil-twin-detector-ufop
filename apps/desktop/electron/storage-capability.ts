/**
 * Electron secure storage capability.
 * Never persist plaintext authentication tokens.
 */
export interface EncryptionCapability {
  isAsyncEncryptionAvailable(): Promise<boolean>;
  isEncryptionAvailable?: () => boolean;
  getSelectedStorageBackend?: () => string;
}

export async function supportsPersistentEncryptedStorage(
  platform: string,
  storage: EncryptionCapability,
): Promise<boolean> {
  try {
    if (platform === 'win32' || platform === 'darwin') {
      return await storage.isAsyncEncryptionAvailable();
    }

    if (platform !== 'linux') return false;

    // Preserve the existing Linux security policy until the
    // asynchronous key providers are independently validated.
    if (typeof storage.isEncryptionAvailable !== 'function') {
      return false;
    }

    if (!storage.isEncryptionAvailable()) return false;

    if (typeof storage.getSelectedStorageBackend !== 'function') {
      return false;
    }

    const backend = storage.getSelectedStorageBackend();

    return [
      'gnome_libsecret',
      'kwallet',
      'kwallet5',
      'kwallet6',
    ].includes(backend);
  } catch {
    return false;
  }
}