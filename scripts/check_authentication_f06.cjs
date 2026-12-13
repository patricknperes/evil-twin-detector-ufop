/** Actual Electron identity logic tested with a fake SDK and in-memory OS secure storage. No network. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const ts=require('typescript');
const root=path.resolve(__dirname,'..');
function load(relative, dependencies={}) {
  const source=fs.readFileSync(path.join(root,relative),'utf8');
  const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
  const mod={exports:{}};
  new Function('require','module','exports','__filename',compiled)(name=>Object.hasOwn(dependencies,name)?dependencies[name]:require(name),mod,mod.exports,relative);
  return mod.exports;
}
const base='https://example.supabase.co', key='sb_publishable_abcdefghijklmnop';
const policy=load('apps/desktop/electron/identity-config-policy.ts');
const redirect=load('packages/contracts/src/auth-redirect.ts');
const jwt=role=>`e30.${Buffer.from(JSON.stringify({role})).toString('base64url')}.abc`;
assert.deepEqual(policy.validatePublicIdentity(base+'/',key),{supabaseUrl:base,publishableKey:key});
assert.equal(policy.validatePublicIdentity(base,jwt('anon')).publishableKey,jwt('anon'));
for(const bad of [jwt('service_role'),'sb_secret_abcdefghijklmnop','random-string-long-enough',jwt('authenticated')]) assert.throws(()=>policy.validatePublicIdentity(base,bad));
for(const bad of ['http://example.supabase.co',base+'/other',base+'?x=1','https://a:b@example.supabase.co']) assert.throws(()=>policy.validatePublicIdentity(bad,key));
assert.equal(policy.validateGoogleAuthorizeUrl(base+'/auth/v1/authorize?provider=google',base),base+'/auth/v1/authorize?provider=google');
for(const bad of ['https://evil.test/auth/v1/authorize?provider=google',base+'/auth/v1/authorize-other?provider=google',base+'/auth/v1/authorize?provider=github',base+'/auth/v1/authorize?provider=google&provider=github']) assert.throws(()=>policy.validateGoogleAuthorizeUrl(bad,base));
const user={id:'00000000-0000-4000-8000-000000000001',email:'test@example.invalid',user_metadata:{role:'MASTER_ADMIN'}};
let session=null, opened='', callback='', exchanges=0, passwordUpdates=0, config={supabaseUrl:base,publishableKey:key};
const good=()=>({data:{user,session},error:null});
const sdk={auth:{getSession:async()=>({data:{session},error:null}),getUser:async()=>({data:{user:session?user:null},error:null}),
  signInWithOAuth:async({options})=>{callback=options.redirectTo;return {data:{url:base+'/auth/v1/authorize?provider=google'},error:null};},
  resetPasswordForEmail:async(_,{redirectTo})=>{callback=redirectTo;return {error:null};},
  exchangeCodeForSession:async()=>{exchanges++;session={user,access_token:'fake'};return good();},
  signInWithPassword:async()=>{session={user,access_token:'fake'};return good();},
  updateUser:async()=>{passwordUpdates++;return good();},signOut:async()=>{session=null;return {error:null};}}};
const {DesktopIdentity}=load('apps/desktop/electron/auth.ts',{
  electron:{app:{getPath:()=>'/not-used',setAsDefaultProtocolClient:()=>true,isPackaged:true},safeStorage:{isEncryptionAvailable:()=>false},shell:{openExternal:async u=>{opened=u;}}},
  '@supabase/supabase-js':{createClient:()=>sdk},'./public-config':{publicIdentityConfig:()=>config},
  './identity-config-policy':policy,'./storage-capability':{supportsPersistentEncryptedStorage:()=>false},'./protocol-handler':{protocolLaunch:()=>null},
  '@etd/contracts':redirect,'./google-loopback':load('apps/desktop/electron/google-loopback.ts')});
(async()=>{
  delete process.env.ETD_SUPABASE_URL;
  let identity=new DesktopIdentity(); await identity.initialize();
  assert.equal((await identity.status()).mode,'SIGNED_OUT');
  await identity.google(); assert.equal(opened,base+'/auth/v1/authorize?provider=google');
  const link=callback+'&code=test-code';
  assert.match(callback,/^http:\/\/127\.0\.0\.1:53682\/auth\/callback\?nonce=/);
  await assert.rejects(identity.handleCallback(link.replace('http://127.0.0.1:53682/auth/callback','eviltd://auth/callback')));
  const wrong=await fetch('http://127.0.0.1:53682/auth/callback?nonce=wrong&code=x');
  assert.equal(wrong.status,400);await wrong.text();assert.equal(exchanges,0);
  const ok=await fetch(link);assert.equal(ok.status,200);assert.match(await ok.text(),/Autenticação concluída/);
  assert.equal((await identity.status()).role,'USER');assert.equal(identity.localAllowed(),true);
  await assert.rejects(identity.handleCallback(link.replace('http://127.0.0.1:53682/auth/callback','eviltd://auth/callback'),'loopback'));assert.equal(exchanges,1);
  await assert.rejects(identity.changePassword({password:'test-password-123'}));assert.equal(passwordUpdates,0);
  await identity.signOut();assert.equal(identity.localAllowed(),false);
  await identity.resetPassword({email:user.email});
  assert.equal((await identity.handleCallback(callback+'&code=recovery-code')).mode,'RECOVERY_PASSWORD');
  assert.equal(identity.localAllowed(),false);
  // Simulate a restart with the same encrypted document and provider session.
  const storage=identity.storage;identity=new DesktopIdentity();identity.storage=storage;await identity.initialize();
  assert.equal((await identity.status()).mode,'RECOVERY_PASSWORD');assert.equal(identity.localAllowed(),false);
  assert.equal((await identity.changePassword({password:'test-password-123'})).mode,'AUTHENTICATED');
  assert.equal(passwordUpdates,1);assert.equal(identity.localAllowed(),true);
  await identity.signOut();assert.equal(await storage.getItem('etd:recovery'),null);
  await identity.google();const previous=callback;await identity.signIn({email:user.email,password:'test-password-123'});
  await assert.rejects(identity.handleCallback(previous.replace('http://127.0.0.1:53682/auth/callback','eviltd://auth/callback')+'&code=late-code','loopback'));
  assert.equal((await identity.status()).mode,'AUTHENTICATED');
  await identity.signOut();
  config={supabaseUrl:base,publishableKey:jwt('service_role')};identity=new DesktopIdentity();
  assert.equal((await identity.status()).mode,'CONFIGURATION_REQUIRED');
  const q=new policy.IdentityQueue(), order=[];
  const p1=q.run(async()=>{order.push(1);await Promise.resolve();order.push(2);throw Error('test');});
  const p2=q.run(async()=>{order.push(3);});await assert.rejects(p1);await p2;assert.deepEqual(order,[1,2,3]);
  console.log('F06: public configuration, OAuth callback, recovery restart, logout and identity queue tests passed (mock SDK).');
})().catch(e=>{console.error(e);process.exitCode=1;});
