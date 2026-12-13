/** User-facing descriptions of observations, never proof of safety or attack. */
export function analysisGuidance(status: string | null | undefined, codes: readonly string[] = []): string {
  if (status === 'SUSPEITA') return 'Foram observadas alterações em relação ao comportamento esperado. Verifique a origem da rede antes de se conectar.';
  if (status === 'SEM_ANOMALIA') return 'Não foram identificados desvios nas características avaliadas. Isso não garante que a rede seja segura.';
  if (codes.some(code => ['MODEL_UNAVAILABLE', 'MODEL_NOT_ACTIVATED'].includes(code))) return 'Não havia um modelo oficial ativo para esta análise. A observação pode ser consultada, mas não há conclusão oficial.';
  if (status === 'CONTEXTO_INSUFICIENTE') return 'Não há informações suficientes para avaliar esta rede.';
  if (status === 'ERRO') return 'Não foi possível concluir a análise. Tente uma nova varredura.';
  return 'Esta rede ainda não foi analisada.';
}
const reasons: Record<string, string> = {
  BSSID_NOT_IN_APPROVED_REFERENCE: 'Foi observado um ponto de acesso diferente dos conhecidos. Isso também pode ocorrer em redes legítimas.',
  SECURITY_DIFFERS_FROM_APPROVED_REFERENCE: 'A configuração de segurança é diferente da esperada.',
  UNKNOWN_NETWORK: 'A rede ainda não é conhecida pelo sistema.',
  APPROVED_REFERENCE_NOT_FOUND: 'Ainda não há informações de referência suficientes sobre esta rede.',
  SSID_UNAVAILABLE: 'O nome da rede não foi identificado.',
};
export function observableReasons(codes: readonly string[]): string[] {
  return [...new Set(codes)].filter(code => Object.hasOwn(reasons, code)).map(code => reasons[code]);
}
export function collectorLabel(status?: string): string {
  switch(status) {
    case 'READY': return 'Disponível';
    case 'RADIO_OFF': return 'Wi-Fi desligado';
    case 'NO_INTERFACE': return 'Nenhum adaptador Wi-Fi encontrado';
    case 'PERMISSION_DENIED': return 'Acesso ao Wi-Fi não autorizado';
    case 'UNAVAILABLE': return 'Wi-Fi indisponível';
    default: return 'Estado não informado';
  }
}
export function permissionLabel(status?: string): string {
  switch(status) {
    case 'GRANTED': return 'Permitido';
    case 'DENIED': return 'Não permitido';
    default: return 'Não confirmado';
  }
}
export function sourceLabel(source: string): string {
  return source === 'MANUAL' ? 'Manual' : source === 'PERIODIC' ? 'Automática' : 'Não informada';
}
