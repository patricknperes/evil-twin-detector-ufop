import { Capacitor, registerPlugin } from '@capacitor/core';
import type { WifiObservation, ScanSession, DetectionResult } from '@etd/contracts';

export interface ScanRecord extends ScanSession {
  total_observations: number;
  cached_results: boolean;
  collector_notes: string[];
}
export interface MobilePerformance {
  scan_id:string;requested_at_utc:string;scan_duration_ms:number|null;
  normalization_ms:number|null;analysis_pipeline_ms:number|null;
  persistence_ms:number|null;end_to_end_ms:number|null;
  process_cpu_delta_ms:number|null;memory_pss_bytes:number|null;
  observation_count:number;
}
export interface MobileSettings { periodic_enabled: boolean; interval_seconds: number; mask_bssid: boolean; manual_retention_days: number }
export interface NativeDiagnostic {
  sdk: number; wifi_enabled: boolean; location_enabled: boolean;
  fine_location_granted: boolean; nearby_wifi_granted: boolean;
  native_database: string; last_scan_at_utc: string | null;
  inference_status: string; model_reason: string;
}
export interface MobileDashboard {
  scan_count: number; observation_count: number; suspicion_count: number;
  inconclusive_count: number; last_scan_at_utc: string | null;
}
export interface ModelState {
  status: string; reason: string; model_id: string | null;
  model_version: string | null; feature_schema_version: string | null;
}
export type Page<T> = { items: T[]; total: number; limit: number; offset: number };
export interface ScanPageDetail { scan: ScanRecord; observations: WifiObservation[]; analyses: DetectionResult[] }
export interface NativeApp {
  bindIdentity(input:{accountId:string;trustUntilUtc:string;accessToken?:string;projectUrl:string;publishableKey:string}):Promise<void>;
  unbindIdentity():Promise<void>;
  secureGet(input: {key:string}):Promise<{value:string|null}>;
  secureSet(input: {key:string;value:string}):Promise<void>;
  secureDelete(input: {key:string}):Promise<void>;
  secureClear():Promise<void>;
  openAuthUrl(input: {url:string}):Promise<void>;
  diagnostics(): Promise<NativeDiagnostic>;
  requestWifiPermissions(): Promise<{fine_location_granted: boolean; nearby_wifi_granted: boolean}>;
  scan(options?: { source?: 'MANUAL' | 'PERIODIC' }): Promise<ScanPageDetail>;
  dashboard(): Promise<MobileDashboard>;
  performance(args?:{limit?:number;offset?:number}):Promise<Page<MobilePerformance>>;
  listScans(args?: { limit?: number; offset?: number }): Promise<Page<ScanRecord>>;
  getScan(args: { scanId: string }): Promise<ScanPageDetail>;
  listObservations(args?: {limit?: number;offset?: number; query?: string}): Promise<Page<WifiObservation>>;
  listAnalyses(args?: {limit?: number;offset?: number}): Promise<Page<DetectionResult>>;
  modelState(): Promise<ModelState>;
  getSettings(): Promise<MobileSettings>;
  setSettings(value: MobileSettings): Promise<MobileSettings>;
  clearHistory(args: { confirmed: true }): Promise<{ deleted_scans: number }>;
  purgeHistory(args: { confirmed: true; days: number }): Promise<{ deleted_scans: number }>;
}
export const isAndroidNative = (): boolean => Capacitor.getPlatform() === 'android' && Capacitor.isNativePlatform();
export const mobile = registerPlugin<NativeApp>('EtdNative');
export const readableError = (err: unknown): string => {
  if (err && typeof err === 'object' && 'code' in err && typeof err.code === 'string') {
    const code = err.code;
    const known: Record<string, string> = {
      LOCATION_PERMISSION_DENIED: 'Permissão de localização precisa necessária para ler resultados Wi-Fi.',
      NEARBY_WIFI_DENIED: 'Permissão de dispositivos próximos necessária para iniciar varreduras.',
      LOCATION_DISABLED: 'Ative a localização nas configurações do Android.',
      WIFI_DISABLED: 'Ative o Wi-Fi do dispositivo.',
      SCAN_IN_PROGRESS: 'Já existe uma varredura em andamento.',
      SCAN_THROTTLED: 'O Android limitou a frequência das varreduras. Tente novamente depois.',
      DATABASE_ERROR: 'Não foi possível acessar o histórico local.',
      AUTH_REQUIRED: 'É necessário autenticar novamente para acessar os dados locais.',
      AUTH_SESSION_EXPIRED: 'A autorização local expirou. Reconecte-se e faça login.',
      AUTH_NATIVE_REVERIFY_REQUIRED: 'A sessão precisa ser validada novamente com internet.',
      AUTH_OFFLINE_NO_TRUST: 'Não há uma sessão offline previamente validada neste aparelho.',
      RECORD_NOT_FOUND: 'Registro não encontrado.',
      RETENTION_DAYS_OUT_OF_RANGE: 'Escolha um período de retenção entre 1 e 3650 dias.',
      CONFIRMATION_REQUIRED: 'Confirme a exclusão antes de continuar.'
    };
    return known[code] || `Falha operacional: ${code}`;
  }
  return 'Não foi possível concluir a operação. Consulte os diagnósticos.';
};
