import { useCallback, useEffect, useState } from "react";

/**
 * Loads data for a page. When `deps` change it starts over (the loader shows
 * again); `reload()` fetches again while keeping what is on screen.
 */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data: T | null; error: unknown }>({ data: null, error: null });
  const run = useCallback((reset: boolean) => {
    let live = true;
    if (reset) setState({ data: null, error: null });
    load().then(
      (data) => live && setState({ data, error: null }),
      (error) => live && setState((s) => ({ data: reset ? null : s.data, error })),
    );
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(() => run(true), [run]);
  return { ...state, ready: state.data !== null || state.error !== null, reload: () => void run(false) };
}
