export function dateTime(value: string | null | undefined): string {
  if (!value) return '—';
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime())
    ? 'Data indisponível'
    : parsed.toLocaleString('pt-BR');
}

export function valueOrDash(
  value: string | number | boolean | null | undefined,
): string {
  if (value === null || value === undefined || value === '') return '—';
  if (typeof value === 'boolean') return value ? 'Sim' : 'Não';
  return String(value);
}

export function formatDurationMs(
  value: number | null | undefined,
): string {
  if (
    value === null ||
    value === undefined ||
    !Number.isFinite(value) ||
    value < 0
  ) {
    return '—';
  }

  return value.toLocaleString('pt-BR', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function maskedBssid(bssid: string | null, mask: boolean): string {
  if (!bssid) return '—';
  if (!mask) return bssid;
  const parts = bssid.split(':');
  return parts.length === 6
    ? `**:**:**:**:${parts[4]}:${parts[5]}`
    : 'Identificador oculto';
}