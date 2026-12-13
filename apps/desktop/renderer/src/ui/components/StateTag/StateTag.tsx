import type { DetectionStatus } from '@etd/contracts';
import { StatusBadge, type Tone } from '../../design-system/feedback';
const states: Record<string, { label: string; tone: Tone }> = {
  SUSPEITA: { label: 'Suspeita', tone: 'warning' },
  SEM_ANOMALIA: { label: 'Sem anomalia', tone: 'neutral' },
  CONTEXTO_INSUFICIENTE: { label: 'Contexto insuficiente', tone: 'neutral' },
  ERRO: { label: 'Erro', tone: 'danger' }, SEM_ANALISE: { label: 'Não analisado', tone: 'neutral' },
  COMPLETED: { label: 'Concluída', tone: 'success' }, FAILED: { label: 'Falhou', tone: 'danger' },
  RUNNING: { label: 'Em andamento', tone: 'info' }, CANCELLED: { label: 'Cancelada', tone: 'neutral' },
  PENDING: { label: 'Pendente', tone: 'neutral' },
  STAGED: { label: 'Preparada', tone: 'neutral' }, QUEUED: { label: 'Na fila', tone: 'info' },
  INVALID: { label: 'Inválido', tone: 'warning' },
  ACTIVE: { label: 'Em andamento', tone: 'info' }, FINISHED: { label: 'Encerrada', tone: 'neutral' },
  NEW: { label: 'Novo', tone: 'info' }, ACKNOWLEDGED: { label: 'Reconhecido', tone: 'neutral' },
  DISMISSED: { label: 'Dispensado', tone: 'neutral' },
};
export function StateTag({ status, publicView = false, evidenceCodes = [] }: { status: DetectionStatus | string | null | undefined; publicView?: boolean; evidenceCodes?: readonly string[] }) {
  if ((status === 'CONTEXTO_INSUFICIENTE' || status === 'ERRO') &&
      evidenceCodes.some(code=>code==='MODEL_UNAVAILABLE'||code==='MODEL_NOT_ACTIVATED'))
    return <StatusBadge tone="neutral">Sem análise oficial</StatusBadge>;
  if(publicView) {
    if(status === 'CONTEXTO_INSUFICIENTE' || status === 'ERRO') {
      return <StatusBadge tone={status==='ERRO'?'danger':'neutral'}>{status==='ERRO'?'Falha na análise':'Inconclusivo'}</StatusBadge>;
    }
    if(status === 'ACKNOWLEDGED') return <StatusBadge tone="neutral">Lido</StatusBadge>;
    if(status && !Object.hasOwn(states,status)) return <StatusBadge tone="neutral">Não informado</StatusBadge>;
  }
  const state = (status && Object.hasOwn(states, status) && states[status]) || { label: status || 'Não analisado', tone: 'neutral' as const };
  return <StatusBadge tone={state.tone}>{state.label}</StatusBadge>;
}
