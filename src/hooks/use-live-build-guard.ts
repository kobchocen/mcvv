"use client";

import { useCallback, useEffect, useRef, useState } from "react";

import { getBundledBuildInfo, type BuildInfo } from "@/lib/build-info";
import {
  LIVE_BUILD_POLL_MS,
  decideLiveReload,
  isEditingDraftInput,
  isLiveBuildGuardEnabled,
  readReloadMemory,
  serverIdentityFromResponse,
  writeReloadMemory,
  type LiveReloadAction,
} from "@/lib/live/build-guard";

export type LiveBuildGuardState = {
  showBanner: boolean;
  bannerKind: "banner" | "bannerStuck";
  reloadNow: () => void;
};

function activeDraft(): boolean {
  const el = document.activeElement;
  if (!(el instanceof HTMLInputElement) && !(el instanceof HTMLTextAreaElement)) return false;
  return isEditingDraftInput({ tagName: el.tagName, type: el.type, value: el.value });
}

/**
 * Hlídá `/api/version` na live obrazovkách a bezpečně obnoví stránku po novém nasazení.
 * V dev režimu neběží. Při neprázdné frontě nebo rozepsaném poli jen ukáže lištu.
 */
export function useLiveBuildGuard(
  options: { hasPendingQueue?: boolean } = {},
): LiveBuildGuardState {
  const hasPendingQueue = options.hasPendingQueue ?? false;
  const pendingRef = useRef(hasPendingQueue);

  const [action, setAction] = useState<LiveReloadAction>("none");
  const serverRef = useRef<BuildInfo | null>(null);
  const client = getBundledBuildInfo();
  const enabled = isLiveBuildGuardEnabled(client, process.env.NODE_ENV);

  const reloadNow = useCallback(() => {
    const server = serverRef.current;
    if (server) {
      writeReloadMemory(sessionStorage, {
        revision: server.revision,
        buildNumber: server.buildNumber,
        at: Date.now(),
      });
    }
    window.location.reload();
  }, []);

  const evaluate = useCallback(
    (server: BuildInfo) => {
      serverRef.current = server;
      const next = decideLiveReload({
        nodeEnv: process.env.NODE_ENV,
        client,
        server,
        hasPendingQueue: pendingRef.current,
        isTyping: activeDraft(),
        memory: readReloadMemory(sessionStorage),
        now: Date.now(),
      });
      if (next === "reload") {
        writeReloadMemory(sessionStorage, {
          revision: server.revision,
          buildNumber: server.buildNumber,
          at: Date.now(),
        });
        window.location.reload();
        return;
      }
      setAction(next);
    },
    [client],
  );

  useEffect(() => {
    if (!enabled) return;

    let cancelled = false;
    let focusTimer = 0;

    const check = async () => {
      try {
        const response = await fetch("/api/version", { cache: "no-store" });
        const body: unknown = await response.json().catch(() => null);
        if (cancelled) return;
        const server = serverIdentityFromResponse(response.ok, body);
        if (!server) return;
        evaluate(server);
      } catch {
        // offline / síťová chyba – zkusíme znovu při dalším intervalu nebo online
      }
    };

    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    const onOnline = () => void check();
    const onFocusIn = () => {
      if (serverRef.current) evaluate(serverRef.current);
    };
    const onFocusOut = () => {
      // focusout hoří, než activeElement přejde pryč – zkontroluj v dalším tiknutí
      window.clearTimeout(focusTimer);
      focusTimer = window.setTimeout(() => {
        if (!cancelled && serverRef.current) evaluate(serverRef.current);
      }, 0);
    };

    void check();
    const id = window.setInterval(() => void check(), LIVE_BUILD_POLL_MS);
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("online", onOnline);
    document.addEventListener("focusin", onFocusIn);
    document.addEventListener("focusout", onFocusOut);

    return () => {
      cancelled = true;
      window.clearInterval(id);
      window.clearTimeout(focusTimer);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("online", onOnline);
      document.removeEventListener("focusin", onFocusIn);
      document.removeEventListener("focusout", onFocusOut);
    };
  }, [enabled, evaluate]);

  useEffect(() => {
    pendingRef.current = hasPendingQueue;
  }, [hasPendingQueue]);

  // Fronta se vyprázdnila (nebo zase naplnila) – rozhodni hned, ne až za 60 s.
  useEffect(() => {
    if (!enabled || !serverRef.current) return;
    evaluate(serverRef.current);
  }, [enabled, evaluate, hasPendingQueue]);

  const showBanner = action === "banner" || action === "bannerStuck";
  return {
    showBanner,
    bannerKind: action === "bannerStuck" ? "bannerStuck" : "banner",
    reloadNow,
  };
}
