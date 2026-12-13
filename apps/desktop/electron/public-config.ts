/** Versioned PUBLIC identity provider config. Never accepts privileged Supabase keys. */
import { app } from 'electron';
import { readFileSync, statSync } from 'node:fs';
import path from 'node:path';

export type PublicConfig = { supabaseUrl: string; publishableKey: string };
export function publicIdentityConfig(): PublicConfig {
  let raw: unknown = null;
  const file = path.join(app.getPath('userData'), 'public-config.v1.json');
  try {
    if (statSync(file).size > 8192) throw new Error('PUBLIC_CONFIG_TOO_LARGE');
    raw = JSON.parse(readFileSync(file, 'utf8')) as unknown;
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw new Error('PUBLIC_CONFIG_INVALID');
  }
  const obj = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
  if (raw !== null && (obj.version !== 1 || Object.keys(obj).some(k => !['version','supabase_url','supabase_publishable_key'].includes(k))))
    throw new Error('PUBLIC_CONFIG_INVALID');
  const supabaseUrl = process.env.ETD_SUPABASE_URL ?? obj.supabase_url ?? '';
  const publishableKey = process.env.ETD_SUPABASE_PUBLISHABLE_KEY ?? obj.supabase_publishable_key ?? '';
  if (typeof supabaseUrl !== 'string' || typeof publishableKey !== 'string' || supabaseUrl.length > 2048 || publishableKey.length > 4096 || /service_role|sb_secret_/i.test(publishableKey))
    throw new Error('PUBLIC_CONFIG_INVALID');
  return { supabaseUrl: supabaseUrl.trim(), publishableKey: publishableKey.trim() };
}
