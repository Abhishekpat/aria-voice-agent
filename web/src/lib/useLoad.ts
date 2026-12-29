import { useCallback, useEffect, useState } from "react";

export interface Loaded<T> {
  data: T | null;
  error: string | null;
  reload: () => void;
  /** Replace the data after an action that returned the new version. */
  setData: (data: T) => void;
}

/** Loads data when the page opens, and again when `key` changes. */
export function useLoad<T>(load: () => Promise<T>, key: string): Loaded<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let current = true; // ignore an answer that arrives after the page moved on
    setError(null);
    load().then(
      (result) => { if (current) setData(result); },
      (problem: Error) => { if (current) setError(problem.message); },
    );
    return () => { current = false; };
    // `load` is a new function on every render, so `key` says when it really changed.
  }, [key, attempt]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  return { data, error, reload, setData };
}
