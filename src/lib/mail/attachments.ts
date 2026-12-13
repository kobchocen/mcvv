import { readFile } from "node:fs/promises";
import { join } from "node:path";

import { prisma } from "@/lib/db/client";

import {
  isSafeAssetPath,
  parseAttachmentRefs,
  sniffImageType,
  type MailAttachment,
} from "./attachments-core";

export type ResolvedAttachments =
  { ok: true; attachments: MailAttachment[] } | { ok: false; error: string };

/**
 * Načte bajty příloh podle odkazů uložených ve frontě (JSON ze sloupce `attachments`).
 * Chybějící fotka nebo soubor = trvalá chyba e-mailu (e-mail by jinak odešel s rozbitým obrázkem).
 */
export async function resolveAttachments(value: unknown): Promise<ResolvedAttachments> {
  const refs = parseAttachmentRefs(value);
  if (refs.length === 0) return { ok: true, attachments: [] };
  const photoCache = new Map<number, Buffer | null>();
  const attachments: MailAttachment[] = [];
  for (const ref of refs) {
    let content: Buffer | null = null;
    if (ref.type === "photo") {
      if (!photoCache.has(ref.photoId)) {
        const photo = await prisma.photo.findUnique({
          where: { id: ref.photoId },
          select: { image: true, hasImage: true },
        });
        photoCache.set(
          ref.photoId,
          photo?.hasImage && photo.image ? Buffer.from(photo.image) : null,
        );
      }
      content = photoCache.get(ref.photoId) ?? null;
      if (!content) return { ok: false, error: "příloha: fotka " + ref.photoId + " není dostupná" };
    } else if (ref.type === "wrapped") {
      // Dynamický import: next/og se načte jen pro e-maily s kartou.
      const [{ loadWrappedCardData }, { renderWrappedPng }] = await Promise.all([
        import("@/lib/wrapped/load"),
        import("@/lib/wrapped/png"),
      ]);
      const card = await loadWrappedCardData(ref.year, ref.runnerId);
      if (!card) return { ok: false, error: "příloha: karta " + ref.runnerId + " není dostupná" };
      content = await renderWrappedPng(card, ref.variant);
    } else {
      if (!isSafeAssetPath(ref.path)) return { ok: false, error: "příloha: neplatná cesta" };
      try {
        content = await readFile(join(process.cwd(), "public", ref.path));
      } catch {
        return { ok: false, error: "příloha: soubor " + ref.path + " nelze načíst" };
      }
    }
    attachments.push({
      filename: ref.filename,
      contentType: sniffImageType(content),
      content,
      ...(ref.cid ? { cid: ref.cid } : {}),
      ...(ref.inline ? { inline: true } : {}),
    });
  }
  return { ok: true, attachments };
}
