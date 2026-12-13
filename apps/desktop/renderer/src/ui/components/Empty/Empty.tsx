import type { ReactNode } from 'react';
import { Inbox, type LucideIcon } from 'lucide-react';
export function Empty({children,icon:Icon=Inbox,artwork}:{children:ReactNode;icon?:LucideIcon;artwork?:ReactNode}) {return <div className="etd-empty grid justify-items-center gap-2" role="status">{artwork??<Icon size={48} aria-hidden="true"/>}<div className="etd-empty-copy">{children}</div></div>}
