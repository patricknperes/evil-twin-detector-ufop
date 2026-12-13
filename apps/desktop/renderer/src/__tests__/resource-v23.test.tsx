import { act, cleanup, renderHook, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useResource } from '../shared/hooks/useResource';

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>(done => { resolve = done; });
  return { promise, resolve };
}
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Local resource refresh', () => {
  it('reports a synchronous bridge failure without crashing the renderer', async () => {
    const { result } = renderHook(() => useResource<number>(() => { throw new Error('STORAGE_ERROR'); }, []));
    await waitFor(() => expect(result.current.error).toBe('Não foi possível acessar o banco de dados local.'));
    expect(result.current.data).toBeNull();
    expect(result.current.loading).toBe(false);
  });
  it('does not overlap periodic requests while a previous read is pending', async () => {
    vi.useFakeTimers();
    const first = deferred<number>();
    const request = vi.fn().mockReturnValueOnce(first.promise).mockResolvedValue(2);
    const { result } = renderHook(() => useResource<number>(request, [], 5));
    await act(async () => { await vi.advanceTimersByTimeAsync(15000); });
    expect(request).toHaveBeenCalledTimes(1);
    await act(async () => { first.resolve(1); });
    expect(result.current.data).toBe(1);
    await act(async () => { await vi.advanceTimersByTimeAsync(5000); });
    expect(request).toHaveBeenCalledTimes(2);
    expect(result.current.data).toBe(2);
  });
  it('discards a late response from a previous filter', async () => {
    const old = deferred<string>();
    const { result, rerender } = renderHook(({ filter }) => useResource<string>(
      () => filter === 'old' ? old.promise : Promise.resolve('new result'), [filter]), { initialProps: { filter: 'old' } });
    rerender({ filter: 'new' });
    await waitFor(() => expect(result.current.data).toBe('new result'));
    await act(async () => { old.resolve('old result'); });
    expect(result.current.data).toBe('new result');
  });
});
