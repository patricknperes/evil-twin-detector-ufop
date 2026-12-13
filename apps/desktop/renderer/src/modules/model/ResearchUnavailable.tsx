import { EmptyState } from '../../ui/design-system/surfaces';

export function ResearchUnavailable(){
  return <div className="etd-research-unavailable"><EmptyState illustration="experimental" title="Avaliação indisponível" description="Pacote de pesquisa Random Forest não incluído nesta edição. A avaliação é experimental, offline, sem aprovação científica e não altera o parecer da rede."/></div>;
}
