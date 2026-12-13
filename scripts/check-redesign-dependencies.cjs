'use strict';
// Read-only: verify all workspace direct dependencies and reject stale legacy entries.
const fs = require('node:fs');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const read = name => JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'));
const lock = read('package-lock.json');
const packages = lock.packages || {};
const errors = [];
const workspaces = ['', ...read('package.json').workspaces];
for (const workspace of workspaces) {
  const manifest = read(path.posix.join(workspace, 'package.json'));
  const record = packages[workspace];
  if (!record) { errors.push(`Workspace ausente no lockfile: ${workspace || 'raiz'}`); continue; }
  for (const group of ['dependencies', 'devDependencies', 'optionalDependencies']) {
    const wanted = manifest[group] || {}, actual = record[group] || {};
    for (const name of new Set([...Object.keys(wanted), ...Object.keys(actual)])) {
      if (wanted[name] !== actual[name]) errors.push(`${workspace || 'raiz'} / ${group} / ${name}: lockfile divergente`);
    }
  }
}
const legacy = /(?:^|\/)node_modules\/(?:@mui\/|@emotion\/|@fontsource(?:-variable)?\/(?:inter|ibm-plex-mono)(?:$|\/))/;
const stale = Object.keys(packages).filter(name=>legacy.test(name));
if (stale.length) errors.push(`${stale.length} entrada(s) de dependencias legadas no lockfile`);
if (errors.length) { console.error(errors.join('\n')); console.error('Execute npm install na raiz; nao use npm ci antes da sincronizacao.'); process.exitCode=1; }
else console.log('ETD: manifests e lockfile sincronizados; nenhuma entrada legada.');
