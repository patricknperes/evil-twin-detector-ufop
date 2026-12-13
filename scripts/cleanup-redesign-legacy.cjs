#!/usr/bin/env node
'use strict';
// Dry run by default. Never recursively delete, never touch files outside the allowlist.
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const hash = file => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
const root = fs.realpathSync(path.resolve(__dirname, '..'));
const args = process.argv.slice(2);
if (args.length > 1 || (args.length === 1 && !['--apply', '--dry-run'].includes(args[0]))) {
  console.error('Uso: node scripts/cleanup-redesign-legacy.cjs [--dry-run|--apply]'); process.exit(2);
}
const apply = args[0] === '--apply';
let backup;
function guarded(relative) {
  if (!/^apps\/desktop\/renderer\/src\/[A-Za-z0-9_/-]+\.(?:ts|tsx)$/.test(relative) || relative.split('/').some(p => p === '..' || p === '.')) throw Error(`Caminho proibido: ${relative}`);
  let current = root;
  for (const part of relative.split('/')) {
    current = path.join(current, part);
    let stat;
    try { stat = fs.lstatSync(current); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
    if (stat.isSymbolicLink() || fs.realpathSync(current) !== current) throw Error(`Link ou redirecionamento proibido: ${current}`);
    if (current !== path.join(root, relative) && !stat.isDirectory()) throw Error(`Diretorio esperado: ${current}`);
    if (current === path.join(root, relative) && !stat.isFile()) throw Error(`Arquivo regular esperado: ${current}`);
  }
  return current;
}
try {
  const project = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
  const desktop = JSON.parse(fs.readFileSync(path.join(root, 'apps/desktop/package.json'), 'utf8'));
  if (project.name !== 'evil-twin-detector-2.0' || desktop.name !== '@etd/desktop') throw Error('Raiz incorreta.');
  for (const name of ['@mui/material','@mui/x-data-grid','@emotion/react','@emotion/styled','react-is']) if (name in (desktop.dependencies || {}) || name in (desktop.devDependencies || {})) throw Error('Aplique primeiro os arquivos da Fase 13.');
  if (!guarded('apps/desktop/renderer/src/ui/tokens/theme.ts')) throw Error('Fundacao visual da Fase 13 ausente.');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, 'redesign-legacy-files.json'), 'utf8'));
  if (manifest.version !== 1 || !Array.isArray(manifest.files) || new Set(manifest.files.map(f=>f.path)).size !== manifest.files.length) throw Error('Manifesto invalido.');
  const ready = [], conflicts = [];
  for (const entry of manifest.files) {
    if (!Array.isArray(entry.sha256) || !entry.sha256.length || entry.sha256.some(h=>!(/^[a-f0-9]{64}$/).test(h))) throw Error('Hashes invalidos.');
    const file = guarded(entry.path);
    if (!file) { console.log('AUSENTE', entry.path); continue; }
    const actual = hash(file);
    if (!entry.sha256.includes(actual)) { conflicts.push(entry.path); console.error('CONFLITO (preservado)', entry.path); continue; }
    ready.push({ relative:entry.path, file, actual }); console.log('ELEGIVEL', entry.path);
  }
  if (conflicts.length) throw Error(`${conflicts.length} arquivo(s) modificado(s). Nenhuma remocao realizada. Revise manualmente.`);
  if (!apply || !ready.length) { console.log(`${ready.length} arquivo(s) elegivel(is); nenhuma alteracao. ${apply?'Limpeza ja concluida.':'Use --apply para limpar.'}`); }
  else {
    // Backup outside the project. Complete and verify ALL copies before deleting any file.
    backup = fs.mkdtempSync(path.join(path.dirname(root), '.etd-redesign-backup-'));
    for (const item of ready) {
      const dest = path.join(backup, item.relative);
      fs.mkdirSync(path.dirname(dest), { recursive:true });
      fs.copyFileSync(item.file, dest, fs.constants.COPYFILE_EXCL);
      if (hash(dest) !== item.actual) throw Error(`Backup divergente: ${item.relative}`);
    }
    for (const item of ready) if (guarded(item.relative) !== item.file || hash(item.file) !== item.actual) throw Error(`Arquivo mudou durante a verificacao: ${item.relative}`);
    console.log('Backup verificado:', backup);
    for (const item of ready) {
      if (guarded(item.relative) !== item.file || hash(item.file) !== item.actual) throw Error(`Arquivo mudou durante a limpeza: ${item.relative}`);
      fs.unlinkSync(item.file);
    }
    console.log(`${ready.length} arquivo(s) removido(s). Backup: ${backup}`);
  }
} catch (error) { console.error(error.message); if (backup) console.error('Backup preservado:', backup); process.exitCode = 1; }
