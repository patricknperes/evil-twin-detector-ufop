import { InfoModalButton } from '../../ui/design-system/InfoModalButton';
import { WorkspaceTabs, useWorkspaceEnabled } from '../../ui/design-system/workspace';
import { InfoDisclosure } from '../../ui/design-system/overlays';
import { KeyValue } from '../../ui/design-system/patterns';
import { useState } from 'react';
import { R19ResearchPanel } from './R19ResearchPanel';
import { ReferenceManagementPanel } from './ReferenceManagementPanel';
import { ExperimentalModelPanel } from './ExperimentalPanels';
import { Brain, Database, FileCheck2, Cpu, Gauge, LockKeyhole, FlaskConical, ShieldCheck, ArrowUpRight } from 'lucide-react';
import type { TrustedReference } from '@etd/contracts';
import type { ModelState } from '../../../../electron/preload';
import { dateTime, maskedBssid, valueOrDash } from '../../shared/utils/formatters';
import { useResource } from '../../shared/hooks/useResource';
import { RefreshButton, Button } from '../../ui/design-system/actions';
import { StatusBadge } from '../../ui/design-system/feedback';
import { DataTable, type Column } from '../../ui/design-system/tables';
import { MonitoringSection, MonitoringNotice, MonitoringEmpty, MonitoringLoading } from '../../ui/design-system/monitoring';

function ModelDetails({ model }: { model: ModelState }) {
  const fields = [
    ['Motivo', model.reason_code], ['Identificador', model.model_id],
    ['Versão', model.model_version], ['Schema de features', model.feature_schema_version],
    ['SHA-256', model.artifact_sha256],
  ] as const;
  return <>
    <div className="etd-model-summary">
      <div className="etd-model-stat"><Cpu size={22} aria-hidden="true"/><span>Estado</span><StatusBadge tone={model.available ? 'success' : 'neutral'}>{model.available ? 'Disponível' : 'Indisponível'}</StatusBadge></div>
      <div className="etd-model-stat"><Gauge size={22} aria-hidden="true"/><span>Limiar</span><strong className="etd-model-threshold etd-technical">{valueOrDash(model.threshold)}</strong><small>Valor retornado pelo serviço</small></div><div className="etd-model-stat"><LockKeyhole size={22} aria-hidden="true"/><span className="etd-r2304-stat-label">Inferência <InfoDisclosure label="Disponibilidade da inferência">{model.available?'Modelo disponível para inferência. A disponibilidade não confirma a segurança de uma rede.':'Inferência bloqueada até existir um modelo científico aprovado e compatível.'}</InfoDisclosure></span><strong>{model.available?'Habilitada':'Bloqueada'}</strong></div>
    </div>
    <p className="etd-sr-only" role="status">{model.available
      ? 'Modelo disponível para inferência. A disponibilidade não confirma a segurança de uma rede.'
      : 'Inferência bloqueada até existir um modelo científico aprovado e compatível.'}</p>
    <div className="etd-monitor-actions"><InfoModalButton title="Identificação e integridade do artefato" label="Identificação e integridade" icon={<FileCheck2 size={18}/>}>
    <KeyValue fields={fields.map(([label,value])=>({label,value:valueOrDash(value),technical:true}))}/>
    <p className="etd-monitor-hint">O hash identifica o artefato informado pelo serviço; a interface não realiza uma nova verificação criptográfica nem altera o limiar.</p></InfoModalButton></div>
  </>;
}

function referenceColumns(maskBssid: boolean): Column<TrustedReference>[] {
  return [
    {key:'ssid',label:'SSID',render:ref=><span>{valueOrDash(ref.ssid)}</span>},
    {key:'context',label:'Contexto',technical:true,render:ref=><span>{valueOrDash(ref.context_id)}</span>},
    {key:'version',label:'Versão',technical:true,render:ref=>valueOrDash(ref.version)},
    {key:'approved',label:'Aprovação registrada',render:ref=>dateTime(ref.approved_at_utc)},
    {key:'frozen',label:'Revisão congelada',render:ref=>valueOrDash(ref.frozen)},
    {key:'bssids',label:'BSSIDs',technical:true,render:ref=><code>{ref.allowed_bssids.map(value=>maskedBssid(value,maskBssid)).join(', ')||'—'}</code>},
    {key:'security',label:'Segurança',render:ref=>ref.expected_security.join(', ')||'—'},
    {key:'id',label:'Identificador',technical:true,render:ref=><span>{valueOrDash(ref.reference_id)}</span>},
  ];
}

function EvaluationGuidance({onEvaluation}:{onEvaluation?:()=>void}) {
  return <section className="etd-r2303-model-subsection"><div className="etd-page-title-line"><h2 className="etd-card-title">Avaliação e aprovação científica</h2><InfoDisclosure label="Limitações da avaliação científica">Os contratos atuais não disponibilizam métricas de avaliação ou resultados de revisão científica nesta tela. Não é possível concluir o desempenho do modelo apenas pelo seu estado local.</InfoDisclosure></div>
    <div className="etd-r2303-model-row"><span className="etd-r2303-model-icon"><FlaskConical size={20} aria-hidden="true"/></span><div><strong>Ferramentas científicas</strong><p className="etd-caption">Procedimentos de revisão e ativação</p></div>
    <InfoModalButton title="Etapas e ferramentas científicas" label="Ferramentas científicas" iconOnly icon={<ArrowUpRight size={18}/>}>
      <ol className="etd-model-steps">
        <li><strong>Treinamento e calibração</strong><p>Comparação de One-Class SVM e Isolation Forest, com scaler ajustado apenas no treino e limiar calibrado na validação. Depende de manifesto, qualidade, separação de grupos e aprovação externa.</p><code>python scripts/ml_cli.py train --help</code></li>
        <li><strong>Teste normal reservado</strong><p>Executado uma única vez após autorização externa, sem retunar o modelo depois do teste.</p><code>python scripts/ml_cli.py evaluate-normal --help</code></li>
        <li><strong>Avaliação rotulada independente</strong><p>Exige rótulos reais revisados, autorização do laboratório e grupos físicos distintos. As métricas consideram observações elegíveis e registram cobertura; não estimam desempenho em produção.</p><code>python scripts/ml_cli.py evaluate-labeled --help</code></li>
        <li><strong>Compatibilidade e revisão desktop</strong><p>Verificação de scores e decisões congelados, sem ativação, seguida da revisão independente vinculada aos hashes dos resultados. A documentação não comprova paridade no Android.</p><code>python scripts/verify_frozen_desktop_runtime.py --help</code><code>python scripts/prepare_reviewed_desktop_release.py --help</code></li>
        <li><strong>Release e ativação explícita</strong><p>Exige evidências do revisor e pin explícito do manifesto promovido. Use somente arquivos joblib locais e confiáveis; nunca carregue artefatos desconhecidos.</p><code>python scripts/model_release_cli.py --help</code></li>
      </ol>
    </InfoModalButton></div>
    <div className="etd-r2303-model-row"><span className="etd-r2303-model-icon"><ShieldCheck size={20} aria-hidden="true"/></span><div><strong>Governança de referências</strong><p className="etd-caption">Requisitos de referências confiáveis</p></div><InfoModalButton title="Governança de referências confiáveis" iconOnly icon={<ArrowUpRight size={18}/>}><p>A aprovação local deve registrar SSID, BSSIDs legítimos e configurações de segurança conferidos pelo operador, por contexto de interface. A revogação possui registro próprio. A lista histórica antiga não informa a vigência atual das revisões; consulte o painel administrativo de vigência quando disponível.</p><code>python scripts/reference_cli.py --help</code></InfoModalButton></div><div className="etd-r2303-model-row"><span className="etd-r2303-model-icon"><FileCheck2 size={20} aria-hidden="true"/></span><div><strong>Consulta operacional, não avaliação de desempenho</strong><p className="etd-caption">A revisão e a ativação exigem ferramentas científicas autorizadas.</p></div>{onEvaluation&&<Button variant="secondary" onClick={onEvaluation}>Abrir avaliação científica</Button>}</div>
  </section>;
}

export function ModelPage({ refreshSeconds, maskBssid, onEvaluation, administrative = false, embedded = false, tool, refreshRevision = 0 }: { refreshSeconds: number; maskBssid: boolean; onEvaluation?:()=>void; administrative?:boolean; embedded?:boolean; tool?:string; refreshRevision?:number }) {
  const workspace=useWorkspaceEnabled();
  const model = useResource<ModelState>(async () => window.etd.modelState(), [refreshRevision], refreshSeconds);
  const management=administrative ? window.etd.references : undefined;
  const references = useResource<TrustedReference[]>(async () => management ? [] : window.etd.referenceHistory(), [management,refreshRevision], refreshSeconds);
  const [managementRevision,setManagementRevision]=useState(0);
  const reload = () => { model.reload(); if(!management||!workspace)references.reload(); if(!workspace)setManagementRevision(v=>v+1); };
  const m = model.data;
  return <div className="etd-monitor etd-model etd-r2209-model">
    <WorkspaceTabs featured={embedded?undefined:{title:"Modelos",actions:<RefreshButton label={workspace?"Atualizar modelo":"Atualizar"} loading={model.loading} onClick={reload}/>,status:!model.error&&!model.loading&&m?<StatusBadge tone={m.available?"success":"warning"}>{m.available?"Modelo disponível":"Modelo indisponível"}</StatusBadge>:undefined}} label="Modelos" hideNavigation={embedded} controlled={tool} tabs={[{id:'model',label:'Modelo local',content:<div className="etd-r2302-local-stack"><MonitoringSection title="Modelo local ativo">
      {model.loading && <MonitoringLoading message="Consultando modelo…"/>}
      {model.error && <MonitoringNotice kind="error">{model.error}{m && ' — Último estado disponível; atualização não confirmada.'}</MonitoringNotice>}
      {m && <ModelDetails model={m}/>}
      {!m && !model.loading && !model.error && <MonitoringEmpty icon={Brain} description="Nenhum estado foi retornado pelo serviço.">Estado do modelo indisponível.</MonitoringEmpty>}
    <EvaluationGuidance onEvaluation={onEvaluation}/></MonitoringSection></div>},{id:'references',label:'Referências',content:<>{management ? <ReferenceManagementPanel actions={management} maskBssid={maskBssid} refreshSeconds={refreshSeconds} refreshRevision={managementRevision+refreshRevision} hideRefresh={embedded}/> : <MonitoringSection title="Referências locais registradas">
      {references.loading && <MonitoringLoading message="Consultando referências…"/>}
      {references.error && <MonitoringNotice kind="error">{references.error}{references.data && ' — Última lista disponível; atualização não confirmada.'}</MonitoringNotice>}
      {references.data && <>
        <p className="etd-monitor-hint">{references.data.length} registro(s) retornado(s) pelo serviço (até 30), não o total da base.</p>
        <DataTable toolbar rows={references.data} columns={referenceColumns(maskBssid)} rowKey={ref=>ref.reference_id} label="Referências locais registradas" empty={<MonitoringEmpty icon={Database} illustration="search" description="O serviço não retornou referências para esta consulta.">Nenhuma referência confiável registrada.</MonitoringEmpty>}/>
      </>}
      <p className="etd-monitor-hint">O registro histórico, inclusive uma revisão congelada, não implica que a referência continue ativa. A vigência depende dos eventos de aprovação e revogação no serviço.</p>
    </MonitoringSection>}</>},...(administrative&&window.etd.experimental?[{id:'experimental',label:'Experimental',content:<ExperimentalModelPanel refreshRevision={refreshRevision}/>}]:[]),...(administrative?[{id:'research',label:'Pesquisa',content:<R19ResearchPanel/>}]:[])]}/>
  </div>;
}
