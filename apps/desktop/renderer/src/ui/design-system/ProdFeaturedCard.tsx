import { Children, Fragment, isValidElement, useEffect, useRef, useState, type ReactNode } from 'react';
import type { PageTitleProps } from './PageTitle';
import { InfoDisclosure, InfoTooltip } from './overlays';
import { RefreshButton } from './actions';
function actionItems(nodes:ReactNode):ReactNode[]{return Children.toArray(nodes).flatMap(node=>isValidElement<{children?:ReactNode}>(node)&&node.type===Fragment?actionItems(node.props.children):[node]);}
export type FeaturedMetric={label:string;value:ReactNode};
export type FeaturedCardProps=PageTitleProps&{metrics?:readonly FeaturedMetric[];eyebrow?:string;sticky?:boolean;children?:ReactNode;tabActions?:ReactNode;subtitleActions?:ReactNode};
/** Contextual heading and the existing tablist share a single surface. Values are supplied by the page, never inferred. */
export function ProdFeaturedCard({title,description,actions,information,informationLabel,status,headingLevel=1,metrics=[],eyebrow,sticky=true,children,tabActions,subtitleActions}:FeaturedCardProps){
 const Heading=headingLevel===1?'h1':'h2';
 const items=actionItems(actions);const isRefresh=(node:ReactNode)=>isValidElement(node)&&node.type===RefreshButton;
 const bottomActions=children?[...items.filter(isRefresh),...actionItems(tabActions)]:[];const topActions=children?items.filter(node=>!isRefresh(node)):items;
 const ref=useRef<HTMLSpanElement>(null);const [compact,setCompact]=useState(false);
 useEffect(()=>{
   if(!sticky)return;
   const anchor=ref.current;if(!anchor)return;
   const update=()=>{const shell=anchor.closest('.etd-app-shell');const top=shell?parseFloat(getComputedStyle(shell).getPropertyValue('--etd-app-header-height'))||64:0;setCompact(old=>{const y=anchor.getBoundingClientRect().top;return old?y<top+12:y<top-12;});};
   update();window.addEventListener('scroll',update,{passive:true});window.addEventListener('resize',update);return()=>{window.removeEventListener('scroll',update);window.removeEventListener('resize',update);};
 },[sticky]);
 return <><span className="etd-feature-marker" ref={ref} aria-hidden="true"/><div className="etd-featured-card" data-compact={compact} data-sticky={sticky}>
   <div className="etd-featured-pattern" aria-hidden="true"/>
   <div className="etd-featured-main"><div className="etd-featured-copy">
     {(status||eyebrow)&&<div className="etd-featured-context">{status}{eyebrow&&<span className="etd-featured-eyebrow">{eyebrow}</span>}</div>}
     <div className="etd-page-title-line"><Heading>{title}</Heading>{information&&<InfoDisclosure label={informationLabel??`Informações: ${title}`}>{information}</InfoDisclosure>}{description&&!information&&<InfoTooltip label={`Informações: ${title}`} text={description}/>}</div>
     {description&&information&&<p className="etd-featured-description">{description}</p>}{subtitleActions&&<div className="etd-r2303-featured-subtitle">{subtitleActions}</div>}</div>
   {metrics.length>0&&<dl className="etd-featured-metrics">{metrics.map(m=><div key={m.label}><dt>{m.label}</dt><dd>{m.value}</dd></div>)}</dl>}{topActions.length>0&&<div className="etd-featured-actions">{topActions}</div>}</div>{children&&(bottomActions.length?<div className="etd-featured-tab-row"><div aria-hidden="true" className="etd-featured-tab-spacer"/>{children}<div className="etd-featured-actions etd-featured-reload">{bottomActions}</div></div>:children)}
 </div></>;
}
