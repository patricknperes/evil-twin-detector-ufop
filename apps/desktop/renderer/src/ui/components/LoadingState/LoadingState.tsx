import { LoadingPanel } from '../../design-system/loading';
export function LoadingState({ message = 'Consultando dados locais…' }: { message?: string }) {
  return <LoadingPanel label={message}/>;
}
