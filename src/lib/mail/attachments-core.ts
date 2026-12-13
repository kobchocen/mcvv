/**
 * Přílohy a inline obrázky e-mailů ve frontě (čistá logika bez DB a bez disku).
 *
 * Fronta (`mcvv_mail_queue`) neukládá bajty příloh, jen odkazy (`MailAttachmentRef`). Bajty se
 * načtou až při odeslání: fotka z `mcvv_fotky` nebo statický soubor z `public/images/mail`.
 */

export type MailAttachmentRef =
  | {
      type: "photo";
      photoId: number;
      filename: string;
      /** Content-ID bez `cid:`; spolu s `inline` jde o obrázek vložený do těla. */
      cid?: string;
      inline?: boolean;
    }
  | {
      type: "asset";
      /** Cesta uvnitř `public/` (jen `images/mail/…`). */
      path: string;
      filename: string;
      cid?: string;
      inline?: boolean;
    }
  | {
      /** Karta MCVV Wrapped běžce, PNG se vykreslí až při odeslání. */
      type: "wrapped";
      runnerId: string;
      year: number;
      variant: "A" | "B" | "C" | "D";
      filename: string;
      cid?: string;
      inline?: boolean;
    };

export type MailAttachment = {
  filename: string;
  contentType: string;
  content: Buffer;
  cid?: string;
  inline?: boolean;
};

export const MAIL_ASSET_PREFIX = "images/mail/";

const CID_RE = /^[A-Za-z0-9._-]{1,60}$/;

export function isSafeAssetPath(path: string): boolean {
  return (
    path.startsWith(MAIL_ASSET_PREFIX) &&
    !path.includes("..") &&
    !path.includes("\\") &&
    /^[A-Za-z0-9._/-]+$/.test(path)
  );
}

/** Zvaliduje JSON ze sloupce `attachments`; neplatné položky zahodí. */
export function parseAttachmentRefs(value: unknown): MailAttachmentRef[] {
  if (!Array.isArray(value)) return [];
  const out: MailAttachmentRef[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== "object") continue;
    const item = raw as Record<string, unknown>;
    const filename = typeof item.filename === "string" ? item.filename.slice(0, 120) : "";
    if (!filename || /[\r\n/\\]/.test(filename)) continue;
    const cid = typeof item.cid === "string" && CID_RE.test(item.cid) ? item.cid : undefined;
    const inline = item.inline === true;
    if (item.type === "photo") {
      const photoId = item.photoId;
      if (typeof photoId !== "number" || !Number.isInteger(photoId) || photoId <= 0) continue;
      out.push({
        type: "photo",
        photoId,
        filename,
        ...(cid ? { cid } : {}),
        ...(inline ? { inline } : {}),
      });
    } else if (item.type === "wrapped") {
      const { runnerId, year, variant } = item;
      if (typeof runnerId !== "string" || !/^\d{8}$/.test(runnerId)) continue;
      if (typeof year !== "number" || !Number.isInteger(year)) continue;
      if (variant !== "A" && variant !== "B" && variant !== "C" && variant !== "D") continue;
      out.push({
        type: "wrapped",
        runnerId,
        year,
        variant,
        filename,
        ...(cid ? { cid } : {}),
        ...(inline ? { inline } : {}),
      });
    } else if (item.type === "asset") {
      if (typeof item.path !== "string" || !isSafeAssetPath(item.path)) continue;
      out.push({
        type: "asset",
        path: item.path,
        filename,
        ...(cid ? { cid } : {}),
        ...(inline ? { inline } : {}),
      });
    }
  }
  return out;
}

export function sniffImageType(buffer: Uint8Array): string {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return "image/jpeg";
  }
  if (
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return "image/png";
  }
  if (buffer.length >= 3 && buffer[0] === 0x47 && buffer[1] === 0x49 && buffer[2] === 0x46) {
    return "image/gif";
  }
  return "application/octet-stream";
}

export function attachmentRefsEqual(a: MailAttachmentRef[], b: MailAttachmentRef[]): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}
