import {Children, Fragment, isValidElement, type ReactNode} from 'react';
import {InfoDisclosure, InfoTooltip, NoticeGroup, type NoticeItem} from './overlays';
function items(value:ReactNode):ReactNode[]{return Children.toArray(value).flatMap(node=>isValidElement<{children?:ReactNode}>(node)&&node.type===Fragment?items(node.props.children):[node]);}
export function SectionHeader({title,subtitle,actions,information,headingLevel=2,className=''}:{title?:ReactNode;subtitle?:ReactNode;actions?:ReactNode;information?:ReactNode;headingLevel?:2|3;className?:string}){
 const Heading=headingLevel===2?'h2':'h3';
 const isInfo=(node:ReactNode)=>Boolean(title)&&isValidElement(node)&&(node.type===InfoDisclosure||node.type===InfoTooltip);
 const entries=items(actions),help=entries.filter(isInfo),other=entries.filter(node=>!isInfo(node));
 const notices:NoticeItem[]=[...(information?[{title:typeof title==='string'?`Informações: ${title}`:'Informações da seção',content:information}]:[]),...help.flatMap(node=>{if(!isValidElement<{label?:string;title?:string;children?:ReactNode;text?:string}>(node))return [];return [{title:node.props.title??node.props.label??'Informações',content:node.type===InfoTooltip?node.props.text:node.props.children}];})];
 return <header className={`etd-section-header ${className}`}><div className="etd-section-copy">{title&&<div className="etd-page-title-line"><Heading className="etd-card-title">{title}</Heading>{notices.length>1?<NoticeGroup items={notices}/>:<>{information&&<InfoDisclosure label={typeof title==='string'?`Informações: ${title}`:'Informações da seção'}>{information}</InfoDisclosure>}{help}</>}</div>}{subtitle&&<p className="etd-section-subtitle">{subtitle}</p>}</div>{other.length>0&&<div className="etd-section-actions">{other}</div>}</header>;
}
