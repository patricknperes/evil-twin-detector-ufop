import { Signal, SignalLow, SignalMedium, SignalHigh } from 'lucide-react';
export function signalLevel(dbm: number | null | undefined) {
  if (dbm == null || !Number.isFinite(dbm)) return 'Indisponível';
  return dbm >= -55 ? 'Forte' : dbm >= -67 ? 'Bom' : dbm >= -80 ? 'Moderado' : 'Fraco';
}
/** Descriptive RSSI bands only; not an inference of security or connection quality. */
export function SignalStrength({ dbm }: { dbm: number | null | undefined }) {
  const level = signalLevel(dbm);
  if (level === 'Indisponível') return <span title="RSSI indisponível">—</span>;
  const Icon = level === 'Forte' ? Signal : level === 'Bom' ? SignalHigh : level === 'Moderado' ? SignalMedium : SignalLow;
  return <span className="etd-signal-reading" title={`Intensidade ${level.toLowerCase()} (faixas indicativas de RSSI; não mede segurança)`}>
    <Icon size={16} aria-hidden="true"/><span>{dbm} dBm</span>
  </span>;
}
