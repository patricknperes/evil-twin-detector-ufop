import { EvidenceIllustration, type EvidenceIllustrationId } from './EvidenceIllustration';
import { Card } from './surfaces';
import { AnchoredDisclosure } from './overlays';
import type { LucideIcon } from 'lucide-react';
export type EvidenceIndicator={id:string;icon:LucideIcon;title:string;status:string;description:string;tone:'info'|'warning'|'neutral';illustration?:EvidenceIllustrationId};
/** Explanations are available on hover, focus and touch. No implied safety score. */
export function EvidenceIndicators({items}:{items:readonly EvidenceIndicator[]}){
 return <div className="etd-evidence-indicators" data-no-row-view>{items.map(({id,icon:Icon,title,status,description,tone,illustration})=><AnchoredDisclosure key={id} label={`${title}: ${status}`} icon={<><Icon size={16} aria-hidden="true"/><span className="etd-sr-only">{status}</span></>} triggerClass={`etd-evidence-indicator etd-tone-${tone}`} previewText={`${title} — ${status}. ${description}`} previewContent={illustration?<><EvidenceIllustration id={illustration} variant="preview"/><span>{`${title} — ${status}. ${description}`}</span></>:undefined} previewClass="etd-evidence-preview" placement="top" panelClass="etd-menu-items etd-info-panel">{()=> <>{illustration&&<EvidenceIllustration id={illustration} variant="preview"/>}<strong>{title}</strong><p>{status}</p><p>{description}</p></>}</AnchoredDisclosure>)}</div>;
}

/** The detailed and compact views share one evidence model. No synthesized verdict. */
export function EvidenceReport({items,layout='list'}:{items:readonly EvidenceIndicator[];layout?:'list'|'cards'}){
 return <div className={layout==='cards'?'etd-report-evidence-grid':'etd-report-evidence-list'}>{items.map(item=>{const Icon=item.icon;const content=<>{item.illustration?<EvidenceIllustration id={item.illustration} variant={layout==='cards'?'card':'list'}/>:<span className={`etd-report-evidence-icon etd-tone-${item.tone}`}><Icon size={20} aria-hidden="true"/></span>}<div className="etd-report-evidence-copy"><strong>{item.title}</strong><span className={`etd-report-evidence-state etd-tone-${item.tone}`}>{item.status}</span><p>{item.description}</p></div></>;return layout==='cards'?<Card key={item.id} className="etd-report-evidence-card">{content}</Card>:<article key={item.id} className="etd-report-evidence-row">{content}</article>;})}</div>;
}
