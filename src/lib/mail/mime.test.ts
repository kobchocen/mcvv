import assert from "node:assert/strict";
import { test } from "node:test";

import { buildRawMime } from "./mime";

test("raw MIME has an HTML body with an inline image and a separate attachment", async () => {
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4]);
  const raw = Buffer.from(
    await buildRawMime({
      from: "MCVV <noreply@mcvv.org>",
      to: "jana@example.com",
      subject: "Fotky z 34. ročníku MCVV jsou venku",
      html: '<p>Ahoj</p><img src="cid:foto-1">',
      text: "Ahoj",
      attachments: [
        {
          filename: "foto.jpg",
          contentType: "image/jpeg",
          content: jpeg,
          cid: "foto-1",
          inline: true,
        },
        { filename: "foto.jpg", contentType: "image/jpeg", content: jpeg },
      ],
    }),
  ).toString("utf8");
  assert.match(raw, /multipart\/mixed/);
  assert.match(raw, /multipart\/related/);
  assert.match(raw, /multipart\/alternative/);
  assert.match(raw, /Content-ID: <foto-1>/);
  assert.match(raw, /Content-Disposition: inline/);
  assert.match(raw, /Content-Disposition: attachment/);
  assert.match(raw, /To: jana@example\.com/);
  assert.match(raw, /Subject: =\?UTF-8\?/);
});
