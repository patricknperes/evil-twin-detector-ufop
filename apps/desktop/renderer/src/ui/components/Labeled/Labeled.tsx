import type { ReactNode } from 'react';
export function Labeled({label,children}:{label:string;children:ReactNode}) {return <label className="etd-field field"><span>{label}</span>{children}</label>}
