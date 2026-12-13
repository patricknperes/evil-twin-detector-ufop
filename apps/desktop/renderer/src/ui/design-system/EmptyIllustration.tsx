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
export type EmptyIllustrationId = keyof typeof illustrations|'security';
/** Decorative artwork only. Title and description carry the actual empty-state semantics. */
export function EmptyIllustration({id}:{id:EmptyIllustrationId}) {
  if(id==='security')return <span className="etd-empty-art etd-security-art" aria-hidden="true" data-empty-art={id}><svg viewBox="0 0 180 135" fill="none" xmlns="http://www.w3.org/2000/svg"><ellipse cx="90" cy="121" rx="60" ry="5" fill="currentColor" opacity=".08"/><rect x="23" y="27" width="134" height="83" rx="10" fill="currentColor" fillOpacity=".06" stroke="currentColor" strokeOpacity=".35" strokeWidth="1.5"/><path d="M23 43H157" stroke="currentColor" strokeOpacity=".3"/><circle cx="33" cy="35" r="2" fill="currentColor" opacity=".45"/><circle cx="41" cy="35" r="2" fill="currentColor" opacity=".45"/><circle cx="49" cy="35" r="2" fill="currentColor" opacity=".45"/><path d="M90 13L121 25V60C121 81 108 95 90 105C72 95 59 81 59 60V25L90 13Z" fill="var(--etd-surface-secondary)" stroke="currentColor" strokeWidth="2.5"/><path d="M80 53V46A10 10 0 0 1 100 46V53" stroke="currentColor" strokeWidth="3" strokeLinecap="round"/><rect x="74" y="53" width="32" height="27" rx="5" fill="currentColor"/><circle cx="90" cy="63" r="3" fill="var(--etd-surface)"/><path d="M90 65V70" stroke="var(--etd-surface)" strokeWidth="2.5" strokeLinecap="round"/></svg></span>;
  const art=illustrations[id];
  return <span className="etd-empty-art" aria-hidden="true" data-empty-art={id}>
    <img className="etd-empty-art-light" src={art.light} alt="" width={1152} height={864} decoding="async" draggable={false}/>
    <img className="etd-empty-art-dark" src={art.dark} alt="" width={1152} height={864} decoding="async" draggable={false}/>
  </span>;
}
