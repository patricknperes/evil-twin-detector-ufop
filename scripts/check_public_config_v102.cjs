/** Offline first-start tests: actual TS loader, isolated fake Electron directories. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname,'..');
function load(file, deps={}) {
  const code=ts.transpileModule(fs.readFileSync(path.join(root,'apps/desktop/electron',file),'utf8'),{
    compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true},reportDiagnostics:true});
  assert.equal(code.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);
  const mod={exports:{}};
  new Function('require','module','exports',code.outputText)(n=>Object.hasOwn(deps,n)?deps[n]:require(n),mod,mod.exports);
  return mod.exports;
}
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'etd-v102-'));
const user=path.join(tmp,'user'), bundled=path.join(tmp,'app.asar');
fs.mkdirSync(user);fs.mkdirSync(bundled);
const app={isPackaged:true,getPath:k=>{assert.equal(k,'userData');return user;},getAppPath:()=>bundled};
const policy=load('identity-config-policy.ts');
const {publicIdentityConfig:config}=load('public-config.ts',{electron:{app},'./identity-config-policy':policy});
const filename='public-config.v1.json', file=dir=>path.join(dir,filename);
const key='sb_publishable_test_fixture_123', url='https://example.supabase.co';
const fixture=(u=url,k=key)=>({version:1,supabase_url:u,supabase_publishable_key:k});
const put=(dir,value)=>fs.writeFileSync(file(dir),JSON.stringify(value));
const jwt=role=>`e30.${Buffer.from(JSON.stringify({role})).toString('base64url')}.abc`;
const envNames=['ETD_SUPABASE_URL','ETD_SUPABASE_PUBLISHABLE_KEY'];
const previous=Object.fromEntries(envNames.map(n=>[n,process.env[n]]));
let count=0;const test=(name,fn)=>{fn();count++;console.log('PASS '+name);};
try {
  envNames.forEach(n=>delete process.env[n]);
  test('missing sources fail closed',()=>assert.throws(config));
  test('clean installed computer uses packaged public config',()=>{put(bundled,fixture());assert.deepEqual(config(),{supabaseUrl:url,publishableKey:key});assert(!fs.existsSync(file(user)));});
  test('development never uses packaged default',()=>{app.isPackaged=false;assert.throws(config);app.isPackaged=true;});
  test('existing local override wins without being overwritten',()=>{put(user,fixture('https://local.supabase.co',jwt('anon')));assert.deepEqual(config(),{supabaseUrl:'https://local.supabase.co',publishableKey:jwt('anon')});assert.equal(JSON.parse(fs.readFileSync(file(user),'utf8')).supabase_url,'https://local.supabase.co');});
  test('complete environment pair overrides local',()=>{process.env.ETD_SUPABASE_URL='https://env.supabase.co';process.env.ETD_SUPABASE_PUBLISHABLE_KEY=key;assert.equal(config().supabaseUrl,'https://env.supabase.co');});
  test('partial environment cannot mix project and key',()=>{delete process.env.ETD_SUPABASE_PUBLISHABLE_KEY;assert.throws(config);delete process.env.ETD_SUPABASE_URL;});
  test('malformed local config fails closed, no silent fallback',()=>{fs.writeFileSync(file(user),'broken');assert.throws(config);fs.unlinkSync(file(user));});
  test('legacy anon JWT supported',()=>{put(bundled,fixture(url,jwt('anon')));assert.equal(config().publishableKey,jwt('anon'));});
  test('privileged and invalid keys rejected',()=>{for(const k of ['sb_secret_fixture_12345',jwt('service_role'),jwt('authenticated'),'random-string-long-enough']){put(bundled,fixture(url,k));assert.throws(config);}});
  test('invalid URLs and extra fields rejected',()=>{for(const u of ['http://example.supabase.co',url+'/path',url+'?query=1','https://a:b@example.supabase.co']){put(bundled,fixture(u));assert.throws(config);}put(bundled,{...fixture(),service_role:'not-allowed'});assert.throws(config);});
  test('oversize and incomplete config rejected',()=>{fs.writeFileSync(file(bundled),' '.repeat(8193));assert.throws(config);put(bundled,{version:1,supabase_url:url});assert.throws(config);});
  test('Windows UTF-8 BOM accepted',()=>{fs.writeFileSync(file(bundled),'\uFEFF'+JSON.stringify(fixture()));assert.equal(config().supabaseUrl,url);});
  console.log('ETD_PUBLIC_CONFIG_TESTS_OK: '+count);
}finally{for(const n of envNames){if(previous[n]===undefined)delete process.env[n];else process.env[n]=previous[n];}fs.rmSync(tmp,{recursive:true,force:true});}
