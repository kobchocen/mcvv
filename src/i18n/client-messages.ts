import type { AbstractIntlMessages } from "next-intl";

/**
 * Klíče překladů potřebné klientskými komponentami na veřejných stránkách (hlavička,
 * přepínač jazyka a tématu, odpočet na homepage, indikace načítání Souboje, potvrzovací dialog).
 * Ostatní rozsáhlé sekce (Admin, CashDesk, Finish, …) dostávají přes ScopedClientMessages
 * jen příslušné stránky, takže na veřejném webu necestuje ~240 KB nepoužitých textů.
 */
export const GLOBAL_CLIENT_MESSAGE_PATHS = [
  "LanguageSwitcher",
  "ThemeToggle",
  "ConfirmDialog",
  "LiveBuild",
  "Home.hero",
  "Runner.duel.loading",
] as const;

export type ScopedClientNamespace =
  | "Admin"
  | "CashDesk"
  | "Dobeh"
  | "Finish"
  | "Leader"
  | "OnlineResults"
  | "Predstart"
  | "Prestarter"
  | "Record"
  | "Resultboard"
  | "ResultboardSettings"
  | "Simulation"
  | "Speaker"
  | "Splits"
  | "Starter"
  | "Teams";

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function copyPath(
  source: Record<string, unknown>,
  target: Record<string, unknown>,
  dotPath: string,
): void {
  const parts = dotPath.split(".");
  let src: unknown = source;
  for (const part of parts) {
    if (!isRecord(src) || !(part in src)) return;
    src = src[part];
  }
  let dst = target;
  for (let i = 0; i < parts.length - 1; i++) {
    const part = parts[i];
    if (!isRecord(dst[part])) {
      dst[part] = {};
    }
    dst = dst[part] as Record<string, unknown>;
  }
  dst[parts[parts.length - 1]] = src;
}

/**
 * Vybere jen překlady pro klientské komponenty (globální základ + případné sekce pro danou routu).
 * Zachovává strukturu pro NextIntlClientProvider.
 */
export function pickClientMessages(
  messages: AbstractIntlMessages,
  extraNamespaces: readonly ScopedClientNamespace[] = [],
): AbstractIntlMessages {
  const source = messages as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const path of GLOBAL_CLIENT_MESSAGE_PATHS) {
    copyPath(source, out, path);
  }
  for (const ns of extraNamespaces) {
    if (ns in source) {
      out[ns] = source[ns];
    }
  }
  return out as AbstractIntlMessages;
}
