/** Versioned PUBLIC identity provider config. Never accepts privileged Supabase keys. */
import { app } from 'electron';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { validatePublicIdentity } from './identity-config-policy';

export type PublicConfig = { supabaseUrl: string; publishableKey: string };
const CONFIG_FILENAME = 'public-config.v1.json';

function validatePair(url: unknown, key: unknown): PublicConfig {
  if (typeof url !== 'string' || typeof key !== 'string' || url.length > 2048 || key.length > 4096 || /service_role|sb_secret_/i.test(key))
    throw new Error('PUBLIC_CONFIG_INVALID');
  return validatePublicIdentity(url, key);
}

function readConfig(file: string): PublicConfig | undefined {
  let raw: unknown;
  try {
    if (statSync(file).size > 8192) throw new Error('PUBLIC_CONFIG_TOO_LARGE');
    raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, '')) as unknown;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return undefined;
    throw new Error('PUBLIC_CONFIG_INVALID');
  }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw new Error('PUBLIC_CONFIG_INVALID');
  const obj = raw as Record<string, unknown>;
  if (obj.version !== 1 || Object.keys(obj).some(k => !['version','supabase_url','supabase_publishable_key'].includes(k)))
    throw new Error('PUBLIC_CONFIG_INVALID');
  return validatePair(obj.supabase_url, obj.supabase_publishable_key);
}

export function publicIdentityConfig(): PublicConfig {
  // Each source provides a complete pair. Do not mix keys between projects.
  const url = process.env.ETD_SUPABASE_URL;
  const key = process.env.ETD_SUPABASE_PUBLISHABLE_KEY;
  if (url !== undefined || key !== undefined) return validatePair(url, key);
  const local = readConfig(path.join(app.getPath('userData'), CONFIG_FILENAME));
  if (local) return local;
  // Electron reads this file directly from the installed app.asar. The default
  // does not write to or overwrite userData, and is never used in development.
  if (app.isPackaged) {
    const bundled = readConfig(path.join(app.getAppPath(), CONFIG_FILENAME));
    if (bundled) return bundled;
  }
  throw new Error('PUBLIC_CONFIG_INVALID');
}
