/** Bundle privileged Electron entry points. The renderer never receives Node secrets. */
import { build } from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const common = {
  absWorkingDir: root,
  platform: 'node', target: ['node22'], format: 'cjs', bundle: true,
  external: ['electron'], sourcemap: false, minify: false,
  legalComments: 'none', logLevel: 'warning',
};
await build({ ...common, entryPoints: ['apps/desktop/electron/main.ts'],
  outfile: 'apps/desktop/dist-electron/main.js' });
await build({ ...common, entryPoints: ['apps/desktop/electron/preload.ts'],
  outfile: 'apps/desktop/dist-electron/preload.js' });
// No runtime import of local workspace TS sources remains after bundling.
console.log('Release Electron entry points bundled. Integrated build/runtime validation is pending Phase 15.');
