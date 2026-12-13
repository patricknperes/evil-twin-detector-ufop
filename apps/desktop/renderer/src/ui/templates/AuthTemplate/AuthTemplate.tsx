import type { ReactNode } from 'react';
import { BrandLogo } from '../../components/BrandLogo/BrandLogo';
import { ThemeToggle } from '../../design-system/ThemeToggle';
import { ToastProvider } from '../../design-system/feedback';

export function AuthTemplate({ children }: { children: ReactNode }) {
  return <main className="etd-auth-shell"><ToastProvider>
    <aside className="etd-auth-brand" aria-label="Evil Twin Detector">
      <div className="etd-auth-brand-inner">
        <div className="etd-auth-logo"><BrandLogo mode="dark" decorative/></div>
        <h1>Evil Twin Detector</h1>
        <p className="etd-auth-tagline">See beyond the signal.</p>
        <p className="etd-auth-brand-description">Monitoramento e análise de redes sem fio para pesquisa em segurança.</p>
      </div>
    </aside>
    <div className="etd-auth-workspace">
      <div className="etd-auth-toolbar"><ThemeToggle/></div>
      <div className="etd-auth-content">{children}</div>
    </div>
  </ToastProvider></main>;
}
