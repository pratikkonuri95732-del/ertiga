import { useEffect, useRef, useState } from 'react';
import { subscribeStore } from './localStore';

/**
 * Reactive React hook that re-runs a localStorage database query whenever
 * any table in localStore mutates (or updates from another tab).
 */
export function useLiveQuery<T>(querier: () => Promise<T> | T, deps: ReadonlyArray<unknown> = []): T | undefined {
  const [result, setResult] = useState<T | undefined>(undefined);
  const [tick, setTick] = useState(0);
  const querierRef = useRef(querier);
  querierRef.current = querier;

  useEffect(() => {
    return subscribeStore(() => {
      setTick((t) => t + 1);
    });
  }, []);

  useEffect(() => {
    let active = true;
    Promise.resolve(querierRef.current())
      .then((value) => {
        if (active) setResult(value);
      })
      .catch(() => {
        // ignore stale query error
      });
    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tick, ...deps]);

  return result;
}
