// Run the real pure renderer functions, with no label in any decision input.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict'),ts=require('typescript'),crypto=require('node:crypto');
const root=path.join(__dirname,'..'),utils=path.join(root,'apps/desktop/renderer/src/shared/utils');
const cache=new Map();
function load(name){assert.match(name,/^[A-Za-z0-9]+$/);if(cache.has(name))return cache.get(name);const source=fs.readFileSync(path.join(utils,name+'.ts'),'utf8');const r=ts.transpileModule(source,{reportDiagnostics:true,compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});assert.equal((r.diagnostics||[]).filter(d=>d.category===ts.DiagnosticCategory.Error).length,0,name);const m={exports:{}};cache.set(name,m.exports);new Function('module','exports','require',r.outputText)(m,m.exports,(specifier)=>{assert.match(specifier,/^\.\/[A-Za-z0-9]+$/);return load(specifier.slice(2))});return m.exports;}
const {r13Decision}=load('r13Decision'),{r15Decision}=load('r15Decision'),{assessWifiProtection}=load('wifiProtection'),{R15_POLICY}=load('r15Policy');
const orig=3.4316514739359705;
const good={security_protocol:'WPA3',authentication_type:'SAE',cipher:'CCMP',is_cached:false},p=assessWifiProtection(good),weak=assessWifiProtection({security_protocol:'OPEN',authentication_type:'OPEN',cipher:'NONE',is_cached:false});
const c={version:'R13.1',quality:'COMPARABLE',scope_complete:true,peer_bssids:0,peer_config_conflicts:0,prior_scans:5,comparable_ap_scans:5,peer_conflict_scans:0,historical_changes:[],technical_comparison:'MATCH',pmf:'REQUIRED',rssi_samples:5,rssi_median_dbm:-60,rssi_mad_db:1,rssi_deviation_db:0,history_hours:24,history_limit:12};
const fixture={model:'0.2.0-candidate',originalThreshold:orig,attentionThreshold:2.5,scope:'R10_DECLARED_NORMAL_VALIDATION_P90'}; // artificial test only, never deployed
const admin=(score)=>({candidate:{analysis:{version:'0.2.0-candidate',feature_profile:'radio_frequency_v1',scientific_approved:false,production_approved:false,eligibility:'ELIGIBLE',thresholds:{one_class_svm:orig},results:{one_class_svm:{score,threshold:orig,state:score>orig?'ANOMALY_INDICATION':'NO_ALERT'}}}}});
const reference={reference:{status:'MATCH',reasons:[]}}, mismatch={reference:{status:'DIFFERENT',reasons:['BSSID_NOT_IN_APPROVED_REFERENCE']}};
function scenarios(){let n=0;function test(name,f){try{f();n++;}catch(e){throw new Error(name+': '+e.message)}}
 test('Unknown is not secure',()=>assert.equal(r15Decision(c,p).state,'UNVERIFIED'));
 test('Original alert retained',()=>assert.equal(r15Decision(c,p,admin(4),fixture).radioState,'ORIGINAL_ALERT'));
 test('Strict attention boundary',()=>assert.equal(r15Decision(c,p,admin(2.5),fixture).state,'UNVERIFIED'));
 test('Attention band',()=>{let v=r15Decision(c,p,admin(3),fixture);assert.equal(v.state,'ATTENTION');assert.equal(v.radioState,'ATTENTION_BAND');assert.equal(v.kind,'RADIO');assert.equal(r13Decision(c,p,admin(3)).state,'UNVERIFIED')});
 test('Not calibrated',()=>assert.equal(r15Decision(c,p,admin(3),{...fixture,attentionThreshold:null}).state,'UNVERIFIED'));
 test('Invalid scope',()=>assert.equal(r15Decision(c,p,admin(3),{...fixture,scope:'unknown'}).state,'UNVERIFIED'));
 test('Invalid upper threshold',()=>assert.equal(r15Decision(c,p,admin(3),{...fixture,attentionThreshold:4}).state,'UNVERIFIED'));
 test('Ineligible quality',()=>assert.equal(r15Decision({...c,quality:'INSUFFICIENT'},weak,admin(4),fixture).state,'INCONCLUSIVE'));
 test('Weak encryption is not imitation',()=>{let v=r15Decision(c,weak);assert.equal(v.state,'ATTENTION');assert.equal(v.kind,'CONFIGURATION')});
 test('Identity plus configuration',()=>assert.equal(r15Decision(c,weak,mismatch).kind,'IDENTITY_AND_CONFIGURATION'));
 test('Identity alone',()=>assert.equal(r15Decision(c,p,mismatch).kind,'IDENTITY'));
 test('Reference cannot erase risk',()=>assert.equal(r15Decision(c,p,{...reference,...admin(3)},fixture).state,'ATTENTION'));
 test('Reference compatibility',()=>assert.equal(r15Decision(c,p,reference).state,'COMPATIBLE'));
 test('History and fingerprint grouped',()=>assert.equal(r15Decision({...c,historical_changes:['CIPHER','PMF'],technical_comparison:'DIFFERENT'},weak).families.length,1));
 test('RSSI and model grouped',()=>{let v=r15Decision({...c,rssi_deviation_db:20},p,admin(3),fixture);assert.equal(v.families.length,1);assert.equal(v.families[0].findings.length,2)});
 test('RSSI alone contextual',()=>assert.equal(r15Decision({...c,rssi_deviation_db:20},p).state,'UNVERIFIED'));
 test('Ordinary multi-AP not threat',()=>assert.equal(r15Decision({...c,peer_bssids:2},p).state,'UNVERIFIED'));
 test('Missing model not treated as normal',()=>assert.equal(r15Decision(c,p).radioState,'UNAVAILABLE'));
 test('Invalid candidate cannot activate extra band',()=>{const a=admin(3);a.candidate.analysis.results.one_class_svm.threshold=2;assert.notEqual(r15Decision(c,p,a,fixture).radioState,'ATTENTION_BAND')});
 return n;
}
const warn=v=>['ATTENTION','INVESTIGATE'].includes(v);
function metrics(rows,positive,pred){let tp=0,tn=0,fp=0,fn=0;for(const r of rows){let a=positive(r),b=pred(r);if(a&&b)tp++;else if(a)fn++;else if(b)fp++;else tn++}const div=(a,b)=>b?a/b:null;return {n:rows.length,tp,tn,fp,fn,recall:div(tp,tp+fn),specificity:div(tn,tn+fp),false_positive_rate:div(fp,tn+fp),precision:div(tp,tp+fp),accuracy:div(tp+tn,rows.length),f1:div(2*tp,2*tp+fp+fn),balanced_accuracy:tp+fn&&tn+fp?(tp/(tp+fn)+tn/(tn+fp))/2:null};}
function replay(input){const out={scope:'EXPLORATORY_REPLAY_OF_R14_RECONSTRUCTED_OBSERVATIONS_NOT_INDEPENDENT_VALIDATION',scientific_approved:false,production_approved:false,training_changed:false,sealed_test_scored:false,policy:R15_POLICY,source_report_sha256:crypto.createHash('sha256').update(input).digest('hex'),datasets:{}};assert.equal(out.source_report_sha256,'42e820d4e73b8c5ed71e08571831cd6cfb01bf9c127892f11571949313327437','R14 original report hash mismatch');const j=JSON.parse(input);
 assert.equal(j.status,'R14_04_OFFLINE_EVALUATION_COMPLETED_NOT_APPROVED');assert.equal(j.threshold,orig);assert.equal(j.model_inventory_sha256,'01e14eeac393f0917e790fb6b8e407890caa802f2ebc58beabbed6b9da0c353e');assert.equal(j.archive_sha256,'09568f63cacfbb3ae5a423fbced2e57699573cc1507c402932031ae918f6675f');assert.equal(j.metadata_sha256,'fb18a5ac1af36a82f4cd5fb4678a6fd117078ffe8954cb8a593fd75c54f2037c');assert.equal(j.scientific_approved,false);assert.equal(j.training_changed,false);assert.equal(j.trusted_reference_available,false);
 for(const [capture,data] of Object.entries(j.datasets)){assert.ok(['EvilTwin','RogueAP'].includes(capture));const windows={};for(const width of ['120','30']){const w=data.windows[width];assert.equal(w.details.length,w.window_ap_observations);
  const rows=w.details.map(r=>{const {context,advertised_configuration,analysis}=r;const prot=assessWifiProtection(advertised_configuration),a={candidate:{analysis}};const baseline=r13Decision(context,prot,a);assert.equal(baseline.state,r.decisions.full_available,'R13 replay mismatch');const v=r15Decision(context,prot,a);return {window:r.window,ap_id:r.ap_id,quality:context.quality,eligibility:analysis.eligibility,window_label:r.window_label,representative_frame_label:r.representative_frame_label,baseline:baseline.state,r15:v.state,kind:v.kind,radioState:v.radioState,families:v.families};});
  const eligible=rows.filter(r=>r.quality==='COMPARABLE'&&r.eligibility==='ELIGIBLE');const primary=eligible.filter(r=>r.window_label!=='MIXED');assert.equal(primary.length,w.paired_primary_n);
  const compare=(cohort,field)=>({R13:metrics(cohort,r=>r[field]!=='Normal',r=>warn(r.baseline)),R15:metrics(cohort,r=>r[field]!=='Normal',r=>warn(r.r15))});
  const states=Object.fromEntries(['ATTENTION','INVESTIGATE','COMPATIBLE','UNVERIFIED','INCONCLUSIVE'].map(s=>[s,rows.filter(r=>r.r15===s).length]));
  windows[width]={observations:rows.length,paired_primary:compare(primary,'window_label'),representative_frame_secondary:compare(eligible,'representative_frame_label'),mixed_excluded:rows.filter(r=>r.window_label==='MIXED').length,attention_band_count:rows.filter(r=>r.radioState==='ATTENTION_BAND').length,new_warnings:rows.filter(r=>!warn(r.baseline)&&warn(r.r15)).length,states,details:rows};
 }out.datasets[capture]=windows;}return out;}
const n=scenarios();console.log('R15_SYNTHETIC_SCENARIOS_OK: '+n);
if(process.argv.length>2){assert.equal(process.argv.length,4,'Usage: node scripts/check_r15.cjs input_R14.json output_R15.json');const data=fs.readFileSync(process.argv[2]);const report=replay(data);report.scenarios_passed=n;fs.writeFileSync(process.argv[3],JSON.stringify(report,null,2)+'\n',{flag:'wx'});console.log('R15_REPLAY_COMPLETED_NOT_APPROVED: '+process.argv[3]);}
