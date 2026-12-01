/**
 * Pomocníci pro avatar v hlavičce: iniciály a bezpečná https URL z Google profilu.
 */

const AVATAR_URL_MAX_LENGTH = 512;

/** První a poslední iniciála jména (např. „Pavel Švadlena“ → „PŠ“). */
export function initialsFromName(name: string): string {
  const parts = name
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .map((part) => [...part][0])
    .filter((letter): letter is string => Boolean(letter));
  if (parts.length === 0) {
    return "?";
  }
  const first = parts[0]!;
  const last = parts.length > 1 ? parts[parts.length - 1]! : "";
  return `${first}${last}`.toLocaleUpperCase("cs-CZ");
}

/** Přijme jen absolutní https URL do délky sloupce `avatar_url`. */
export function sanitizeAvatarUrl(raw: unknown): string | null {
  if (typeof raw !== "string") {
    return null;
  }
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > AVATAR_URL_MAX_LENGTH) {
    return null;
  }
  try {
    const url = new URL(trimmed);
    if (url.protocol !== "https:") {
      return null;
    }
    if (url.username || url.password) {
      return null;
    }
    return url.href;
  } catch {
    return null;
  }
}
