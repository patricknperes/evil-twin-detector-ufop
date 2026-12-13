import { Moon, Sun } from 'lucide-react';
import { useAppearance } from '../../app/AppProviders';
import { IconButton } from './actions';

/** Binary appearance action; preference and resolved theme are owned by AppProviders. */
export function ThemeToggle() {
  const { mode, setPreference } = useAppearance();
  const dark = mode === 'dark';
  return <IconButton className="etd-theme-toggle" label="Alternar tema" title={dark?'Ativar tema claro':'Ativar tema escuro'} aria-pressed={dark} onClick={()=>setPreference(dark?'light':'dark')}>
    <span className="etd-theme-glyph" aria-hidden="true"><Sun className="etd-theme-sun" size={20}/><Moon className="etd-theme-moon" size={20}/></span>
  </IconButton>;
}
