import type { ReactNode } from 'react';
import { Alert } from '../../design-system/feedback';
export type NoticeKind = 'error' | 'info' | 'success' | 'warning';
export function Notice({children,kind='info'}:{children:ReactNode;kind?:NoticeKind}) {return <Alert tone={kind==='error'?'danger':kind}>{children}</Alert>}
