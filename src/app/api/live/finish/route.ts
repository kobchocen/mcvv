import { NextResponse, type NextRequest } from "next/server";

import { can, getAccess } from "@/lib/admin/access";
import { getSession } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { courseOverview } from "@/lib/live/course-core";
import {
  applyFinishOps,
  loadFinishDeleteTargets,
  loadFinishState,
  loadPunchOperators,
} from "@/lib/live/finish";
import { pairingRows } from "@/lib/live/finish-pairing-view";
import { finishSummary } from "@/lib/live/finish-summary";
import { getStations } from "@/lib/live/race-context";
import { loadRoster } from "@/lib/race/roster";
import {
  finishDeletesForbidden,
  finishEditsForbidden,
  finishOpAllowed,
  finishQueueOpsForbidden,
  finishStationAccess,
} from "@/lib/live/finish-access";
import { finishBatchSchema } from "@/lib/live/finish-core";
import { sameOrigin } from "@/lib/live/ingest-core";
import { enterLiveTestContext, getLiveRaceContext, LIVE_LOCKED_ERROR } from "@/lib/testmode/run";
import { testWriteBlockedPayload } from "@/lib/testmode/write-blocked";
import { RateLimiter } from "@/lib/live/rate-limit";

export const dynamic = "force-dynamic";

const limiter = new RateLimiter(120, 4);
const noStore = { "Cache-Control": "no-store" };

/**
 * Dávka zápisů ze stanic v cíli (#252): kliky stopek a opsaná čísla z offline fronty.
 * Session cookie + oprávnění `screens.finish`, idempotentní podle `id` zápisu. Po dávce se
 * přepočítá párování a cílové časy v `mcvv_split` (online výsledky, tabule, speaker).
 */
export async function POST(request: NextRequest) {
  const origin = request.headers.get("origin");
  if (
    !sameOrigin(origin, request.headers.get("host")) &&
    !sameOrigin(origin, request.headers.get("x-forwarded-host"))
  ) {
    return NextResponse.json({ error: "origin" }, { status: 403, headers: noStore });
  }
  const session = await getSession();
  if (!session)
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: noStore });
  const access = await getAccess();
  const station = finishStationAccess(access.grants, can(access, "screens.finish", "write"));
  if (station === "none") {
    return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
  }
  if (!limiter.take(`u${session.id}`)) {
    return NextResponse.json({ error: "rate-limited" }, { status: 429, headers: noStore });
  }
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid-json" }, { status: 400, headers: noStore });
  }
  const parsed = finishBatchSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "invalid", issues: parsed.error.issues.length },
      { status: 422, headers: noStore },
    );
  }
  const ops = parsed.data.ops.filter((op) => finishOpAllowed(station, op));
  if (ops.length === 0) {
    return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
  }
  try {
    const ctx = await getLiveRaceContext();
    enterLiveTestContext(ctx);
    // A2: mimo den závodu a mimo testovací režim se terénní zápisy neukládají (422 = klient
    // položky nepřenese do dne závodu).
    if (ctx.liveLocked) {
      return NextResponse.json({ error: LIVE_LOCKED_ERROR }, { status: 422, headers: noStore });
    }
    const deleteTargets = await loadFinishDeleteTargets(
      ops.flatMap((op) => ("target" in op ? [op.target] : [])),
      ctx.year,
    );
    if (
      finishDeletesForbidden(station, ops, deleteTargets) ||
      finishEditsForbidden(station, ops, deleteTargets) ||
      finishQueueOpsForbidden(station, ops, deleteTargets)
    ) {
      return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
    }
    const results = await applyFinishOps(ops, ctx, session);
    return NextResponse.json(
      { ok: true, year: ctx.year, results, now: Date.now() },
      { headers: noStore },
    );
  } catch (error) {
    const blocked = testWriteBlockedPayload(error);
    if (blocked) {
      return NextResponse.json(blocked, { status: 422, headers: noStore });
    }
    console.error("[live/finish] failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "server" }, { status: 500, headers: noStore });
  }
}

/**
 * Fronta časů ze Stopek pro stanici Čísla (Pavel 29. 11.): páry ze stávajícího párování
 * pořadím (`loadFinishState`, beze změny), za testu z kontextu testu (9026). Jen čtení, jen
 * s přístupem ke stanici v cíli. Klient se ptá každé ~3 s. Vrací i souhrn (v cíli, časy bez
 * čísla, na trati, na startu) ze stejného výpočtu jako Přehled trati. Kliky všech stanic
 * Stopek, takže každá stanice vidí společnou frontu.
 */
export async function GET() {
  const session = await getSession();
  if (!session)
    return NextResponse.json({ error: "unauthorized" }, { status: 401, headers: noStore });
  const access = await getAccess();
  const station = finishStationAccess(access.grants, can(access, "screens.finish", "read"));
  if (station === "none") {
    return NextResponse.json({ error: "forbidden" }, { status: 403, headers: noStore });
  }
  try {
    const ctx = await getLiveRaceContext();
    enterLiveTestContext(ctx);
    const [state, stations, roster, splits, starts] = await Promise.all([
      loadFinishState(ctx),
      getStations(),
      loadRoster(ctx.year),
      prisma.split.findMany({ where: { year: ctx.year }, select: { bib: true, split: true } }),
      prisma.startCheck.findMany({ where: { year: ctx.year }, select: { bib: true } }),
    ]);
    const operators = await loadPunchOperators(
      state.pairs.flatMap((pair) => (pair.punch ? [pair.punch.entryKey] : [])),
    );
    const names = new Map(roster.map((row) => [row.bib, row.runnerName]));
    const rows = pairingRows(state.pairs, operators, names);
    // stejný výpočet jako Přehled trati (odstartoval / v cíli)
    const overview = courseOverview(
      stations,
      roster.map((r) => ({ bib: r.bib, name: r.runnerName, categoryId: r.categoryId })),
      splits,
      new Set(starts.map((s) => s.bib)),
    );
    return NextResponse.json(
      { ok: true, year: ctx.year, rows, summary: finishSummary(overview, rows), now: Date.now() },
      { headers: noStore },
    );
  } catch (error) {
    console.error("[live/finish] queue failed", error instanceof Error ? error.message : error);
    return NextResponse.json({ error: "server" }, { status: 500, headers: noStore });
  }
}
