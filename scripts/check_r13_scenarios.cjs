// Synthetic functional scenarios. Runs the actual renderer decision function;
// no scientific inputs, fitting, scoring, or claims of sensitivity/specificity.
const assert=require('node:assert/strict');
const fs=require('node:fs');const path=require('node:path');const ts=require('typescript');
function load(relative){
 const source=fs.readFileSync(path.join(__dirname,'..',relative),'utf8');
 const result=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}});
 const module={exports:{}};new Function('module','exports',result.outputText)(module,module.exports);return module.exports;
}
const {r13Decision}=load('apps/desktop/renderer/src/shared/utils/r13Decision.ts');
const {assessWifiProtection}=load('apps/desktop/renderer/src/shared/utils/wifiProtection.ts');
const context={version:'R13.1',quality:'COMPARABLE',scope_complete:true,peer_bssids:0,peer_config_conflicts:0,prior_scans:5,comparable_ap_scans:5,peer_conflict_scans:0,historical_changes:[],technical_comparison:'MATCH',pmf:'CAPABLE',rssi_samples:5,rssi_median_dbm:-60,rssi_mad_db:1,rssi_deviation_db:20,history_hours:24,history_limit:12};
const protectedWifi={security_protocol:'WPA2',authentication_type:'PSK',cipher:'CCMP',is_cached:false};
const openWifi={security_protocol:'OPEN',authentication_type:'OPEN',cipher:'NONE',is_cached:false};
const matching={reference:{status:'MATCH',reasons:[]},reference_persistence:{complete:true,prior_comparable:5,prior_divergent:0},candidate:null};
const divergent={reference:{status:'DIFFERENT',reasons:['BSSID_NOT_IN_APPROVED_REFERENCE']},reference_persistence:{complete:true,prior_comparable:5,prior_divergent:2},candidate:null};
const anomalous={candidate:{analysis:{eligibility:'ELIGIBLE',results:{one_class_svm:{state:'ANOMALY_INDICATION'}}}}};
const rows=[
 ['unknown',{},protectedWifi,undefined,'UNVERIFIED'],
 ['legitimate_multi_ap_possible',{peer_bssids:2},protectedWifi,undefined,'UNVERIFIED'],
 ['weak_open',{},openWifi,undefined,'ATTENTION'],
 ['cache_or_quality_bad',{quality:'INSUFFICIENT'},protectedWifi,divergent,'INCONCLUSIVE'],
 ['same_reference',{},protectedWifi,matching,'COMPATIBLE'],
 ['revoked_or_missing_reference',{},protectedWifi,undefined,'UNVERIFIED'],
 ['reference_divergence',{},protectedWifi,divergent,'INVESTIGATE'],
 ['one_peer_config_conflict',{peer_bssids:1,peer_config_conflicts:1,peer_conflict_scans:1},protectedWifi,undefined,'ATTENTION'],
 ['repeated_peer_config_conflict',{peer_bssids:1,peer_config_conflicts:1,peer_conflict_scans:3},protectedWifi,undefined,'INVESTIGATE'],
 ['combined_conflicts',{peer_bssids:1,peer_config_conflicts:1,peer_conflict_scans:3},protectedWifi,divergent,'INVESTIGATE'],
 ['historical_config_change',{historical_changes:['CIPHER']},protectedWifi,matching,'ATTENTION'],
 ['rssi_difference_only',{},protectedWifi,undefined,'UNVERIFIED'],
 ['experimental_indication',{},protectedWifi,anomalous,'ATTENTION'],
 ['partial_context',{scope_complete:false},protectedWifi,matching,'INCONCLUSIVE'],
];
const scenarios=rows.map(([scenario,override,configuration,admin,expected])=>{
 const evidence={...context,...override};const protection=assessWifiProtection(configuration);const full=r13Decision(evidence,protection,admin);
 assert.equal(full.state,expected,scenario);
 // Descriptive functional ablation: progressively expose evidence to the same decision rule.
 const neutral={...context,peer_bssids:0,peer_config_conflicts:0,peer_conflict_scans:0,historical_changes:[],technical_comparison:'UNAVAILABLE',scope_complete:evidence.scope_complete,quality:evidence.quality};
 const unknownProtection=assessWifiProtection({security_protocol:null,authentication_type:null,cipher:null,is_cached:false});
 const refOnly=admin?{reference:admin.reference,reference_persistence:admin.reference_persistence}:undefined;
 const candidateOnly=admin?{candidate:admin.candidate}:undefined;
 return {scenario,expected,actual:full.state,label:full.label,passed:true,
  ablation_functional_only:{svm_only:r13Decision(neutral,unknownProtection,candidateOnly).state,
   reference_only:r13Decision(neutral,unknownProtection,refOnly).state,
   reference_protection:r13Decision(neutral,protection,refOnly).state,
   reference_protection_history:r13Decision(evidence,protection,refOnly).state,full:full.state}};
});
const report={scope:'ARTIFICIAL_FUNCTIONAL_SCENARIOS_NOT_ATTACK_VALIDATION',engine_version:'R13.1',scientific_approved:false,production_approved:false,scenarios};
if(process.argv[2]) fs.writeFileSync(process.argv[2],JSON.stringify(report,null,2)+'\n',{flag:'wx'});
console.log(`R13: ${scenarios.length} synthetic functional scenarios passed.`);
