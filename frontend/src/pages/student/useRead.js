import { useEffect, useState } from "react";
import api from "../../services/apiClient";

/** Loads one address for the signed-in pupil, with retry. An empty path loads nothing. */
export function useRead(path) {
  const [state, setState] = useState({ loading: true, data: null, error: null });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!path) {
      setState({ loading: false, data: null, error: null });
      return undefined;
    }
    const cancel = new AbortController();
    setState({ loading: true, data: null, error: null });
    api.get(path, { signal: cancel.signal })
      .then((response) => { if (!cancel.signal.aborted) setState({ loading: false, data: response.data, error: null }); })
      .catch((error) => { if (!cancel.signal.aborted) setState({ loading: false, data: null, error: error.response?.data?.message || "Cannot load this information. Check your connection." }); });
    return () => cancel.abort();
  }, [path, attempt]);

  return { ...state, retry: () => setAttempt((count) => count + 1) };
}
