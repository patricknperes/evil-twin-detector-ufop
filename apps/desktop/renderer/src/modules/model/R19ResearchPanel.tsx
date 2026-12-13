import { InfoDisclosure } from '../../ui/design-system/overlays';
import { Brain, Database, Radio, AlertTriangle } from 'lucide-react';
import { InfoModalButton } from '../../ui/design-system/InfoModalButton';
import { EmptyState, MetricCard } from '../../ui/design-system/surfaces';
import { useState } from 'react';
import { Button } from '../../ui/design-system/actions';
import { MonitoringNotice, MonitoringSection } from '../../ui/design-system/monitoring';
import { getBundle, replayR12, R19_SCOPE, hasResearchBundle, RESEARCH_BUNDLE_UNAVAILABLE, type Counts } from '../../shared/utils/r19Research';

const percent=(a:number,b:number)=>b?`${(100*a/b).toFixed(2).replace('.',',')}%`:'Não estimável';
function MetricSummary({c}:{c:Counts}){
  return <div className="etd-r2302-research-metrics"><div className="etd-r2302-summary-grid"><MetricCard label="Acurácia" value={percent(c.tp+c.tn,c.n)}/><MetricCard label="Precisão" value={percent(c.tp,c.tp+c.fp)}/><MetricCard label="Sensibilidade" value={percent(c.tp,c.tp+c.fn)}/><MetricCard label="F1-score" value={percent(2*c.tp,2*c.tp+c.fp+c.fn)}/></div><div className="etd-lab23-matrix"><h4>Matriz de confusão</h4><table aria-label="Matriz de confusão da reprodução"><thead><tr><th>Real / prevista</th><th>Normal</th><th>Ataque</th></tr></thead><tbody><tr><th>Normal</th><td>{c.tn} (VN)</td><td>{c.fp} (FP)</td></tr><tr><th>Ataque</th><td>{c.fn} (FN)</td><td>{c.tp} (VP)</td></tr></tbody></table></div><dl className="etd-monitor-details">
    <dt>Sensibilidade</dt><dd>{percent(c.tp,c.tp+c.fn)} ({c.tp}/{c.tp+c.fn})</dd>
    <dt>Especificidade</dt><dd>{percent(c.tn,c.tn+c.fp)} ({c.tn}/{c.tn+c.fp})</dd>
    <dt>Acurácia</dt><dd>{percent(c.tp+c.tn,c.n)}</dd>
    <dt>Falsos positivos</dt><dd>{c.fp}</dd>
    <dt>Falsos negativos</dt><dd>{c.fn}</dd>
  </dl></div>;
}
export function R19ResearchPanel(){
  const [result,setResult]=useState<ReturnType<typeof replayR12>|null>(null);
  const [error,setError]=useState('');
  function run(){setError('');setResult(null);try{setResult(replayR12());}catch{setError('Reprodução não confirmada; confira a integridade do pacote. Nenhum resultado será apresentado.');}}
  if(!hasResearchBundle())return <MonitoringSection title="Avaliação offline com dados reais"><MonitoringNotice kind="info">{RESEARCH_BUNDLE_UNAVAILABLE}</MonitoringNotice><p>{R19_SCOPE}</p></MonitoringSection>;
  return <div className="etd-r2302-local-stack"><MonitoringSection title="Avaliação offline com dados reais" actions={<><InfoDisclosure label="Limitações da pesquisa">{R19_SCOPE} Reprodução retrospectiva do conjunto de dados publicado, DOI 10.3390/fi18100539. Não há ataque, conexão ou nova captura durante esta demonstração.</InfoDisclosure><InfoModalButton title="Metodologia da pesquisa" label="Metodologia"><p>A Random Forest congelada calcula novamente os atributos relativos ao sinal e os escores a partir das medições originais. Os rótulos são usados apenas para comparar resultados.</p></InfoModalButton></>}>
    <div className="etd-r2303-experiment-scope"><AlertTriangle size={16} aria-hidden="true"/> Avaliação offline — modelo experimental, sem aprovação científica.</div>
    <div className="etd-model-summary"><div className="etd-model-stat"><Brain size={22}/><span>Algoritmo</span><strong>Random Forest</strong></div><div className="etd-model-stat"><Database size={22}/><span>Medições na partição final</span><strong>2.900</strong></div><div className="etd-model-stat"><Radio size={22}/><span>Sensores do mesmo experimento</span><strong>4</strong></div></div><div className="etd-r2302-research-actions">
    <Button type="button" onClick={run}>Reproduzir avaliação offline</Button></div>
    <section className="etd-r2303-model-subsection etd-r2303-research-results"><div className="etd-page-title-line"><h2 className="etd-card-title">Resultados da reprodução</h2><InfoDisclosure label="Limitações dos resultados">O desempenho nesse experimento não comprova identidade de um AP nem a eficácia em redes reais desconhecidas. A análise experimental por SVM e o parecer da rede não são substituídos.</InfoDisclosure></div>
    {error&&<MonitoringNotice kind="error">{error}</MonitoringNotice>}
    {!result&&!error&&<EmptyState illustration="experimental" title="Nenhum resultado exibido" description="Execute a reprodução para consultar os resultados disponíveis."/>}
    {result&&<div aria-live="polite" className="grid gap-3">
      <MonitoringNotice kind="success">Reprodução numérica confirmada: os quatro resultados conferem com o relatório de referência congelado.</MonitoringNotice>
      <h3>Random Forest — por medição</h3><MetricSummary c={result.actual.reading}/>
      <h3>Por período — três avisos consecutivos (exploratório pós-hoc)</h3><MetricSummary c={result.actual.consecutive3_period}/>
      <p>Períodos positivos sinalizados: {result.actual.consecutive3_period.tp}/24. Períodos normais com avisos: {result.actual.consecutive3_period.fp}/24. Essa regra foi analisada após os primeiros resultados, não validada de forma independente.</p>
      <InfoModalButton title="Resultados dos 48 períodos (rótulos do dataset)"><div className="grid gap-1">{result.periods.map(p=><div key={p.period}><strong>Período {p.period} — {p.y?'Ataque no experimento':'Normal no experimento'}</strong>: {p.alerts}/{p.n} medições sinalizadas; {p.confirmed} com confirmação consecutiva.</div>)}</div></InfoModalButton>
      <h3>Limites de transferência</h3><p>Conjunto de avaliação externa: Evil Twin, {getBundle().transferR14.EvilTwin.positive_eligible}/{getBundle().transferR14.EvilTwin.positive_total} representantes positivos elegíveis; Rogue AP, {getBundle().transferR14.RogueAP.positive_flagged}/{getBundle().transferR14.RogueAP.positive_eligible} positivos elegíveis sinalizados. Ausência de referência não significa classificação negativa.</p>
      <p>Coletas locais declaradas normais: {getBundle().local.train_development.warnings}/{getBundle().local.train_development.eligible} avisos no desenvolvimento e {getBundle().local.validation_development.warnings}/{getBundle().local.validation_development.eligible} na validação; cobertura de apenas {getBundle().local.validation_development.eligible}/{getBundle().local.validation_development.source} na validação.</p>
      <InfoModalButton title="Proveniência"><p className="break-all">Modelo SHA-256: {getBundle().modelSha256}</p><p className="break-all">Dataset SHA-256: {getBundle().dataSha256}</p><p className="break-all">Relatório SHA-256: {getBundle().reportSha256}</p></InfoModalButton>
    </div>}
  </section></MonitoringSection></div>;
}
