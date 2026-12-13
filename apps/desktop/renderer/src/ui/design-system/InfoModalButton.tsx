import { useState,type ReactNode } from 'react';
import { Info } from 'lucide-react';
import { Button, IconButton } from './actions';
import { Dialog } from './overlays';
export function InfoModalButton({title,label=title,iconOnly=false,children,icon}:{title:string;label?:string;iconOnly?:boolean;children:ReactNode;icon?:ReactNode}){
 const [open,setOpen]=useState(false);
 return <>{iconOnly?<IconButton label={label} onClick={()=>setOpen(true)}>{icon??<Info size={20} aria-hidden="true"/>}</IconButton>:<Button variant="secondary" icon={icon??<Info size={18} aria-hidden="true"/>} onClick={()=>setOpen(true)}>{label}</Button>}<Dialog open={open} title={title} size="lg" onOpenChange={setOpen} footer={<Button variant="secondary" onClick={()=>setOpen(false)}>Fechar</Button>}>{open&&children}</Dialog></>;
}
