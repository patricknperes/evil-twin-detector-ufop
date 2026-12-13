import type { CSSProperties } from 'react';
export type LoaderVariant = 'circular' | 'pulse' | 'anomaly';
export function Loader({ variant = 'circular', label = 'Carregando…', decorative = false, size = 'normal' }: { variant?: LoaderVariant; label?: string; decorative?: boolean; size?: 'small' | 'normal' }) {
  return <span className={`etd-loader etd-loader-${variant} etd-loader-${size}`} role={decorative ? undefined : 'status'} aria-hidden={decorative || undefined} aria-label={decorative ? undefined : label}>{variant !== 'circular' && Array.from({length: variant === 'pulse' ? 3 : 9}, (_, i) => <i key={i} aria-hidden="true"/>)}</span>;
}
export function LoadingPanel({ label = 'Consultando dados locais…', variant = 'circular' }: { label?: string; variant?: LoaderVariant }) {
  return <div className="etd-loading-panel flex items-center gap-3" role="status"><Loader variant={variant} decorative/><span>{label}</span></div>;
}
export function ProgressBar({ value, label, max = 100 }: { value: number; label: string; max?: number }) {
  const limit = Number.isFinite(max) && max > 0 ? max : 100;
  const current = Number.isFinite(value) ? Math.max(0, Math.min(limit, value)) : 0;
  return <div className="etd-progress-wrap"><div className="flex justify-between gap-2"><span>{label}</span><span>{Math.round(current / limit * 100)}%</span></div><progress className="etd-progress" aria-label={label} value={current} max={limit}/></div>;
}
export function Skeleton({ width = '100%', height = '12px', className = '' }: { width?: CSSProperties['width']; height?: CSSProperties['height']; className?: string }) {
  return <div aria-hidden="true" className={`etd-skeleton ${className}`} style={{width,height}}/>;
}
export function SkeletonCard({ label = 'Carregando conteúdo…' }: { label?: string }) {
  return <div className="etd-card grid gap-3" role="status" aria-label={label}><Skeleton width="60%"/><Skeleton width="42%" height={32}/><Skeleton width="82%"/></div>;
}
