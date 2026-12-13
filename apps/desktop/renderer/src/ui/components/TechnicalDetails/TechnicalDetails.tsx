import { Fragment, type ReactNode } from 'react';
export interface DetailField { label: string; value: ReactNode; technical?: boolean }
export function TechnicalDetails({ fields }: { fields: DetailField[] }) {
  return <dl className="etd-monitor-details">{fields.map(({ label, value, technical }) => <Fragment key={label}>
    <dt>{label}</dt><dd>{technical ? <code>{value}</code> : value}</dd>
  </Fragment>)}</dl>;
}
