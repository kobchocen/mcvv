import MailComposer from "nodemailer/lib/mail-composer";

import type { MailAttachment } from "./attachments-core";

export type RawMimeInput = {
  from: string;
  to: string;
  subject: string;
  html: string;
  text: string;
  replyTo?: string;
  headers?: Record<string, string>;
  attachments: MailAttachment[];
};

/**
 * Sestaví MIME zprávu (multipart/mixed ⊃ related ⊃ alternative) pro SES `Raw›.
 * Obrázek s `cid› + `inline› patří do těla, ostatní jsou běžné přílohy.
 */
export async function buildRawMime(input: RawMimeInput): Promise<Uint8Array> {
  const composer = new MailComposer({
    from: input.from,
    to: input.to,
    subject: input.subject,
    text: input.text,
    html: input.html,
    ...(input.replyTo ? { replyTo: input.replyTo } : {}),
    ...(input.headers ? { headers: input.headers } : {}),
    attachments: input.attachments.map((a) => ({
      filename: a.filename,
      content: a.content,
      contentType: a.contentType,
      ...(a.cid ? { cid: a.cid } : {}),
      contentDisposition: a.inline ? ("inline" as const) : ("attachment" as const),
    })),
  });
  const buffer = await new Promise<Buffer>((resolve, reject) => {
    composer.compile().build((error, message) => (error ? reject(error) : resolve(message)));
  });
  return new Uint8Array(buffer);
}
