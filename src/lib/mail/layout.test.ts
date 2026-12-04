import assert from "node:assert/strict";
import { test } from "node:test";

import { officialLogoEmailUrl } from "@/lib/print/official-logo-shared";

import { renderBrandedEmail, renderTransactionalEmail } from "./layout";

test("transactional e-mail has branded HTML and a text fallback with the link", () => {
  const url = "https://mcvv.org/api/auth/verify?token=abc&locale=cs";
  const { html, text } = renderTransactionalEmail({
    subject: "Ověření e-mailu",
    locale: "cs",
    site: "https://mcvv.org",
    paragraphs: ["Ahoj <script>"],
    action: { label: "Ověřit e-mail", url },
  });
  assert.match(html, /<!doctype html>/);
  assert.match(html, /border-bottom:4px solid #e2531c/);
  assert.match(
    html,
    /<img src="https:\/\/mcvv\.org\/images\/logo\/mcvv-logo-barevne-na-tmave\.png"/,
  );
  assert.doesNotMatch(html, /data:image|base64|cid:/);
  assert.equal(
    officialLogoEmailUrl("https://mcvv.org"),
    "https://mcvv.org/images/logo/mcvv-logo-barevne-na-tmave.png",
  );
  assert.match(html, /Ahoj &lt;script&gt;/);
  assert.match(html, /token=abc&amp;locale=cs/);
  assert.doesNotMatch(html, /<script\b/i);
  assert.match(text, /Ověřit e-mail: https:\/\/mcvv\.org\/api\/auth\/verify\?token=abc&locale=cs/);
});

test("branded e-mail header uses the same hosted official logo", () => {
  const { html } = renderBrandedEmail({
    subject: "Potvrzení",
    site: "https://mcvv.org",
    htmlBlocks: ["<p>Ahoj</p>"],
    text: "Ahoj",
  });
  assert.match(
    html,
    /<img src="https:\/\/mcvv\.org\/images\/logo\/mcvv-logo-barevne-na-tmave\.png"/,
  );
  assert.doesNotMatch(html, /data:image|base64|cid:/);
});

test("branded organizer e-mail mentions Instagram, X, Facebook and the Strava club", () => {
  const { html, text } = renderBrandedEmail({
    subject: "Potvrzení",
    site: "https://mcvv.org",
    htmlBlocks: ["<p>Ahoj</p>"],
    text: "Ahoj",
  });
  assert.match(html, /instagram\.com\/velkaveranda/);
  assert.match(html, /x\.com\/velkaveranda/);
  assert.match(html, /facebook\.com\/MalaCenaVelkeVerandy/);
  assert.match(html, /strava\.com\/clubs\/mcvv/);
  assert.match(html, /Malá cena Velké Verandy \(MCVV\)/);
  assert.match(text, /instagram\.com\/velkaveranda/);
  assert.match(text, /x\.com\/velkaveranda/);
  assert.match(text, /facebook\.com\/MalaCenaVelkeVerandy/);
  assert.match(text, /strava\.com\/clubs\/mcvv/);
  assert.match(text, /Malá cena Velké Verandy \(MCVV\)/);
});

test("footerHtml and footerText go into a single footer block and do not repeat the default reason", () => {
  const { html, text } = renderBrandedEmail({
    subject: "Startovní listina",
    site: "https://www.mcvv.org",
    htmlBlocks: ["<p>Ahoj</p>"],
    text: "Ahoj",
    footerHtml:
      'Tento e-mail ti posíláme, protože jsi na startovní listině MCVV nebo máš na <a href="https://www.mcvv.org" style="color:#5d6d63">mcvv.org</a> přihlášeného běžce.',
    footerText:
      "Tento e-mail ti posíláme, protože jsi na startovní listině MCVV nebo máš na mcvv.org přihlášeného běžce.",
    informal: true,
  });
  assert.equal(
    (html.match(/Tento e-mail ti posíláme, protože jsi na startovní listině MCVV/g) ?? []).length,
    1,
  );
  assert.equal(
    (text.match(/Tento e-mail ti posíláme, protože jsi na startovní listině MCVV/g) ?? []).length,
    1,
  );
  assert.doesNotMatch(html, /jste se přihlásili na závod MCVV/);
  assert.match(html, /background:#f7f9f6/);
  assert.match(html, /Sleduj Velkou Verandu/);
  assert.match(
    text,
    /--\nTento e-mail ti posíláme, protože jsi na startovní listině MCVV nebo máš na mcvv\.org přihlášeného běžce\.\nMCVV · Malá cena Velké Verandy/,
  );
});
