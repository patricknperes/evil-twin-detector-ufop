import search_light from '../assets/illustrations/empty-states/light/no-search-results.png';
import search_dark from '../assets/illustrations/empty-states/dark/no-search-results.png';
import networks_light from '../assets/illustrations/empty-states/light/no-networks.png';
import networks_dark from '../assets/illustrations/empty-states/dark/no-networks.png';
import scans_light from '../assets/illustrations/empty-states/light/no-scans.png';
import scans_dark from '../assets/illustrations/empty-states/dark/no-scans.png';
import history_light from '../assets/illustrations/empty-states/light/no-history.png';
import history_dark from '../assets/illustrations/empty-states/dark/no-history.png';
import experimental_light from '../assets/illustrations/empty-states/light/no-experimental-results.png';
import experimental_dark from '../assets/illustrations/empty-states/dark/no-experimental-results.png';
import alerts_light from '../assets/illustrations/empty-states/light/no-alerts.png';
import alerts_dark from '../assets/illustrations/empty-states/dark/no-alerts.png';

const illustrations = {
  search: { light: search_light, dark: search_dark },
  networks: { light: networks_light, dark: networks_dark },
  scans: { light: scans_light, dark: scans_dark },
  history: { light: history_light, dark: history_dark },
  experimental: { light: experimental_light, dark: experimental_dark },
  alerts: { light: alerts_light, dark: alerts_dark },
 } as const;
export type EmptyIllustrationId = keyof typeof illustrations;
/** Decorative artwork only. Title and description carry the actual empty-state semantics. */
export function EmptyIllustration({id}:{id:EmptyIllustrationId}) {
  const art=illustrations[id];
  return <span className="etd-empty-art" aria-hidden="true" data-empty-art={id}>
    <img className="etd-empty-art-light" src={art.light} alt="" width={1152} height={864} decoding="async" draggable={false}/>
    <img className="etd-empty-art-dark" src={art.dark} alt="" width={1152} height={864} decoding="async" draggable={false}/>
  </span>;
}
