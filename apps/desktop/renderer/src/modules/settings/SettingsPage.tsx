import { useAppearance } from '../../app/AppProviders';
import { colorTokens } from '../../ui/tokens/colors';
import { Dialog } from '../../ui/design-system/overlays';
import { OperationNotice, useOptionalToast } from '../../ui/design-system/feedback';
import { useEffect, useLayoutEffect, useState, type FormEvent, type CSSProperties } from 'react';
import { RefreshButton, Button } from '../../ui/design-system/actions';
import { Checkbox, Switch } from '../../ui/design-system/controls';
import { Input } from '../../ui/design-system/fields';
import { Save, Trash2, Sun, Moon } from 'lucide-react';
import type { DesktopPreferences, PurgeResult } from '../../../../electron/preload';
import { errorMessage, useResource } from '../../ui/common';
import { MonitoringHeader as PageHeader, MonitoringSection as Section, MonitoringNotice as Notice } from '../../ui/design-system/monitoring';
import { LoadingState } from '../../ui/components/LoadingState/LoadingState';

const defaults: DesktopPreferences = { refresh_seconds: 10, mask_bssid: true, manual_retention_days: 90 };
export function SettingsPage({ refreshSeconds, onPreferencesSaved, administrative = false }: {
  administrative?: boolean;
  refreshSeconds: number; onPreferencesSaved: (value: DesktopPreferences) => void;
}) {
  const {mode,setPreference}=useAppearance();
  const toast=useOptionalToast();
  const [purgeOpen,setPurgeOpen]=useState(false);
  const [form, setForm] = useState<DesktopPreferences>(defaults);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmPurge, setConfirmPurge] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [failure, setFailure] = useState<string | null>(null);
  const [purgeResult, setPurgeResult] = useState<PurgeResult | null>(null);
  const preferences = useResource<DesktopPreferences>(() => window.etd.getPreferences(), [], refreshSeconds);
  useLayoutEffect(() => {
    if (preferences.data && !dirty && !busy) {
      if (preferences.data.manual_retention_days !== form.manual_retention_days) setConfirmPurge(false);
      setForm(preferences.data);
    }
    // Only synchronize on new server data, not when a save clears dirty.
  }, [preferences.data]);
  useEffect(()=>{if(dirty)toast?.notify({title:"Preferências não salvas",description:"Salve as preferências antes de executar a limpeza.",tone:"info",scope:"settings-dirty"});else toast?.clearScope("settings-dirty");return()=>toast?.clearScope("settings-dirty");},[dirty,toast]);
  const ready = !!preferences.data && !preferences.loading && !preferences.error;
  const valid = Number.isInteger(form.refresh_seconds) && form.refresh_seconds >= 5 && form.refresh_seconds <= 120 &&
    Number.isInteger(form.manual_retention_days) && form.manual_retention_days >= 1 && form.manual_retention_days <= 3650;
  function update(value: Partial<DesktopPreferences>) { setForm(current => ({ ...current, ...value })); setDirty(true); setConfirmPurge(false); }
  async function save(event: FormEvent) {
    event.preventDefault();
    if (busy || !ready || !dirty || !valid) return;
    setBusy(true); setFailure(null); setMessage(null);
    try {
      const saved = await window.etd.savePreferences(form);
      setForm(saved); setDirty(false); setConfirmPurge(false); onPreferencesSaved(saved);
      setMessage('Preferências salvas no banco local.'); preferences.reload();
    } catch (error) { setFailure(errorMessage(error)); }
    finally { setBusy(false); }
  }
  async function purge() {
    if (!confirmPurge || busy || dirty || !ready || !valid) return;
    setBusy(true); setFailure(null); setMessage(null); setPurgeResult(null); setConfirmPurge(false);
    try {
      const deleted = await window.etd.purgeHistory({ confirm: true });
      setPurgeResult(deleted); setPurgeOpen(false); setMessage('Limpeza de histórico concluída.');
    } catch (error) { setFailure(errorMessage(error)); }
    finally { setBusy(false); }
  }
  return <div className="etd-monitor etd-settings etd-r2210-settings">
    <PageHeader title="Configurações"
      actions={<RefreshButton label="Recarregar" disabled={busy} onClick={()=>{setConfirmPurge(false);preferences.reload();}} />}/>
    {preferences.loading && <LoadingState message="Consultando preferências…"/>}
    {preferences.error && <Notice kind="error">{preferences.error}</Notice>}
    <OperationNotice message={failure} tone="danger"/>
    <OperationNotice message={message}/>
    <div className="etd-r2209-settings etd-r2210-grid">
    <Section title="Aparência"><div className="etd-r2209-theme-grid" role="group" aria-label="Tema da aplicação">{(['light','dark'] as const).map(theme=><button key={theme} type="button" className="etd-r2209-theme-choice" aria-pressed={mode===theme} onClick={()=>setPreference(theme)}><span className={`etd-r2209-theme-preview ${theme}`} style={{'--preview-bg':colorTokens[theme].background,'--preview-card':colorTokens[theme].surface,'--preview-fg':colorTokens[theme].text,'--preview-muted':colorTokens[theme].selected,'--preview-border':theme==='light'?'#D4D4D4':colorTokens[theme].border} as CSSProperties} aria-hidden="true"><span className="etd-r2209-preview-header">ETD</span><span className="etd-r2209-preview-body"><span className="etd-r2209-preview-side"/><span className="etd-r2209-preview-main"><span/><span/><span/></span></span></span><span className="etd-r2209-theme-label">{theme==='light'?<Sun size={18}/>:<Moon size={18}/>} {theme==='light'?'Tema claro':'Tema escuro'}{mode===theme&&<strong>Selecionado</strong>}</span></button>)}</div></Section>
    <Section title="Preferências locais"><form className="etd-remaining-form etd-r2210-preferences" onSubmit={e => void save(e)}>
      <Input id="refresh-seconds" label="Atualização da interface (segundos)" type="number" required disabled={busy || !ready}
        value={form.refresh_seconds} min={5} max={120} step={1} onChange={e => update({refresh_seconds:Number(e.target.value)})}/>
      <Switch label={administrative ? "Ocultar parte dos BSSIDs nas tabelas e detalhes" : "Ocultar parte do identificador das redes (BSSID)"} checked={form.mask_bssid} disabled={busy || !ready} onChange={e => update({mask_bssid:e.target.checked})}/>
      <Input id="retention-days" label="Prazo da limpeza manual (dias)" type="number" required disabled={busy || !ready}
        value={form.manual_retention_days} min={1} max={3650} step={1} onChange={e => update({manual_retention_days:Number(e.target.value)})}/>
      
      <div className="etd-monitor-actions"><Button type="submit" variant="primary" disabled={busy || !ready || !dirty || !valid} icon={<Save size={20} aria-hidden="true"/>}>Salvar preferências</Button></div>
    </form></Section><Section title="Limpeza manual de histórico">
      <div className="etd-r2210-cleanup"><div><p>Remove registros elegíveis anteriores a {dirty ? preferences.data?.manual_retention_days ?? form.manual_retention_days : form.manual_retention_days} dias. Nenhum dado é apagado automaticamente.</p>
      <p className="etd-caption" role="note">A exclusão é irreversível. Registros protegidos pela pesquisa são preservados.</p>
      </div>
      <div className="etd-r2209-actions-end"><Button variant="danger" icon={<Trash2 size={18} aria-hidden="true"/>} disabled={busy||dirty||!ready||!valid} onClick={()=>{setConfirmPurge(false);setPurgeOpen(true);}}>Limpar histórico</Button></div></div>
      <Dialog open={purgeOpen} size="sm" title="Confirmar limpeza de histórico" dismissible={!busy} onOpenChange={v=>{if(!busy){setPurgeOpen(v);setConfirmPurge(false);}}} footer={<><Button variant="secondary" disabled={busy} onClick={()=>{setPurgeOpen(false);setConfirmPurge(false);}}>Cancelar</Button><Button variant="danger" disabled={busy||dirty||!ready||!valid||!confirmPurge} onClick={()=>void purge()}>Excluir registros antigos</Button></>}>
        <p>Remove varreduras finalizadas anteriores a {form.manual_retention_days} dia(s), suas observações e análises vinculadas. Essa ação é irreversível.</p><p>Varreduras vinculadas à pesquisa e varreduras automáticas de perfis com sessões científicas são preservadas.</p>
        <Checkbox label="Confirmo a exclusão dos registros antigos." checked={confirmPurge} disabled={busy||dirty||!ready} onChange={e=>setConfirmPurge(e.target.checked)}/>{failure&&<Notice kind="error">{failure}</Notice>}
      </Dialog>
      {purgeResult && <p role="status">Removidos: {purgeResult.deleted_scans} varreduras, {purgeResult.deleted_observations} observações e {purgeResult.deleted_analyses} análises. Limite UTC: {purgeResult.cutoff_utc}.</p>}
    </Section></div>
  </div>;
}
