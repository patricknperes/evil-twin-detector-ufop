/** Real local HTTP listener, synthetic authorization codes, no remote calls. */
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const source = fs.readFileSync(path.join(__dirname,'../apps/desktop/electron/google-loopback.ts'),'utf8');
const compiled = ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText;
const mod = {exports:{}};
new Function('require','module','exports',compiled)(require,mod,mod.exports);
const {startGoogleLoopback,GOOGLE_LOOPBACK_ORIGIN}=mod.exports;
const nonce='synthetic_nonce_123';
const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const body=async (url,opts)=>{const res=await fetch(url,opts);return {status:res.status,headers:res.headers,text:await res.text()};};
(async()=>{
  let count=0,failures=0, release;
  const gate=new Promise(resolve=>{release=resolve;});
  const onFailure=()=>{failures++;};
  let flow=await startGoogleLoopback(nonce,async raw=>{
    count++;assert.equal(raw,'eviltd://auth/callback?nonce=synthetic_nonce_123&code=synthetic-code');await gate;
  },onFailure);
  try {
    assert.equal(flow.redirect,GOOGLE_LOOPBACK_ORIGIN+'/auth/callback?nonce='+nonce);
    await assert.rejects(startGoogleLoopback(nonce,async()=>{},onFailure),{code:'EADDRINUSE'});
    for(const suffix of ['&nonce=duplicate&code=synthetic-code','&code=one&code=two','&code=bad%20code','&access_token=synthetic&code=synthetic-code','&code=synthetic-code&error=access_denied'])
      assert.equal((await body(flow.redirect+suffix)).status,400);
    assert.equal((await body(GOOGLE_LOOPBACK_ORIGIN+'/wrong?nonce='+nonce+'&code=synthetic-code')).status,400);
    assert.equal((await body(flow.redirect+'&code=synthetic-code',{method:'POST'})).status,400);
    assert.equal((await body(flow.redirect.replace(nonce,'wrong')+'&code=synthetic-code')).status,400);
    assert.equal(count,0);
    const first=body(flow.redirect+'&code=synthetic-code');
    for(let i=0;i<100 && count===0;i++)await wait(5);
    assert.equal(count,1);
    assert.equal((await body(flow.redirect+'&code=synthetic-code')).status,400);
    release();const success=await first;
    assert.equal(success.status,200);assert.match(success.text,/Autenticação concluída/);
    assert.ok(!success.text.includes('synthetic-code') && !success.text.includes(nonce));
    assert.equal(success.headers.get('cache-control'),'no-store');assert.equal(success.headers.get('referrer-policy'),'no-referrer');
    assert.match(success.headers.get('content-security-policy'),/default-src 'none'/);
    assert.equal(count,1);assert.equal(failures,0);
  } finally {release();flow.close();}
  await wait(30);
  flow=await startGoogleLoopback(nonce,async()=>{throw Error('synthetic exchange failure');},onFailure);
  try {const failed=await body(flow.redirect+'&code=synthetic-code');assert.equal(failed.status,400);assert.match(failed.text,/Não foi possível/);assert.equal(failures,1);}
  finally {flow.close();}
  await wait(30);
  flow=await startGoogleLoopback(nonce,async()=>{assert.fail('denial must not exchange');},onFailure);
  try {const denied=await body(flow.redirect+'&error=access_denied');assert.equal(denied.status,400);assert.equal(failures,2);}
  finally {flow.close();}
  await wait(30);
  flow=await startGoogleLoopback(nonce,async()=>{assert.fail('expired callback');},onFailure,30);
  await wait(100);assert.equal(failures,3);await assert.rejects(fetch(flow.redirect+'&code=synthetic-code'));flow.close();
  flow=await startGoogleLoopback(nonce,async()=>{assert.fail('canceled callback');},onFailure);flow.close();
  await wait(30);await assert.rejects(fetch(flow.redirect+'&code=synthetic-code'));assert.equal(failures,3);
  console.log('F07: Google loopback real HTTP, invalid callbacks, duplicate, port conflict, failure, timeout and cancellation passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
