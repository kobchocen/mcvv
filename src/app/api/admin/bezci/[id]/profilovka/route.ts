import { NextRequest } from "next/server";
import { z } from "zod";

import { sectionRouteAccess } from "@/lib/admin/access";
import { isRunnerId } from "@/lib/admin/runner-orphans-core";
import { writeAudit } from "@/lib/audit/log";
import { prisma } from "@/lib/db/client";
import { NO_STORE } from "@/lib/http/no-store";
import { PORTRAIT_MAX_UPLOAD_BYTES } from "@/lib/portraits/core";
import {
  deleteRunnerPortrait,
  loadRunnerPortraitState,
  pickRunnerPortraitPhoto,
  regenerateRunnerPortrait,
  setRunnerPortraitLock,
  uploadRunnerPortrait,
} from "@/lib/portraits/service";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type RouteContext = Readonly<{ params: Promise<{ id: string }> }>;

const ActionBodySchema = z.discriminatedUnion("action", [
  z.object({ action: z.literal("regenerate") }),
  z.object({ action: z.literal("pick"), photoId: z.number().int().positive() }),
  z.object({ action: z.literal("lock"), locked: z.boolean() }),
]);

/** GET /api/admin/bezci/[id]/profilovka – stav profilovky a sólové fotky běžce. */
export async function GET(_request: NextRequest, context: RouteContext): Promise<Response> {
  const access = await sectionRouteAccess("dictionaries.runners", "read");
  if (!access.ok) return access.response;

  const { id } = await context.params;
  if (!isRunnerId(id)) {
    return Response.json({ error: "Invalid runner id" }, { status: 400, headers: NO_STORE });
  }

  const runner = await prisma.runner.findUnique({ where: { id }, select: { id: true } });
  if (!runner) {
    return Response.json({ error: "Not found" }, { status: 404, headers: NO_STORE });
  }

  const state = await loadRunnerPortraitState(id);
  return Response.json(state, { headers: NO_STORE });
}

/**
 * POST /api/admin/bezci/[id]/profilovka
 * - JSON: { action: "regenerate" | "pick" | "lock", ... }
 * - multipart/form-data: file (vlastní obrázek JPEG/PNG/WebP, max 5 MB)
 */
export async function POST(request: NextRequest, context: RouteContext): Promise<Response> {
  const access = await sectionRouteAccess("dictionaries.runners", "write");
  if (!access.ok) return access.response;

  const { id } = await context.params;
  if (!isRunnerId(id)) {
    return Response.json({ error: "Invalid runner id" }, { status: 400, headers: NO_STORE });
  }

  const runner = await prisma.runner.findUnique({ where: { id }, select: { id: true } });
  if (!runner) {
    return Response.json({ error: "Not found" }, { status: 404, headers: NO_STORE });
  }

  const contentType = request.headers.get("content-type") ?? "";

  if (contentType.includes("multipart/form-data")) {
    let formData: FormData;
    try {
      formData = await request.formData();
    } catch {
      return Response.json({ error: "Invalid form data" }, { status: 400, headers: NO_STORE });
    }
    const file = formData.get("file");
    if (!(file instanceof File) || file.size <= 0 || file.size > PORTRAIT_MAX_UPLOAD_BYTES) {
      return Response.json({ error: "invalid_file" }, { status: 400, headers: NO_STORE });
    }
    const buffer = Buffer.from(await file.arrayBuffer());
    const uploaded = await uploadRunnerPortrait(id, buffer);
    if (!uploaded.ok) {
      return Response.json({ error: uploaded.error }, { status: 400, headers: NO_STORE });
    }
    await writeAudit({
      actor: access.session,
      action: "runner.portrait_set",
      target: `runner:${id}`,
      detail: { mode: "upload", source: "manual" },
      meta: { entity: "runner", source: "web" },
    });
    const state = await loadRunnerPortraitState(id);
    return Response.json({ ok: true, state }, { headers: NO_STORE });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return Response.json({ error: "Invalid JSON" }, { status: 400, headers: NO_STORE });
  }

  const parsed = ActionBodySchema.safeParse(body);
  if (!parsed.success) {
    return Response.json({ error: "Invalid action" }, { status: 400, headers: NO_STORE });
  }

  if (parsed.data.action === "regenerate") {
    const res = await regenerateRunnerPortrait(id);
    if (!res.ok) {
      return Response.json({ error: res.error }, { status: 404, headers: NO_STORE });
    }
    await writeAudit({
      actor: access.session,
      action: "runner.portrait_set",
      target: `runner:${id}`,
      detail: { mode: "regenerate", source: "auto", photoId: res.photoId, year: res.year },
      meta: { year: res.year, entity: "runner", source: "web" },
    });
    const state = await loadRunnerPortraitState(id);
    return Response.json({ ok: true, state }, { headers: NO_STORE });
  }

  if (parsed.data.action === "pick") {
    const res = await pickRunnerPortraitPhoto(id, parsed.data.photoId);
    if (!res.ok) {
      return Response.json({ error: res.error }, { status: 404, headers: NO_STORE });
    }
    await writeAudit({
      actor: access.session,
      action: "runner.portrait_set",
      target: `runner:${id}`,
      detail: { mode: "pick", source: "manual", photoId: res.photoId, year: res.year },
      meta: { year: res.year, entity: "runner", source: "web" },
    });
    const state = await loadRunnerPortraitState(id);
    return Response.json({ ok: true, state }, { headers: NO_STORE });
  }

  // action === "lock"
  const lockedRes = await setRunnerPortraitLock(id, parsed.data.locked);
  await writeAudit({
    actor: access.session,
    action: "runner.portrait_lock",
    target: `runner:${id}`,
    detail: { locked: lockedRes.locked },
    meta: { entity: "runner", source: "web" },
  });
  const state = await loadRunnerPortraitState(id);
  return Response.json({ ok: true, state }, { headers: NO_STORE });
}

/** DELETE /api/admin/bezci/[id]/profilovka – smazání profilovky běžce. */
export async function DELETE(_request: NextRequest, context: RouteContext): Promise<Response> {
  const access = await sectionRouteAccess("dictionaries.runners", "write");
  if (!access.ok) return access.response;

  const { id } = await context.params;
  if (!isRunnerId(id)) {
    return Response.json({ error: "Invalid runner id" }, { status: 400, headers: NO_STORE });
  }

  const deleted = await deleteRunnerPortrait(id);
  if (deleted.deleted) {
    await writeAudit({
      actor: access.session,
      action: "runner.portrait_deleted",
      target: `runner:${id}`,
      detail: { deleted: true },
      meta: { entity: "runner", source: "web" },
    });
  }
  const state = await loadRunnerPortraitState(id);
  return Response.json({ ok: true, deleted: deleted.deleted, state }, { headers: NO_STORE });
}
