import type { ReactNode } from 'react';
import { InfoDisclosure, InfoTooltip } from './overlays';
export type PageTitleProps={title:string;description?:string;actions?:ReactNode;information?:ReactNode;informationLabel?:string;status?:ReactNode;headingLevel?:1|2};
export function PageTitle({title,description,actions,information,informationLabel,status,headingLevel=1}:PageTitleProps){
 const Heading=headingLevel===1?'h1':'h2';
 return <header className="etd-monitor-heading etd-page-heading"><div className="etd-page-heading-copy"><div className="etd-page-title-line"><Heading>{title}</Heading>{information&&<InfoDisclosure label={informationLabel??`Informações: ${title}`}>{information}</InfoDisclosure>}{description&&!information&&<InfoTooltip label={`Informações: ${title}`} text={description}/>}</div>{description&&information&&<p>{description}</p>}</div>{(status||actions)&&<div className="etd-monitor-actions etd-page-heading-actions">{status}{actions}</div>}</header>;
}
