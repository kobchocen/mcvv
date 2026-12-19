import assert from "node:assert/strict";
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

import { shownNowMs, tickDelayMs } from "@/hooks/use-live-snapshot";

import { SIM_ERROR_HEADERS, SIM_HEADERS, simAccess } from "./access-core";
import { simApiUrl, simOnlineHref, simTickMs, withSimParam } from "./client-core";
import { simTitle } from "./page";
import type { SimToken } from "./token-core";

/**
 * Hlídač „nic veřejně“ pro zpětnou simulaci: veřejné stránky, API a cache o simulaci nevědí,
 * sdílené obrazovky (komponenty použité i veřejně) smí ze simulace jen adresy a hodiny
 * (`client-core`), data dostane jen přihlášený admin přes `/api/sim/*` a stránky s `?sim=`,
 * odpovědi nikdy nejdou do sdílené cache ani vyhledávačů.
 */

const ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const read = (path: string) => readFileSync(join(ROOT, path), "utf8");
const walk = (dir: string): string[] =>
  readdirSync(join(ROOT, dir)).flatMap((name) => {
    const path = dir + "/" + name;
    if (statSync(join(ROOT, path)).isDirectory()) return walk(path);
    return /\.(ts|tsx)$/.test(name) ? [path] : [];
  });

const SIM_ANY = /["']@\/lib\/sim\/|mcvv-sim-online-results-page|mcvv-sim-frame/;

/** Veřejné stránky, API a výstupy – o simulaci nesmí vědět vůbec. */
const PUBLIC = [
  ...walk("src/app/api/live"),
  ...walk("src/app/[locale]/vysledky"),
  ...walk("src/app/[locale]/results"),
  "src/components/templates/mcvv-online-results-page.tsx",
  "src/lib/live/online-results.ts",
  "src/lib/live/speaker.ts",
  "src/lib/live/resultboard.ts",
  "src/lib/live/test-preview-caches.ts",
  "src/app/sitemap.ts",
  "src/app/robots.ts",
  "src/app/[locale]/bezec/[id]/souboj/[id2]/opengraph-image.tsx",
];

/** Moduly simulace s daty nebo serverem – nikdy do komponent sdílených s veřejnou částí. */
const SERVER_SIM = ["context", "data", "snapshot", "start", "page", "response", "token"];

describe("simulace – nic veřejně", () => {
  it("veřejné stránky, API a cache simulaci neimportují", () => {
    assert.ok(PUBLIC.length > 15, "chybí veřejné moduly");
    for (const path of PUBLIC) assert.equal(SIM_ANY.test(read(path)), false, path);
  });

  it("sdílené obrazovky berou ze simulace jen client-core (žádná data)", () => {
    for (const path of [
      "src/components/organisms/mcvv-online-results.tsx",
      "src/components/organisms/mcvv-resultboard.tsx",
      "src/components/organisms/mcvv-speaker-screen.tsx",
      "src/hooks/use-live-snapshot.ts",
    ]) {
      const source = read(path);
      for (const mod of SERVER_SIM) {
        assert.equal(source.includes('"@/lib/sim/' + mod + '"'), false, path + " → " + mod);
      }
    }
    // client-core: jen čistá logika (importuje nanejvýš token-core)
    const imports = [...read("src/lib/sim/client-core.ts").matchAll(/from\s+["']([^"']+)["']/g)];
    assert.deepEqual(
      imports.map((m) => m[1]),
      ["./token-core"],
    );
  });

  it("API a stránky simulace pustí jen přihlášeného s právem k simulaci", () => {
    for (const path of ["src/lib/sim/response.ts", "src/lib/sim/page.ts"]) {
      const source = read(path);
      assert.ok(source.includes("getSession()"), path);
      assert.ok(source.includes('canAccess("raceControl.testRun", "read")'), path);
    }
    for (const path of walk("src/app/api/sim")) {
      assert.ok(read(path).includes("simApiResponse(request"), path);
    }
    for (const path of [
      "src/app/[locale]/mezicasy/speaker/page.tsx",
      "src/app/[locale]/resultboard/[tv]/page.tsx",
      "src/components/templates/mcvv-sim-online-results-page.tsx",
    ]) {
      const source = read(path);
      assert.ok(source.includes("resolveSimPage(sim"), path);
      assert.ok(source.includes("index: false, follow: false"), path + " bez noindex");
    }
    const response = read("src/lib/sim/response.ts");
    assert.ok(
      response.indexOf("simAccess(") < response.indexOf("simSnapshotBody("),
      "data až po ověření přístupu",
    );
    assert.ok(response.indexOf("enterSimContext(") < response.indexOf("simSnapshotBody("));
  });

  it("přístup: anonym 401, bez práva 403, neplatný token 404, skončená 410", () => {
    const token: SimToken = { v: 1, y: 2025, t0: 1, z: 2, s: 1, e: 3 };
    const ok = { ok: true, token } as const;
    assert.deepEqual(simAccess({ signedIn: false, allowed: true, verdict: ok }), {
      ok: false,
      status: 401,
    });
    assert.deepEqual(simAccess({ signedIn: true, allowed: false, verdict: ok }), {
      ok: false,
      status: 403,
    });
    assert.deepEqual(
      simAccess({ signedIn: true, allowed: true, verdict: { ok: false, reason: "invalid" } }),
      { ok: false, status: 404 },
    );
    assert.deepEqual(
      simAccess({ signedIn: true, allowed: true, verdict: { ok: false, reason: "missing" } }),
      { ok: false, status: 404 },
    );
    assert.deepEqual(
      simAccess({ signedIn: true, allowed: true, verdict: { ok: false, reason: "ended", token } }),
      { ok: false, status: 410 },
    );
    assert.deepEqual(simAccess({ signedIn: true, allowed: true, verdict: ok }), {
      ok: true,
      year: 2025,
    });
  });

  it("odpovědi simulace nikdy do sdílené cache ani vyhledávačů", () => {
    for (const headers of [SIM_HEADERS, SIM_ERROR_HEADERS]) {
      assert.match(headers["Cache-Control"], /^(private|no-store)/);
      assert.doesNotMatch(headers["Cache-Control"], /public|s-maxage/);
      assert.equal(headers.Vary, "Cookie");
      assert.equal(headers["X-Robots-Tag"], "noindex, nofollow");
    }
  });

  it("titulek: rok jen u platného odkazu", () => {
    assert.equal(simTitle("Speaker", 2025), "SIMULACE 2025 – Speaker");
    assert.equal(simTitle("Speaker", 0), "SIMULACE – Speaker");
  });

  it("odkazy simulace nevedou na veřejné online výsledky", () => {
    const href = simOnlineHref("/cs/vysledky/online/muzi?f=1#x", "abc.def");
    assert.equal(href, "/cs/simulace/vysledky/muzi?f=1&sim=abc.def#x");
    assert.equal(
      simOnlineHref("/cs/vysledky/online?v=tymy", "t"),
      "/cs/simulace/vysledky?v=tymy&sim=t",
    );
    assert.equal(withSimParam("/cs/x?sim=old", "new"), "/cs/x?sim=new");
    assert.equal(simApiUrl("speaker", "a.b+"), "/api/sim/speaker?sim=a.b%2B");
    assert.equal(simApiUrl("online", "a"), "/api/sim/results?sim=a");
  });
});

describe("virtuální hodiny obrazovek", () => {
  const sim = { t0: 1_000_000, z: 5_000_000, s: 10, e: 2_000_000 };

  it("bez simulace čas serveru, v simulaci virtuální čas simulovaného dne", () => {
    assert.equal(shownNowMs(1234), 1234);
    assert.equal(shownNowMs(1_000_000, sim), 5_000_000);
    assert.equal(shownNowMs(1_001_000, sim), 5_010_000);
  });

  it("tik: celé sekundy, zrychleně častěji (nejvýš 5× za s)", () => {
    assert.equal(tickDelayMs(10_250), 755);
    assert.equal(tickDelayMs(10_250, { ...sim, s: 1 }), 755);
    assert.equal(tickDelayMs(0, { ...sim, s: 2 }), 500);
    assert.equal(tickDelayMs(0, sim), 200);
    assert.equal(simTickMs(5), 200);
    assert.equal(simTickMs(1), 1000);
  });
});
