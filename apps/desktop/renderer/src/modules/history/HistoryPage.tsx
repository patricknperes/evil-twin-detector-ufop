import { Tabs } from '../../ui/design-system/navigation';
import { ExperimentalHistory } from '../model/ExperimentalHistory';
import { DetailWorkspace, useWorkspaceEnabled, useRememberedState } from '../../ui/design-system/workspace';
import { DatePicker } from '../../ui/design-system/patterns';
import { DetailsPanel } from '../../ui/design-system/overlays';
import { FilterDialog, filterCount, useFilters } from '../../ui/design-system/filters';
import { RefreshButton, Button, BackIconButton } from "../../ui/design-system/actions";
import { Select, SearchInput } from "../../ui/design-system/fields";
import { DataTable, Pagination, TableToolbar, TableSearch } from "../../ui/design-system/tables";
import {
  MonitoringHeader as PageHeader,
  MonitoringSection as Section,
  MonitoringNotice as Notice,
  MonitoringEmpty as Empty,
  MonitoringLoading as LoadingState,
} from "../../ui/design-system/monitoring";
import { useResource } from "../../shared/hooks/useResource";
import { PAGE_SIZE } from "../../shared/constants/pagination";
import {
  analysisGuidance,
  observableReasons,
} from "../../shared/utils/publicMonitoring";
import {
  dateTime,
  valueOrDash,
  formatDurationMs,
} from "../../shared/utils/formatters";
import { StateTag } from "../../ui/components/StateTag/StateTag";
import { History } from "lucide-react";
import {
  analysisRows,
  analysisColumns,
  historicalScanRows,
  historicalScanColumns,
} from "./historyColumns";
import { useMemo, useState, type FormEvent } from "react";
import type {
  DetectionResult,
  ScanSession,
  AnalysisEvidence,
} from "@etd/contracts";
import type {
  AnalysisFilters,
  FilterBase,
  Page,
  WifiInterface,
} from "../../../../electron/preload";
type HistoryKind = "scans" | "analyses";
type Filters = {
  query: string;
  status: string;
  date_from: string;
  date_to: string;
};
const blank: Filters = { query: "", status: "", date_from: "", date_to: "" };

function AnalysisDetail({
  analysisId,
  onClose,
  openNetwork,
  administrative,
}: {
  administrative: boolean;
  analysisId: string;
  onClose: () => void;
  openNetwork: (id: string) => void;
}) {
  const detail = useResource<DetectionResult>(
    () => window.etd.analysisDetails({ analysis_id: analysisId }),
    [analysisId],
    30,
  );
  const evidence = useResource<AnalysisEvidence | null>(
    () =>
      administrative
        ? window.etd.analysisEvidence({ analysis_id: analysisId })
        : Promise.resolve(null),
    [analysisId, administrative],
    30,
  );
  return (
    <Section title="Detalhes da análise" actions={<BackIconButton label="Voltar ao histórico" onClick={onClose}/>}>
      {detail.loading && <LoadingState message="Carregando análise…" />}
      {detail.error && <Notice kind="error">{detail.error}</Notice>}
      {detail.data && (
        <>
          <dl className="etd-monitor-details">
            <dt>Horário</dt>
            <dd>{dateTime(detail.data.analyzed_at_utc)}</dd>
            <dt>Estado</dt>
            <dd>
              <StateTag
                status={detail.data.status}
                publicView={!administrative}
                evidenceCodes={detail.data.evidence_codes}
              />
            </dd>
            {administrative && (
              <>
                <dt>Elegibilidade</dt>
                <dd>{detail.data.eligibility}</dd>
                <dt>Escore</dt>
                <dd>{valueOrDash(detail.data.anomaly_score)}</dd>
                <dt>Limiar</dt>
                <dd>{valueOrDash(detail.data.threshold)}</dd>
                <dt>Modelo</dt>
                <dd>
                  {valueOrDash(detail.data.model_id)} /{" "}
                  {valueOrDash(detail.data.model_version)}
                </dd>
                <dt>SHA-256</dt>
                <dd className="break-word">
                  {valueOrDash(detail.data.artifact_sha256)}
                </dd>
                <dt>Origem</dt>
                <dd>{detail.data.origin}</dd>
                <dt>Referência</dt>
                <dd>{valueOrDash(detail.data.reference_id)}</dd>
                <dt>Tempo total da análise (ms)</dt>
                <dd>{formatDurationMs(detail.data.processing_ms)}</dd>
                <dt>Extração de características (ms)</dt>
                <dd>{formatDurationMs(evidence.data?.feature_duration_ms)}</dd>
                <dt>Inferência do modelo (ms)</dt>
                <dd>
                  {formatDurationMs(evidence.data?.inference_duration_ms)}
                </dd>
                <dt>Evidências</dt>
                <dd>
                  {evidence.data?.evidence.length
                    ? evidence.data.evidence
                        .map((item) => `${item.title}: ${item.detail}`)
                        .join(" | ")
                    : detail.data.evidence_codes.join(", ") || "Nenhuma"}
                </dd>
                <dt>Características</dt>
                <dd>
                  {Object.entries(detail.data.feature_values)
                    .map(([k, v]) => `${k}: ${valueOrDash(v)}`)
                    .join("; ") || "Nenhuma"}
                </dd>
              </>
            )}
          </dl>
          {evidence.error && (
            <p className="etd-monitor-hint">
              Descrições detalhadas das evidências indisponíveis.
            </p>
          )}
          <p>
            {administrative
              ? detail.data.explanation
              : analysisGuidance(
                  detail.data.status,
                  detail.data.evidence_codes,
                )}
          </p>
          {!administrative &&
            observableReasons(detail.data.evidence_codes).map((reason) => (
              <p key={reason}>{reason}</p>
            ))}
          <Button
            variant="secondary"
            onClick={() => openNetwork(detail.data!.observation_id)}
          >
            Ver rede associada
          </Button>
          <p className="etd-monitor-hint">
            Uma anomalia não confirma um ataque Evil Twin.
          </p>
        </>
      )}
    </Section>
  );
}

export function HistoryPage({
  refreshSeconds,
  openNetwork,
  openScan,
  administrative = false,
}: {
  administrative?: boolean;
  refreshSeconds: number;
  openNetwork: (id: string) => void;
  openScan: (id: string) => void;
}) {
  const workspace=useWorkspaceEnabled();
  const [kind, setKind] = useRememberedState<HistoryKind>('history-kind','analyses');
  const [experimentalOpen,setExperimentalOpen]=useRememberedState('experimental-tab',false);
  const [experimentalRefresh,setExperimentalRefresh]=useState(0);
  const [experimentalLoading,setExperimentalLoading]=useState(false);
  const hasExperimental=workspace&&typeof window.etd.experimental?.history==='function';
  const {draft,setDraft,applied,setApplied} = useFilters<Filters>(blank,'history-filters');
  const [offset, setOffset] = useRememberedState('offset',0);
  const [openAnalysis, setOpenAnalysis] = useRememberedState<string | null>('selected-analysis',null,'entry');
  const result = useResource<
    | { kind: "analyses"; page: Page<DetectionResult> }
    | { kind: "scans"; page: Page<ScanSession> }
  >(
    async () => {
      const params: FilterBase = { limit: PAGE_SIZE, offset };
      if (applied.status) params.status = applied.status;
      if (applied.date_from) params.date_from = applied.date_from;
      if (applied.date_to) params.date_to = applied.date_to;
      if (kind === "analyses") {
        const analysisParams: AnalysisFilters = { ...params };
        if (applied.query) analysisParams.query = applied.query;
        return {
          kind: "analyses",
          page: await window.etd.uiAnalyses(analysisParams),
        };
      }
      return { kind: "scans", page: await window.etd.uiScans({...params,...(applied.query.trim()?{query:applied.query.trim()}:{})}) };
    },
    [kind, applied, offset],
    refreshSeconds,
  );
  const adapters = useResource<WifiInterface[]>(
    async () => {
      if (!administrative || kind !== "scans") {
        return [];
      }

      return window.etd.wifiInterfaces();
    },
    [administrative, kind],
    refreshSeconds,
  );

  const reload = () => {
    result.reload();

    if (administrative && kind === "scans") {
      adapters.reload();
    }
  };
  function setView(next: HistoryKind) {
    setKind(next);
    setDraft(blank);
    setApplied(blank);
    setOffset(0);
    setOpenAnalysis(null);
  }
  function apply(event: FormEvent) {
    event.preventDefault();
    setOffset(0);
    setApplied({ ...draft,query:workspace?applied.query:draft.query });
  }
  const aColumns = useMemo(
    () => analysisColumns(setOpenAnalysis, administrative),
    [administrative],
  );
  const sColumns = useMemo(
    () => historicalScanColumns(openScan, administrative),
    [openScan, administrative],
  );
  const page = result.data?.kind === kind ? result.data : null;
  const tableFilters=<FilterDialog count={filterCount(workspace?{...applied,query:""}:applied)} onResetDraft={()=>setDraft(applied)} onApply={apply} onClearDraft={()=>setDraft(workspace?{...blank,query:applied.query}:blank)} onClearApplied={()=>{setDraft(blank);setApplied(blank);setOffset(0);}}>
          {!workspace && kind === "analyses" && (
            <SearchInput
              label={
                administrative
                  ? "SSID ou BSSID"
                  : "Nome da rede ou identificador"
              }
              maxLength={128}
              value={draft.query}
              onChange={(e) =>
                setDraft((d) => ({ ...d, query: e.target.value }))
              }
            />
          )}
          <Select
            label="Estado"
            value={draft.status}
            onChange={(e) =>
              setDraft((d) => ({ ...d, status: e.target.value }))
            }
          >
            <option value="">Todos</option>
            {kind === "analyses" ? (
              <>
                <option value="SEM_ANOMALIA">Sem anomalia</option>
                <option value="SUSPEITA">Suspeita</option>
                <option value="CONTEXTO_INSUFICIENTE">Inconclusivo</option>
                <option value="ERRO">Erro</option>
              </>
            ) : (
              <>
                <option value="COMPLETED">Concluídas</option>
                <option value="FAILED">Falhas</option>
                <option value="RUNNING">Em andamento</option>
                <option value="PENDING">Pendentes</option>
                <option value="CANCELLED">Canceladas</option>
              </>
            )}
          </Select>
          <DatePicker
            label="Desde (UTC)"
            
            value={draft.date_from}
            max={draft.date_to || undefined}
            onChange={(e) =>
              setDraft((d) => ({ ...d, date_from: e.target.value }))
            }
          />
          <DatePicker
            label="Até (UTC)"
            
            value={draft.date_to}
            min={draft.date_from || undefined}
            onChange={(e) =>
              setDraft((d) => ({ ...d, date_to: e.target.value }))
            }
          />
      </FilterDialog>;

  const tableActions=<>{workspace&&<TableSearch label={kind==="scans"?"Pesquisar varreduras por origem, estado ou data UTC":administrative?"SSID ou BSSID":"Nome da rede ou identificador"} placeholder={kind==="scans"?"Origem, estado ou data UTC...":"Pesquisar análises..."} value={applied.query} onSearch={query=>{setOffset(0);setApplied(old=>({...old,query}));}}/>}{tableFilters}</>;
  const records=<section className="etd-r2211-list">
        {(result.loading || (!page && !result.error)) && <LoadingState message="Consultando histórico…"/>}
        {result.error && <Notice kind="error">{result.error}</Notice>}
        {!result.error && page?.kind === 'analyses' ? <DataTable serverPage pagination={<Pagination total={page.page.total} offset={offset} limit={PAGE_SIZE} onChange={setOffset}/>} toolbar toolbarContent={tableActions} total={page.page.total} rowKey={row=>row.id} label="Análises registradas" rows={analysisRows(page.page.items)} columns={aColumns} loading={result.loading} empty={<Empty icon={History} illustration={filterCount(applied)>0?"search":"history"}>Nenhum registro para os filtros.</Empty>}/> : !result.error && page?.kind === 'scans' ? <DataTable serverPage pagination={<Pagination total={page.page.total} offset={offset} limit={PAGE_SIZE} onChange={setOffset}/>} toolbar toolbarContent={tableActions} total={page.page.total} rowKey={row=>row.id} label="Varreduras registradas" rows={historicalScanRows(page.page.items,administrative?(adapters.data??[]):[])} columns={sColumns} loading={result.loading} empty={<Empty icon={History} illustration={filterCount(applied)>0?"search":"history"}>Nenhum registro para os filtros.</Empty>}/> : <TableToolbar actions={tableActions}/>}

  </section>;
  function selectHistory(id:string){
    if(id==='experimental'&&hasExperimental){setExperimentalOpen(true);return;}
    if(id!=='analyses'&&id!=='scans')return;
    setExperimentalOpen(false);
    if(id!==kind)setView(id);
  }
  const historyHeader={title:"Histórico",actions:<RefreshButton label="Atualizar" loading={experimentalOpen?experimentalLoading:result.loading} onClick={()=>experimentalOpen?setExperimentalRefresh(v=>v+1):reload()}/>,information:"Datas exibidas no horário local. Os filtros de data usam UTC. Resultados experimentais não confirmam ataques."};
  const listContent=<>{!workspace&&<PageHeader {...historyHeader}/>}
    {workspace?<Tabs featured={{...historyHeader,metrics:!experimentalOpen&&!result.error&&!result.loading&&page?[{label:kind==='analyses'?'Análises na consulta':'Varreduras na consulta',value:page.page.total.toLocaleString('pt-BR')}]:[]}} label="Histórico" value={hasExperimental&&experimentalOpen?'experimental':kind} onChange={selectHistory} tabs={[
      {id:'analyses',label:'Análises',content:records},
      {id:'scans',label:'Varreduras',content:records},
      ...(hasExperimental?[{id:'experimental',label:'Resultados experimentais',content:<ExperimentalHistory view="history" administrative={administrative} refreshSeconds={refreshSeconds} externalRefresh={experimentalRefresh} onLoadingChange={setExperimentalLoading}/>}]:[])
    ]}/>:<><div className="etd-monitor-tabs etd-tabs" role="group" aria-label="Tipo de histórico"><Button variant="ghost" className="etd-tab" aria-pressed={kind==='analyses'} onClick={()=>selectHistory('analyses')}>Análises</Button><Button variant="ghost" className="etd-tab" aria-pressed={kind==='scans'} onClick={()=>selectHistory('scans')}>Varreduras</Button></div>{records}</>}
  </>;
  const detailContent=openAnalysis?<AnalysisDetail administrative={administrative} analysisId={openAnalysis} onClose={()=>setOpenAnalysis(null)} openNetwork={openNetwork}/>:null;
  return <div className="etd-monitor etd-r2211-history"><DetailWorkspace list={listContent} detail={detailContent} label="Detalhes da análise" detailKey={openAnalysis??undefined} ownHeader onBack={()=>setOpenAnalysis(null)} legacyDetail={<DetailsPanel title="Detalhes da análise" open={Boolean(openAnalysis)} onOpenChange={open=>{if(!open)setOpenAnalysis(null);}} size="lg">{detailContent}</DetailsPanel>}/></div>;
}
