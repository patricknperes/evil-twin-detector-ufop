// Policy and real component rendering; does not call the backend or run a scientific experiment.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const React = require('react');
const {renderToStaticMarkup} = require('react-dom/server');
const root = path.join(__dirname,'../apps/desktop/renderer/src');
for (const ext of ['.ts','.tsx']) require.extensions[ext] = (module, filename) => {
  const result=ts.transpileModule(fs.readFileSync(filename,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}});
  module._compile(result.outputText,filename);
};
const {visibleRoutes,accessFor}=require(path.join(root,'app/routes.ts'));
const {DatasetsPage,TrainingPage,EvaluationPage}=require(path.join(root,'modules/laboratory/LaboratoryPages.tsx'));
const {ObservabilityPage}=require(path.join(root,'modules/observability/ObservabilityPage.tsx'));
const lab=['science','datasets','training','evaluation','model','metrics','imports'];
const admin={role:'MASTER_ADMIN',aal:'aal2',mfa_required:false};
let count=0;
function check(condition,label){assert.ok(condition,label);count++;}
const ids=(mode,me)=>visibleRoutes(mode,me).map(x=>x.id);
for(const [mode,me] of [['AUTHENTICATED',{role:'USER',aal:'aal2'}],['AUTHENTICATED',{...admin,aal:'aal1'}],['AUTHENTICATED',null],['OFFLINE_LIMITED',admin],['SIGNED_OUT',admin]]){
  check(!ids(mode,me).some(id=>lab.includes(id)),`${mode}/${me?.role}/${me?.aal} no laboratory`);
}
check(lab.every(id=>ids('AUTHENTICATED',admin).includes(id)),'Authorized laboratory');
check(visibleRoutes('AUTHENTICATED',admin).filter(x=>lab.includes(x.id)).map(x=>x.id).join()===lab.join(),'Laboratory order');
check(visibleRoutes('AUTHENTICATED',admin).find(x=>x.id==='observability').label==='Alertas','Alerts stay operational');
check(accessFor('AUTHENTICATED',{...admin,aal:'aal1'}).admin&&!accessFor('AUTHENTICATED',{...admin,aal:'aal1'}).privileged,'MFA enrollment access preserved');
const render=(Component,props={})=>renderToStaticMarkup(React.createElement(Component,props));
const d=render(DatasetsPage,{onNavigate:()=>{}}),t=render(TrainingPage,{onNavigate:()=>{}}),e=render(EvaluationPage,{onNavigate:()=>{}});
check(d.includes('Abrir coleta científica')&&d.includes('Abrir importações'),'Existing tools linked');
check(d.includes('Preparar dataset'),'Dataset preparation available');
check(t.includes('One-Class SVM')&&t.includes('Isolation Forest'),'Existing candidates');
check(t.includes('Iniciar treinamento')&&t.includes('disabled'),'Execution disabled until authorized snapshot');
check(t.includes('0,05')&&t.includes('não é uma medida de desempenho observado'),'Default target not result');
check(e.includes('ROC-AUC')&&e.includes('Sem evidência'),'No invented metrics');
check(e.includes('Abrir métricas e relatórios')&&e.includes('Abrir modelos'),'Real navigation targets');
const alert=render(ObservabilityPage,{administrative:true,view:'alerts',refreshSeconds:120});
check(alert.includes('Alertas de anomalia')&&!alert.includes('Indicadores locais')&&!alert.includes('Exportar relatório'),'Admin alerts separated');
const operational=render(ObservabilityPage,{administrative:true,view:'metrics',refreshSeconds:120});
check(operational.includes('Indicadores locais')&&operational.includes('Exportar relatório')&&!operational.includes('Alertas de anomalia'),'Operational metrics separated');
const denied=render(ObservabilityPage,{administrative:false,view:'metrics',refreshSeconds:120});
check(!denied.includes('Exportar relatório')&&!denied.includes('Indicadores locais'),'Non-admin metrics view fails closed');
console.log(`F03: ${count} laboratory assertions passed.`);
