import type { DesktopBridge } from '../../electron/preload';

declare global {
  interface Window { readonly etd: DesktopBridge }
}
export {};
