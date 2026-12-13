import { BrandLogo } from '../../components/BrandLogo/BrandLogo';
import { Loader } from '../../design-system/loading';
import { Alert } from '../../design-system/feedback';

/** Real identity lookup only: no artificial timer or fabricated progress. */
export function AuthSplash({ error, message = 'Consultando identidade…' }: { error?: string; message?: string }) {
  return <main className="etd-auth-splash" aria-label="Inicialização do Evil Twin Detector">
    <div className="etd-auth-splash-inner">
      <div className="etd-auth-splash-logo"><BrandLogo/></div>
      <p className="etd-auth-splash-tagline">See beyond the signal.</p>
      {error ? <Alert tone="danger">{error}</Alert> : <div className="etd-auth-splash-status" role="status">
        <Loader variant="anomaly" decorative/><span>{message}</span>
      </div>}
    </div>
  </main>;
}
