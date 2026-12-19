/** Public canonical origin of the site (sitemap, robots). */
export const DEFAULT_SITE_URL = "https://mcvv.org";

/** SITE_URL from env (http/https origin) or https://mcvv.org; never a trailing slash. */
export function siteUrl(env: Record<string, string | undefined> = process.env): string {
  const raw = env.SITE_URL?.trim();
  if (raw) {
    try {
      const url = new URL(raw);
      if (url.protocol === "https:" || url.protocol === "http:") return url.origin;
    } catch {
      // fall through to default
    }
  }
  return DEFAULT_SITE_URL;
}

/**
 * Veřejná adresa prostředí pro absolutní URL metadat (`metadataBase`, obrázky z
 * `opengraph-image`). SITE_URL, jinak AUTH_ORIGIN (na PROD https://mcvv.org, na STG
 * https://dev.mcvv.org), jinak výchozí https://mcvv.org.
 */
export function publicOrigin(env: Record<string, string | undefined> = process.env): string {
  for (const raw of [env.SITE_URL, env.AUTH_ORIGIN]) {
    const origin = httpOrigin(raw);
    if (origin) return origin;
  }
  return DEFAULT_SITE_URL;
}

function httpOrigin(raw: string | undefined): string | null {
  if (!raw?.trim()) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url.origin : null;
  } catch {
    return null;
  }
}
