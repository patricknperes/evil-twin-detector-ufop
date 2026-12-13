import protection_light from '../assets/illustrations/network-evidence/light/wifi-protection.png';
import protection_dark from '../assets/illustrations/network-evidence/dark/wifi-protection.png';
import identity_light from '../assets/illustrations/network-evidence/light/access-point-identity.png';
import identity_dark from '../assets/illustrations/network-evidence/dark/access-point-identity.png';
import peers_light from '../assets/illustrations/network-evidence/light/shared-ssid.png';
import peers_dark from '../assets/illustrations/network-evidence/dark/shared-ssid.png';
import history_light from '../assets/illustrations/network-evidence/light/historical-behavior.png';
import history_dark from '../assets/illustrations/network-evidence/dark/historical-behavior.png';
import signal_light from '../assets/illustrations/network-evidence/light/signal-behavior.png';
import signal_dark from '../assets/illustrations/network-evidence/dark/signal-behavior.png';
import technical_light from '../assets/illustrations/network-evidence/light/technical-profile.png';
import technical_dark from '../assets/illustrations/network-evidence/dark/technical-profile.png';

const illustrations = {
  protection: { light: protection_light, dark: protection_dark },
  identity: { light: identity_light, dark: identity_dark },
  peers: { light: peers_light, dark: peers_dark },
  history: { light: history_light, dark: history_dark },
  signal: { light: signal_light, dark: signal_dark },
  technical: { light: technical_light, dark: technical_dark },
} as const;

export type EvidenceIllustrationId = keyof typeof illustrations;

/** Decorative category art; text and semantic tones still carry the actual result. */
export function EvidenceIllustration({id,variant='card'}:{id:EvidenceIllustrationId;variant?:'card'|'list'|'preview'}) {
  const art=illustrations[id];
  return <span className={`etd-evidence-art etd-evidence-art-${variant}`} aria-hidden="true" data-evidence-art={id}>
    <img className="etd-evidence-art-light" src={art.light} alt="" width={1152} height={864} decoding="async" draggable={false}/>
    <img className="etd-evidence-art-dark" src={art.dark} alt="" width={1152} height={864} decoding="async" draggable={false}/>
  </span>;
}
