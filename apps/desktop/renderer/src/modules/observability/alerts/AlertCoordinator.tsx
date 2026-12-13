import { createContext, useCallback, useContext, useRef, useState, type ReactNode } from 'react';
import type { AlertEvent } from '@etd/contracts';
export type AlertTransition = 'ACKNOWLEDGED' | 'DISMISSED';
function useController() {
  const [revision, setRevision] = useState(0);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);
  const refresh = useCallback(() => setRevision(v => v + 1), []);
  const handle = useCallback(async (alert: AlertEvent, state: AlertTransition): Promise<boolean> => {
    if (lock.current || alert.state !== 'NEW') return false;
    lock.current = true; setBusy(true);
    try {
      await window.etd.handleAlert({alert_id: alert.alert_id, state});
      return true;
    } finally {
      // Also refresh after conflict or failure: the server may have changed the alert.
      lock.current = false; setBusy(false); refresh();
    }
  }, [refresh]);
  return {revision, busy, refresh, handle};
}
const Context = createContext<ReturnType<typeof useController> | null>(null);
export function AlertCoordinator({children}: {children: ReactNode}) {
  const controller = useController();
  return <Context.Provider value={controller}>{children}</Context.Provider>;
}
export function useAlertCoordinator() {
  const shared = useContext(Context);
  const local = useController(); // Standalone observability screen/test still works.
  return shared ?? local;
}
