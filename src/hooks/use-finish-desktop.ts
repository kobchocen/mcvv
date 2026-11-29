import * as React from "react";

import { FINISH_DESKTOP_QUERY } from "@/lib/live/finish-layout";

/**
 * PC rozložení cílových stanic (Stopky, Čísla): myš / trackpad a šířka od 1024 px.
 * Mobil a tablet (hrubý pointer) mají vlastní rozložení s klávesnicí na displeji.
 * Na serveru a při hydrataci false, rozložení se přepne hned po načtení.
 */
export function useFinishDesktopLayout() {
  const subscribe = React.useCallback((onStoreChange: () => void) => {
    const mql = window.matchMedia(FINISH_DESKTOP_QUERY);
    mql.addEventListener("change", onStoreChange);
    return () => mql.removeEventListener("change", onStoreChange);
  }, []);
  const getSnapshot = React.useCallback(() => window.matchMedia(FINISH_DESKTOP_QUERY).matches, []);
  const getServerSnapshot = React.useCallback(() => false, []);
  return React.useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);
}
