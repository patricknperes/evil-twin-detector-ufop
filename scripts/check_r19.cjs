// Evaluate the actual renderer modules, not a separately reimplemented model.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript');
const utils=path.join(__dirname,'../apps/desktop/renderer/src/shared/utils'),cache=new Map();
function load(n){assert.ok(['r19Research','r19Data'].includes(n));if(cache.has(n))return cache.get(n);const src=fs.readFileSync(path.join(utils,n+'.ts'),'utf8');const r=ts.transpileModule(src,{reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});assert.equal(r.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);const m={exports:{}};cache.set(n,m.exports);new Function('module','exports','require',r.outputText)(m,m.exports,s=>load(s.slice(2)));return m.exports;}
const {getBundle,anchor,Stream,score,replayLocal,replayR12,validateForest,hasResearchBundle}=load('r19Research');let n=0;
function test(name,fn){try{fn();n++;}catch(e){throw Error(name+': '+e.message)}}
const row=(i,r=-60)=>({time:i*30000,rssi:r});const rows=Array.from({length:8},(_,i)=>row(i));
if(!hasResearchBundle()){
  test('reference median and MAD',()=>assert.deepEqual(anchor(rows.slice(0,5)),{median:-60,mad:0,n:5,last:120000}));
  test('missing bundle blocks access',()=>assert.throws(()=>getBundle(),/Pacote de pesquisa/));
  test('missing bundle blocks retrospective replay',()=>assert.throws(()=>replayR12(),/Pacote de pesquisa/));
  test('missing bundle blocks local replay',()=>assert.throws(()=>replayLocal(rows),/Pacote de pesquisa/));
  console.log('RESEARCH_BUNDLE_ABSENT: '+n+' guard and mathematical checks passed.');
  console.log('ACADEMIC_REPLAY_NOT_EXECUTED: no scientific result generated.');
  if(process.argv[2])throw Error('Cannot generate academic report without the academic research bundle.');
  process.exit(0);
}
test('reference median and MAD',()=>assert.deepEqual(anchor(rows.slice(0,5)),{median:-60,mad:0,n:5,last:120000}));
test('too few samples',()=>assert.throws(()=>anchor(rows.slice(0,4))));
test('duplicate sample',()=>assert.throws(()=>anchor([...rows.slice(0,4),rows[3]])));
test('invalid RSSI',()=>assert.throws(()=>anchor([...rows.slice(0,4),row(4,0)])));
test('local replay 5 enrollment + 3 tests',()=>{const r=replayLocal(rows);assert.equal(r.results.length,3);assert.ok(r.results.every(x=>x.score!==null&&x.alert===false));});
test('earlier target rejected',()=>{const s=new Stream(anchor(rows.slice(0,5)),300000);assert.throws(()=>s.step(rows[4]));});
test('gap resets warmup',()=>{const s=new Stream(anchor(rows.slice(0,5)),300000);s.step(rows[3],true);s.step(rows[4],true);assert.equal(s.step({time:600000,rssi:-60}),null);assert.equal(s.step({time:630000,rssi:-60}),null);assert.ok(s.step({time:660000,rssi:-60}));});
test('expiry abstains',()=>{const s=new Stream(anchor(rows.slice(0,5)),300000);assert.equal(s.step({time:120000+86400001,rssi:-60}),null);});
test('enrollment gap rejected',()=>assert.throws(()=>replayLocal([...rows.slice(0,4),{time:600000,rssi:-60},{time:630000,rssi:-60}])));
test('bad model flag',()=>assert.throws(()=>validateForest({...getBundle().model,runtime_activation_allowed:true})));
test('invalid score input',()=>assert.throws(()=>score(getBundle().model,[NaN,0,0])));
test('frozen scope and local evidence',()=>{assert.equal(getBundle().model.runtime_activation_allowed,false);assert.deepEqual(getBundle().local.validation_development,{source:72,eligible:14,warnings:0});assert.equal(getBundle().local.train_development.warnings,47);});
const r=replayR12();test('R12 exact all four endpoints',()=>{assert.deepEqual(r.actual.reading,{n:2900,tp:754,tn:2100,fp:41,fn:5});assert.deepEqual(r.actual.period,{n:48,tp:24,tn:15,fp:9,fn:0});assert.deepEqual(r.actual.consecutive3_reading,{n:2900,tp:560,tn:2118,fp:23,fn:199});assert.deepEqual(r.actual.consecutive3_period,{n:48,tp:24,tn:22,fp:2,fn:0});});
console.log('R19_SCENARIOS_OK: '+n);console.log('R19_R12_EXACT_RENDERER_REPLAY_OK');
const b=getBundle(),report={status:'R19_REPLAY_EXACT_NOT_SCIENTIFIC_APPROVAL',scope:'OFFLINE_RESEARCH_ONLY',runtime_activation_allowed:false,scientific_approved:false,production_approved:false,sealed_test_scored:false,model_sha256:b.modelSha256,source_report_sha256:b.reportSha256,source_csv_sha256:b.dataSha256,scenarios:n,reproduced:r.actual,periods:r.periods,prior_local_transfer:b.local,prior_r14_transfer:b.transferR14,limitations:['R12 previously examined; same experiment with four correlated sensors; labels identify periods not transmitters.','Three consecutive warnings: post-hoc diagnostic, not an operational rule.','R14/local transfer differs from R12; low coverage and high warnings in local development.','No new training, no new independent data, no R15 verdict change.']};
if(process.argv[2])fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log(JSON.stringify(report.reproduced,null,2));
