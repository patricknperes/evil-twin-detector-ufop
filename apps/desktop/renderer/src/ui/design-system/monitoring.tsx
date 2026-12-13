import type { ReactNode } from 'react';
import type { LucideIcon } from 'lucide-react';
import { Card, EmptyState } from './surfaces';
import type {EmptyIllustrationId} from './EmptyIllustration';
import { Alert } from './feedback';
import { InfoDisclosure } from './overlays';
import { LoadingPanel } from './loading';
import { TableText } from './tables';

export { PageTitle as MonitoringHeader } from './PageTitle';
export function MonitoringSection({title,children,actions,flat=false}: {title:string;children:ReactNode;actions?:ReactNode;flat?:boolean}) {
  if(flat)return <section aria-label={title} className="etd-flat-section">{actions&&<div className="etd-flat-section-actions">{actions}</div>}{children}</section>;
  return <Card title={title} actions={actions} headingLevel={2} className="etd-monitor-card">{children}</Card>;
}
export function MonitoringNotice({kind='info',children,summary}: {kind?:'error'|'success'|'info'|'warning';children:ReactNode;summary?:string}) {
  if(kind==='info'&&summary)return <div className="etd-restriction-summary"><span>{summary}</span><InfoDisclosure label={`Informações: ${summary}`}>{children}</InfoDisclosure></div>;
  return <Alert tone={kind==='error'?'danger':kind}>{children}</Alert>;
}
export function MonitoringEmpty({children,icon,illustration,description='Os registros disponíveis serão exibidos aqui.'}: {children:ReactNode;icon?:LucideIcon;illustration?:EmptyIllustrationId;description?:string}) {
  return <div role="status"><EmptyState kind="no-results" title={children} icon={icon} illustration={illustration} description={description}/></div>;
}
export function MonitoringLoading({message}: {message:string}) { return <LoadingPanel label={message}/>; }
export function MonitoringText({value}: {value:string}) { return <TableText className="etd-monitor-cell" value={value}/>; }
