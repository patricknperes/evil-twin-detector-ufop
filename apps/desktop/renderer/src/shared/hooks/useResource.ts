import { useEffect, useRef, useState, type DependencyList } from 'react';
import { errorMessage } from '../utils/errorMessage';

/** Refreshes the current query only; rejects late results from previous filters/pages. */
export function useResource<T>(
  request: () => Promise<T>, dependencies: DependencyList, refreshSeconds = 15,
): { data: T | null; loading: boolean; error: string | null; reload: () => void } {
  const requestRef = useRef(request);
  requestRef.current = request;
  const [data, setData] = useState<T | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    let live = true;
    let pending = false;
    setData(null);
    setLoading(true);
    setError(null);
    const load = async () => {
      if (!live || pending) return;
      pending = true;
      try {
        const value = await requestRef.current();
        if (!live) return;
        setData(value);
        setLoading(false);
        setError(null);
      } catch (failure) {
        if (!live) return;
        setLoading(false);
        setError(errorMessage(failure));
      } finally { pending = false; }
    };
    void load();
    const timer = window.setInterval(load, Math.max(5, refreshSeconds) * 1000);
    return () => { live = false; window.clearInterval(timer); };
  // dependencies are supplied by the caller; revision forces an explicit reload.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [...dependencies, refreshSeconds, revision]);
  return { data, loading, error, reload: () => setRevision(value => value + 1) };
}

