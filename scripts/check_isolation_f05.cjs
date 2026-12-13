const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const src = fs.readFileSync(path.join(__dirname,'../apps/desktop/electron/permissions.ts'),'utf8');
const compiled = ts.transpileModule(src,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mod = {exports:{}};new Function('module','exports',compiled)(mod,mod.exports);
const {technicalRead,localAdminCapability}=mod.exports;
const shared=['/api/v1/ui/networks','/api/v1/ui/networks/id','/api/v1/ui/analyses?limit=20','/api/v1/networks/id','/api/v1/analyses/id','/api/v1/analysis/scans/id','/api/v1/observability/alerts/id/state?state=ACKNOWLEDGED','/api/v1/observability/evidence/id'];
for(const route of shared){assert.equal(technicalRead(route),true,route);assert.equal(localAdminCapability(route),null,route);}
for(const route of ['/api/v1/ui/networks-other','/api/v1/scanner/status','/api/v1/science/environments','/api/v1/ui/history/purge'])assert.equal(technicalRead(route),false,route);
console.log('F05: 20 operational route and authorization assertions passed.');
