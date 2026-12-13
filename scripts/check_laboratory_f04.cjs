const assert=require('node:assert/strict');
const fs=require('node:fs');
const ts=require('typescript');
const path=require('node:path');
const React=require('react');
const {renderToStaticMarkup}=require('react-dom/server');
for(const ext of ['.ts','.tsx'])require.extensions[ext]=(m,f)=>m._compile(ts.transpileModule(fs.readFileSync(f,'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText,f);
const base=path.join(__dirname,'../apps/desktop');
const {localAdminCapability}=require(path.join(base,'electron/permissions.ts'));
const {DatasetsPage,TrainingPage,EvaluationPage}=require(path.join(base,'renderer/src/modules/laboratory/LaboratoryPages.tsx'));
assert.equal(localAdminCapability('/api/v1/laboratory/jobs'),'science');
const render=Component=>renderToStaticMarkup(React.createElement(Component,{onNavigate:()=>{}}));
for(const [Component,button] of [[DatasetsPage,'Preparar dataset'],[TrainingPage,'Iniciar treinamento'],[EvaluationPage,'Executar etapa selecionada']]){
 const html=render(Component);assert.ok(html.includes(button));assert.ok(html.includes('disabled'));assert.ok(html.includes('Atualizar execuções'));
}
assert.ok(render(TrainingPage).includes('radio_frequency_v1'));
assert.ok(!render(TrainingPage).includes('<option value="contextual_v1"'));
assert.ok(render(EvaluationPage).includes('pin_review.json'));
assert.ok(render(EvaluationPage).includes('Sem evidência'));
console.log('F04: 14 integration presentation and policy assertions passed.');
