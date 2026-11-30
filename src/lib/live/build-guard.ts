/**
 * Bezpečné obnovení live obrazovek po nasazení nové verze (A16).
 *
 * Čistá logika bez Reactu a bez prohlížečových API – hook ji jen napojí
 * na `/api/version`, frontu a `sessionStorage`.
 */
import type { BuildInfo } from "@/lib/build-info";

export const LIVE_BUILD_POLL_MS = 60_000;
export const LIVE_BUILD_RELOAD_COOLDOWN_MS = 120_000;
export const LIVE_BUILD_MEMORY_KEY = "mcvv:live-build-reload";

const DEV_REVISIONS = new Set(["", "dev", "local"]);

export type ReloadMemory = {
  revision: string;
  buildNumber: string;
  at: number;
};

export type LiveReloadAction = "none" | "reload" | "banner" | "bannerStuck";

export type LiveReloadInput = {
  /** NODE_ENV klienta / procesu. */
  nodeEnv: string | undefined;
  client: BuildInfo;
  server: BuildInfo;
  hasPendingQueue: boolean;
  isTyping: boolean;
  memory: ReloadMemory | null;
  now: number;
  cooldownMs?: number;
};

export function isDevRevision(revision: string | undefined): boolean {
  return DEV_REVISIONS.has((revision ?? "").trim().toLowerCase());
}

/** Prázdná nebo vývojová identita (local/dev) – auto-reload by jen rušil. */
export function isUsableBuildIdentity(info: BuildInfo): boolean {
  return !isDevRevision(info.revision);
}

/** Auto-reload běží jen v produkčním bundlu s vystavenou revizí. */
export function isLiveBuildGuardEnabled(
  client: BuildInfo,
  nodeEnv: string | undefined = process.env.NODE_ENV,
): boolean {
  return nodeEnv === "production" && isUsableBuildIdentity(client);
}

export function parseBuildInfo(raw: unknown): BuildInfo | null {
  if (!raw || typeof raw !== "object") return null;
  const value = raw as Record<string, unknown>;
  const version = typeof value.version === "string" ? value.version : "";
  const buildNumber = typeof value.buildNumber === "string" ? value.buildNumber : "";
  const revision = typeof value.revision === "string" ? value.revision : "";
  if (!version && !buildNumber && !revision) return null;
  return { version, buildNumber, revision };
}

/** Neúspěšná nebo nečitelná odpověď `/api/version` (včetně offline výpadku) se ignoruje. */
export function serverIdentityFromResponse(ok: boolean, body: unknown): BuildInfo | null {
  if (!ok) return null;
  return parseBuildInfo(body);
}

/** Server nahlásil nový build/revizi oproti právě běžícímu JS bundlu. */
export function isNewDeploy(client: BuildInfo, server: BuildInfo): boolean {
  if (!isUsableBuildIdentity(server)) return false;
  return server.revision !== client.revision || server.buildNumber !== client.buildNumber;
}

export function reloadTargetKey(info: Pick<BuildInfo, "revision" | "buildNumber">): string {
  return `${info.revision}:${info.buildNumber}`;
}

export function readReloadMemory(storage: Pick<Storage, "getItem">): ReloadMemory | null {
  try {
    const raw = storage.getItem(LIVE_BUILD_MEMORY_KEY);
    if (!raw) return null;
    const value = JSON.parse(raw) as Partial<ReloadMemory>;
    if (typeof value.revision !== "string" || typeof value.buildNumber !== "string") return null;
    if (typeof value.at !== "number" || !Number.isFinite(value.at)) return null;
    return { revision: value.revision, buildNumber: value.buildNumber, at: value.at };
  } catch {
    return null;
  }
}

export function writeReloadMemory(storage: Pick<Storage, "setItem">, memory: ReloadMemory): void {
  storage.setItem(LIVE_BUILD_MEMORY_KEY, JSON.stringify(memory));
}

/**
 * Ochrana proti smyčce: stejný cílový build už se auto-reloadoval,
 * nebo od posledního reloadu ještě neuplynul odstup (výchozí 2 min).
 */
export function canAutoReload(
  memory: ReloadMemory | null,
  target: Pick<BuildInfo, "revision" | "buildNumber">,
  now: number,
  cooldownMs: number = LIVE_BUILD_RELOAD_COOLDOWN_MS,
): boolean {
  if (!memory) return true;
  if (reloadTargetKey(memory) === reloadTargetKey(target)) return false;
  if (now - memory.at < cooldownMs) return false;
  return true;
}

export function isEditingDraftInput(
  el: {
    tagName?: string;
    type?: string;
    value?: string;
  } | null,
): boolean {
  if (!el?.tagName) return false;
  const tag = el.tagName.toUpperCase();
  if (tag !== "INPUT" && tag !== "TEXTAREA") return false;
  if (tag === "INPUT") {
    const type = (el.type ?? "text").toLowerCase();
    if (
      type !== "text" &&
      type !== "search" &&
      type !== "tel" &&
      type !== "url" &&
      type !== "email" &&
      type !== "number" &&
      type !== "password" &&
      type !== ""
    ) {
      return false;
    }
  }
  return (el.value ?? "").trim().length > 0;
}

export function decideLiveReload(input: LiveReloadInput): LiveReloadAction {
  if (!isLiveBuildGuardEnabled(input.client, input.nodeEnv)) return "none";
  if (!isNewDeploy(input.client, input.server)) return "none";
  if (input.hasPendingQueue || input.isTyping) return "banner";
  const cooldown = input.cooldownMs ?? LIVE_BUILD_RELOAD_COOLDOWN_MS;
  if (!canAutoReload(input.memory, input.server, input.now, cooldown)) {
    return "bannerStuck";
  }
  return "reload";
}
