// @vitest-environment node

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const mocks = vi.hoisted(() => ({
  getPath: vi.fn(),
  isAsyncEncryptionAvailable: vi.fn(),
  encryptStringAsync: vi.fn(),
  decryptStringAsync: vi.fn(),
  isEncryptionAvailable: vi.fn(),
  encryptString: vi.fn(),
  decryptString: vi.fn(),
}));

vi.mock('electron', () => ({
  app: {
    getPath: mocks.getPath,
  },
  shell: {},
  safeStorage: {
    isAsyncEncryptionAvailable:
      mocks.isAsyncEncryptionAvailable,
    encryptStringAsync:
      mocks.encryptStringAsync,
    decryptStringAsync:
      mocks.decryptStringAsync,
    isEncryptionAvailable:
      mocks.isEncryptionAvailable,
    encryptString:
      mocks.encryptString,
    decryptString:
      mocks.decryptString,
  },
}));

import {
  MainSecureStorage,
} from '../../../electron/auth';

// Synthetic data encoding for tests only.
// This is not real cryptography.
function encode(
  value: string,
  prefix = 'mock:',
): Buffer {
  return Buffer.from(
    prefix + Buffer.from(value).toString('base64'),
  );
}

describe.runIf(
  process.platform === 'win32' ||
  process.platform === 'darwin',
)('F07 asynchronous secure storage', () => {
  let directory: string;
  let filename: string;

  async function createFixture(
    values: Record<string, unknown>,
    prefix = 'mock:',
  ): Promise<Buffer> {
    const encrypted = encode(
      JSON.stringify(values),
      prefix,
    );

    await fs.mkdir(path.dirname(filename), {
      recursive: true,
    });

    await fs.writeFile(filename, encrypted);

    return encrypted;
  }

  beforeEach(async () => {
    vi.resetAllMocks();

    directory = await fs.mkdtemp(
      path.join(os.tmpdir(), 'etd-storage-test-'),
    );

    filename = path.join(
      directory,
      'identity',
      'auth.enc',
    );

    mocks.getPath.mockReturnValue(directory);

    mocks.isAsyncEncryptionAvailable
      .mockResolvedValue(true);

    mocks.encryptStringAsync.mockImplementation(
      async (value: string) => encode(value),
    );

    mocks.decryptStringAsync.mockImplementation(
      async (encrypted: Buffer) => {
        const text = encrypted.toString();

        const legacy = text.startsWith('legacy:');

        if (!legacy && !text.startsWith('mock:')) {
          throw new Error('Invalid encrypted fixture');
        }

        const prefix = legacy ? 'legacy:' : 'mock:';

        return {
          result: Buffer.from(
            text.slice(prefix.length),
            'base64',
          ).toString(),

          shouldReEncrypt: legacy,
        };
      },
    );

    const rejectLegacy = () => {
      throw new Error('Legacy API invoked');
    };

    mocks.isEncryptionAvailable
      .mockImplementation(rejectLegacy);

    mocks.encryptString
      .mockImplementation(rejectLegacy);

    mocks.decryptString
      .mockImplementation(rejectLegacy);
  });

  afterEach(async () => {
    if (directory) {
      await fs.rm(directory, {
        recursive: true,
        force: true,
      });
    }
  });

  it('returns null for a missing credential', async () => {
    const storage = new MainSecureStorage();

    expect(await storage.getItem('missing'))
      .toBeNull();

    expect(storage.persistent).toBe(true);

    expect(mocks.decryptStringAsync)
      .not.toHaveBeenCalled();
  });

  it('persists and restores credentials through the async API', async () => {
    const storage = new MainSecureStorage();

    await storage.setItem(
      'sb-test-token',
      'synthetic-token',
    );

    const restored = new MainSecureStorage();

    expect(
      await restored.getItem('sb-test-token'),
    ).toBe('synthetic-token');

    const contents = await fs.readFile(filename);

    expect(contents.toString())
      .not.toContain('synthetic-token');

    expect(mocks.encryptStringAsync)
      .toHaveBeenCalled();

    expect(mocks.decryptStringAsync)
      .toHaveBeenCalled();

    expect(mocks.encryptString)
      .not.toHaveBeenCalled();

    expect(mocks.decryptString)
      .not.toHaveBeenCalled();
  });

  it('rewrites legacy storage when re-encryption is requested', async () => {
    await createFixture({
      'sb-test-token': 'legacy-token',
    }, 'legacy:');

    const storage = new MainSecureStorage();

    expect(
      await storage.getItem('sb-test-token'),
    ).toBe('legacy-token');

    const contents = await fs.readFile(filename);

    expect(contents.toString().startsWith('mock:'))
      .toBe(true);

    expect(mocks.encryptStringAsync)
      .toHaveBeenCalledOnce();
  });

  it('preserves the original file when re-encryption fails', async () => {
    const original = await createFixture({
      'sb-test-token': 'legacy-token',
    }, 'legacy:');

    mocks.encryptStringAsync.mockRejectedValueOnce(
      new Error('Encryption failed'),
    );

    const storage = new MainSecureStorage();

    await expect(
      storage.getItem('sb-test-token'),
    ).rejects.toThrow('AUTH_STORAGE_UNAVAILABLE');

    expect(await fs.readFile(filename))
      .toEqual(original);

    expect(
      await fs.readdir(path.dirname(filename)),
    ).toEqual(['auth.enc']);
  });

  it('uses volatile storage when encryption is unavailable and no file exists', async () => {
    mocks.isAsyncEncryptionAvailable
      .mockResolvedValue(false);

    const storage = new MainSecureStorage();

    await storage.setItem(
      'sb-test-token',
      'volatile-token',
    );

    expect(
      await storage.getItem('sb-test-token'),
    ).toBe('volatile-token');

    expect(storage.persistent).toBe(false);

    await expect(fs.access(filename))
      .rejects.toMatchObject({
        code: 'ENOENT',
      });

    expect(mocks.encryptStringAsync)
      .not.toHaveBeenCalled();
  });

  it('fails closed when an encrypted file exists but encryption is unavailable', async () => {
    const original = await createFixture({
      'sb-test-token': 'existing-token',
    });

    mocks.isAsyncEncryptionAvailable
      .mockResolvedValue(false);

    const storage = new MainSecureStorage();

    await expect(
      storage.getItem('sb-test-token'),
    ).rejects.toThrow('AUTH_STORAGE_UNAVAILABLE');

    await expect(
      storage.setItem('sb-test-token', 'replacement'),
    ).rejects.toThrow('AUTH_STORAGE_UNAVAILABLE');

    expect(await fs.readFile(filename))
      .toEqual(original);
  });

  it('rejects invalid credential document values', async () => {
    await createFixture({
      'sb-test-token': 123,
    });

    const storage = new MainSecureStorage();

    await expect(
      storage.getItem('sb-test-token'),
    ).rejects.toThrow('AUTH_STORAGE_UNAVAILABLE');
  });

  it('serializes concurrent storage operations', async () => {
    const storage = new MainSecureStorage();

    await Promise.all([
      storage.setItem('sb-first', 'value-1'),
      storage.setItem('sb-second', 'value-2'),
      storage.setItem('etd:verified', 'value-3'),
    ]);

    expect(await storage.getItem('sb-first'))
      .toBe('value-1');

    expect(await storage.getItem('sb-second'))
      .toBe('value-2');

    expect(await storage.getItem('etd:verified'))
      .toBe('value-3');

    await storage.removeItem('sb-first');

    expect(await storage.getItem('sb-first'))
      .toBeNull();
  });

  it('clears identity keys without deleting unrelated values', async () => {
    const storage = new MainSecureStorage();

    await storage.setItem(
      'sb-test-token',
      'synthetic-token',
    );

    await storage.setItem(
      'etd:verified',
      'synthetic-account',
    );

    await storage.setItem(
      'unrelated',
      'preserved-value',
    );

    await storage.clearIdentity();

    expect(await storage.getItem('sb-test-token'))
      .toBeNull();

    expect(await storage.getItem('etd:verified'))
      .toBeNull();

    expect(await storage.getItem('unrelated'))
      .toBe('preserved-value');
  });

  it('preserves existing data after a failed write and recovers the operation queue', async () => {
    const storage = new MainSecureStorage();

    await storage.setItem('sb-existing', 'original');

    const original = await fs.readFile(filename);

    mocks.encryptStringAsync.mockRejectedValueOnce(
      new Error('Encryption failed'),
    );

    await expect(
      storage.setItem('sb-existing', 'replacement'),
    ).rejects.toThrow('AUTH_STORAGE_UNAVAILABLE');

    expect(await fs.readFile(filename))
      .toEqual(original);

    expect(await storage.getItem('sb-existing'))
      .toBe('original');

    await storage.setItem('sb-new', 'new-value');

    expect(await storage.getItem('sb-new'))
      .toBe('new-value');
  });
});