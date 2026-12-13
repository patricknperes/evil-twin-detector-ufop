/** Regression test for Windows deep-link lifecycle; Electron and auth are simulated. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const root = path.resolve(__dirname, '..');
const main = 'apps/desktop/electron/main.ts';
function load(relative, dependencies = {}, runtime = process) {
  const source = fs.readFileSync(path.join(root, relative), 'utf8');
  const compiled = ts.transpileModule(source, {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  const mod = {exports:{}};
  new Function('require','module','exports','__filename','__dirname','process',compiled)(
    name=>Object.hasOwn(dependencies,name)?dependencies[name]:require(name),mod,mod.exports,
    path.join(root,relative),path.dirname(path.join(root,relative)),runtime);
  return mod.exports;
}
const base='apps/desktop/electron/';
const protocol=load(base+'protocol-handler.ts');
const deps={'./protocol-handler':protocol,'./identity-config-policy':load(base+'identity-config-policy.ts'),
  './permissions':load(base+'permissions.ts'),'./scientific-ipc':load(base+'scientific-ipc.ts')};
const link='eviltd://auth/callback?nonce=synthetic&code=synthetic';
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function launch({owner, argv=[], dev=false, failLoad=false}) {
  const events=new Map(), calls={quit:0,ready:0,identity:0,ipc:0,windows:0,focus:0,restore:0,errors:0,callbacks:[],loads:[]};
  let ready;
  const readiness=new Promise(resolve=>{ready=resolve;});
  const session={setPermissionRequestHandler(){},setPermissionCheckHandler(){},webRequest:{onBeforeRequest(){}}};
  class Window {
    constructor(){calls.windows++;this.webContents={session,on(){},setWindowOpenHandler(){}};}
    once(){} show(){} isMinimized(){return true;} restore(){calls.restore++;} focus(){calls.focus++;}
    async loadURL(url){calls.loads.push(url);if(failLoad)throw Error('simulated load failure');}
    async loadFile(file){calls.loads.push(file);if(failLoad)throw Error('simulated load failure');}
  }
  class Identity {
    constructor(){calls.identity++;} async initialize(){} async status(){return {mode:'SIGNED_OUT'};}
    localAllowed(){return false;} async handleCallback(url){calls.callbacks.push(url);return {mode:'SIGNED_OUT'};}
    cancelGoogle(){}
    reportRedirectFailure(){assert.fail('unexpected callback error');}
  }
  const app={isPackaged:false,requestSingleInstanceLock:()=>owner,quit(){calls.quit++;},
    on(name,fn){events.set(name,fn);},whenReady(){calls.ready++;return readiness;}};
  const runtime={...process,resourcesPath:'/fake-resources',argv:['electron','main.js',...argv],env:dev?{ETD_RENDERER_URL:protocol.DEV_RENDERER_URL}:{}};
  load(main,{...deps,'./auth':{DesktopIdentity:Identity},electron:{app,BrowserWindow:Window,
    dialog:{showErrorBox(){calls.errors++;}},ipcMain:{handle(){calls.ipc++;}},session:{defaultSession:session}}},runtime);
  return {events,calls,ready};
}
(async()=>{
  for(const dev of [false,true]){
    const secondary=launch({owner:false,argv:[...(dev?[protocol.DEV_RENDERER_FLAG]:[]),link],dev});
    secondary.ready();await tick();
    assert.equal(secondary.calls.quit,1);
    for(const key of ['ready','identity','ipc','windows','errors'])assert.equal(secondary.calls[key],0,key);
    assert.equal(secondary.events.size,0);
    assert.deepEqual(secondary.calls.callbacks,[]);
    const primary=launch({owner:true,dev});
    // Deliver OAuth before initialization completes, then process it once ready.
    primary.events.get('second-instance')({},['electron','main.js',link]);
    assert.deepEqual(primary.calls.callbacks,[]);
    primary.ready();await tick();
    assert.equal(primary.calls.identity,1);assert.equal(primary.calls.windows,1);assert.ok(primary.calls.ipc>0);
    assert.deepEqual(primary.calls.callbacks,[link]);assert.equal(primary.calls.errors,0);
    assert.equal(primary.calls.loads.length,1);
    if(dev)assert.equal(primary.calls.loads[0],protocol.DEV_RENDERER_URL);
    else assert.ok(primary.calls.loads[0].endsWith(path.join('dist-renderer','index.html')));
    const another=link+'2';
    primary.events.get('second-instance')({},['electron','main.js',another]);await tick();
    assert.deepEqual(primary.calls.callbacks,[link,another]);assert.equal(primary.calls.windows,1);
    assert.equal(primary.calls.focus,1);assert.equal(primary.calls.restore,1);
  }
  const cold=launch({owner:true,argv:[protocol.DEV_RENDERER_FLAG,link]});cold.ready();await tick();
  assert.deepEqual(cold.calls.callbacks,[link]);assert.deepEqual(cold.calls.loads,[protocol.DEV_RENDERER_URL]);
  const failed=launch({owner:true,failLoad:true});failed.ready();await tick();
  assert.equal(failed.calls.errors,1);assert.equal(failed.calls.quit,1);
  console.log('F07: primary/secondary Electron lifecycle, warm/cold callback and genuine startup failure checks passed (mock Electron).');
})().catch(error=>{console.error(error);process.exitCode=1;});
