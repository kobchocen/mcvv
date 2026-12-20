import assert from "node:assert/strict";
import { test } from "node:test";
import type { PrismaClient } from "@prisma/client";

import { wrappedToken } from "@/lib/wrapped/core";

// PNG karty MCVV Wrapped: prohlížeč si úspěšnou odpověď smí uložit (miniatura, přepínání stylů),
// sdílené cache a CDN ne (private). Neplatný odkaz se neukládá vůbec (no-store).
const SECRET = "test-wrapped-secret";
process.env.SESSION_SECRET = SECRET;
const RUNNER = "1234";
const YEAR = new Date().getFullYear();

const results = [
  {
    runnerId: RUNNER,
    year: YEAR,
    time: 2400,
    categoryId: "M",
    runnerName: "Testovací Běžec",
  },
];

global.prisma = {
  edition: { findFirst: async () => null },
  result: {
    findMany: async (args?: { where?: { year?: number } }) =>
      args?.where?.year !== undefined ? [{ runnerId: RUNNER }] : results,
  },
  category: { findMany: async () => [{ id: "M", name: "Muži" }] },
  runner: { findUnique: async () => ({ name: "Testovací Běžec" }) },
} as unknown as PrismaClient;

async function call(token: string, styl = "A") {
  const { GET } = await import("./route");
  return GET(new Request(`http://localhost/cs/karta/${token}/obrazek?styl=${styl}`), {
    params: Promise.resolve({ token }),
  });
}

test("wrapped PNG 200 is privately cacheable for one hour and not indexed", async () => {
  const token = wrappedToken(SECRET, YEAR, RUNNER);
  const response = await call(token);
  assert.equal(response.status, 200);
  assert.equal(response.headers.get("Content-Type"), "image/png");
  assert.equal(response.headers.get("Cache-Control"), "private, max-age=3600");
  assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
  const body = new Uint8Array(await response.arrayBuffer());
  assert.deepEqual([...body.slice(1, 4)], [0x50, 0x4e, 0x47]);
});

test("wrapped PNG 404 for an invalid token is never stored", async () => {
  const response = await call("neplatnytoken000000000");
  assert.equal(response.status, 404);
  assert.equal(response.headers.get("Cache-Control"), "private, no-store");
  assert.equal(response.headers.get("X-Robots-Tag"), "noindex, nofollow");
  assert.equal(response.headers.get("Referrer-Policy"), "no-referrer");
});
