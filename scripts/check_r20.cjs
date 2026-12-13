// Pure, artificial presentation scenarios; never score protected records.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript');
const utils=path.join(__dirname,'../apps/desktop/renderer/src/shared/utils'),cache=new Map();
function load(n){assert.ok(['r13Decision','r15Decision','r15Policy','wifiProtection','r20Presentation'].includes(n));if(cache.has(n))return cache.get(n);const r=ts.transpileModule(fs.readFileSync(path.join(utils,n+'.ts'),'utf8'),{reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});assert.equal(r.diagnostics.filter(d=>d.category===ts.DiagnosticCategory.Error).length,0);const m={exports:{}};cache.set(n,m.exports);new Function('module','exports','require',r.outputText)(m,m.exports,s=>load(s.slice(2)));return m.exports;}
const {r15Decision}=load('r15Decision'),{assessWifiProtection}=load('wifiProtection'),{presentR20,presentRadio}=load('r20Presentation');
const c={version:'R13.1',quality:'COMPARABLE',scope_complete:true,peer_bssids:0,peer_config_conflicts:0,prior_scans:5,comparable_ap_scans:5,peer_conflict_scans:0,historical_changes:[],technical_comparison:'MATCH',pmf:'REQUIRED',rssi_samples:5,rssi_median_dbm:-60,rssi_mad_db:1,rssi_deviation_db:0,history_hours:24,history_limit:12};
const protectedWifi=assessWifiProtection({security_protocol:'WPA2',authentication_type:'PSK',cipher:'CCMP',is_cached:false});
const weak=assessWifiProtection({security_protocol:'OPEN',authentication_type:'OPEN',cipher:'NONE',is_cached:false});
const match={reference:{status:'MATCH',reasons:[]}},different={reference:{status:'DIFFERENT',reasons:['BSSID_NOT_IN_APPROVED_REFERENCE']}},threshold=3.4316514739359705;
const svm=(score)=>({candidate:{analysis:{version:'0.2.0-candidate',feature_profile:'radio_frequency_v1',scientific_approved:false,production_approved:false,eligibility:'ELIGIBLE',thresholds:{one_class_svm:threshold},results:{one_class_svm:{score,threshold,state:score>threshold?'ANOMALY_INDICATION':'NO_ALERT'}}}}});
const policy={model:'0.2.0-candidate',originalThreshold:threshold,attentionThreshold:3.431233234780165,scope:'R10_DECLARED_NORMAL_VALIDATION_P90'};
let n=0;function test(name,fn){try{fn();n++;}catch(e){throw Error(name+': '+e.message)}}
function expectTitle(v,state,title){const before=JSON.stringify(v);assert.equal(v.state,state);assert.equal(presentR20(v).title,title);assert.equal(JSON.stringify(v),before);}
test('matching reference',()=>expectTitle(r15Decision(c,protectedWifi,match,policy),'COMPATIBLE','Possível rede legítima'));
test('no reference',()=>expectTitle(r15Decision(c,protectedWifi,undefined,policy),'UNVERIFIED','Rede não verificada'));
test('incomplete scope',()=>expectTitle(r15Decision({...c,scope_complete:false},protectedWifi,match,policy),'INCONCLUSIVE','Análise inconclusiva'));
test('insufficient quality',()=>expectTitle(r15Decision({...c,quality:'INSUFFICIENT'},protectedWifi,different,policy),'INCONCLUSIVE','Análise inconclusiva'));
test('identity and configuration',()=>expectTitle(r15Decision({...c,historical_changes:['CIPHER']},protectedWifi,different,policy),'INVESTIGATE','Possível Evil Twin'));
test('identity alone',()=>expectTitle(r15Decision(c,protectedWifi,different,policy),'INVESTIGATE','Divergências — investigar'));
test('configuration alone',()=>expectTitle(r15Decision(c,weak,undefined,policy),'ATTENTION','Indícios de risco'));
test('same SSID peers',()=>expectTitle(r15Decision({...c,peer_bssids:2},protectedWifi,undefined,policy),'UNVERIFIED','Rede não verificada'));
test('SVM alone',()=>expectTitle(r15Decision(c,protectedWifi,svm(4),policy),'ATTENTION','Indícios de risco'));
test('SVM attention band',()=>expectTitle(r15Decision(c,protectedWifi,{...match,...svm(3.4314)},policy),'ATTENTION','Indícios de risco'));
test('missing SVM not favorable model',()=>assert.equal(presentRadio(r15Decision(c,protectedWifi,match,policy)),'Sem resultado estatístico verificável'));
test('valid SVM below threshold',()=>assert.equal(presentRadio(r15Decision(c,protectedWifi,{...match,...svm(-.11)},policy)),'Sem indício nos limiares avaliados'));
test('SVM invalid provenance',()=>{const a=svm(-.11);a.candidate.analysis.version='wrong';assert.equal(presentRadio(r15Decision(c,protectedWifi,{...match,...a},policy)),'Sem resultado estatístico verificável')});
test('recurring config without identity',()=>expectTitle(r15Decision({...c,peer_config_conflicts:1,peer_conflict_scans:3},protectedWifi,undefined,policy),'INVESTIGATE','Divergências — investigar'));
console.log('R20_PRESENTATION_SCENARIOS_OK: '+n);
