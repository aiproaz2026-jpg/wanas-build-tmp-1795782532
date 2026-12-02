import { useCallback, useEffect, useRef } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";

/**
 * Catch-up for live screens. Realtime events that arrive while the app is in the background or the
 * socket is reconnecting are never replayed, so every live list reloads when:
 *  - the screen comes back into focus (not on the first focus, the screen already loads itself),
 *  - the app returns to the foreground,
 *  - a safety poll fires while the screen is focused and the app is active.
 */
export function useResync(reload: () => void | Promise<void>, pollMs = 25000) {
  const fn = useRef(reload);
  fn.current = reload;
  const first = useRef(true);
  const focused = useRef(false);
  const run = useCallback(() => { try { void fn.current(); } catch { /* best effort */ } }, []);

  useFocusEffect(useCallback(() => {
    focused.current = true;
    if (first.current) first.current = false; else run();
    const t = pollMs > 0 ? setInterval(() => { if (AppState.currentState === "active") run(); }, pollMs) : null;
    return () => { focused.current = false; if (t) clearInterval(t); };
  }, [run, pollMs]));

  useEffect(() => {
    const sub = AppState.addEventListener("change", (s) => { if (s === "active" && focused.current) run(); });
    return () => sub.remove();
  }, [run]);
}

/** Subscribe callback that reloads on every (re)subscribe and reports channel trouble. */
export function onChannelStatus(reload: () => void, onTrouble?: () => void) {
  let seen = false;
  return (status: string) => {
    if (status === "SUBSCRIBED") { if (seen) reload(); seen = true; }
    else if (status === "CHANNEL_ERROR" || status === "TIMED_OUT" || status === "CLOSED") onTrouble?.();
  };
}
