// Pure policy test: executes the actual TypeScript functions without Electron or a remote account.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
function load(relative) {
  const source = fs.readFileSync(path.join(__dirname, '..', relative), 'utf8');
  const result = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
  const module = {exports:{}};
  new Function('module','exports',result.outputText)(module,module.exports);
  return module.exports;
}
const {visibleRoutes} = load('apps/desktop/renderer/src/app/routes.ts');
const {localAdminCapability} = load('apps/desktop/electron/permissions.ts');
const master = {role:'MASTER_ADMIN',aal:'aal2',mfa_required:false};
const user = {role:'USER',aal:'aal2',mfa_required:false};
const ids = (mode, me) => visibleRoutes(mode, me).map(r=>r.id);
const common = ['dashboard','scan','networks','history','observability','settings','security'];
assert.deepEqual(ids('AUTHENTICATED',user),common);
assert.deepEqual(ids('AUTHENTICATED',null),common);
assert.deepEqual(ids('OFFLINE_LIMITED',master),common);
assert.deepEqual(ids('SIGNED_OUT',master),[]);
assert.deepEqual(ids('AUTHENTICATED',{...master,aal:'aal1'}),[...common,'admin']);
assert.equal(ids('AUTHENTICATED',master).length,16);
assert.equal(visibleRoutes('AUTHENTICATED',user).find(x=>x.id==='observability').label,'Alertas');
assert.equal(visibleRoutes('AUTHENTICATED',master).find(x=>x.id==='observability').label,'Alertas');
for (const [route,expected] of Object.entries({'/api/v1/science/environments':'science','/api/v1/science/sessions/id/export':'science','/api/v1/model/active':'models','/api/v1/model/experimental':'models','/api/v1/model/experimental/status':'models','/api/v1/model/experimental/load':'models','/api/v1/model/experimental/analyze':'models','/api/v1/model/experimental/unload':'models','/api/v1/model/experimental/auto':'models','/api/v1/model/experimental/candidate-monitor/start':'models','/api/v1/model/experimental/candidate-monitor/poll':'models','/api/v1/model/experimental/candidate-monitor/stop':'models','/api/v1/model/experimental/batch':'models','/api/v1/model/experimental/evaluate-page':'models','/api/v1/model/experimental/history?limit=30':'models','/api/v1/model/experimental/publication':'models','/api/v1/experimental-runtime':null,'/api/v1/experimental-results?limit=30':null,'/api/v1/model/experimental-other':null,'/api/v1/references/id':'models','/api/v1/diagnostics':'diagnostics','/api/v1/observability/overview':'metrics','/api/v1/observability/performance?limit=5':'metrics','/api/v1/reports/export':'reports','/api/v1/observability/alerts':null,'/api/v1/runtime/status':null,'/api/v1/scanner/scans':null,'/api/v1/ui/dashboard':null})) assert.equal(localAdminCapability(route),expected,route);
console.log('F01: policy assertions passed (navigation and Electron route mapping).');
