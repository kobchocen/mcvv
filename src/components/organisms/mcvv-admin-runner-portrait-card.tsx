"use client";

import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import type { RunnerPortraitState } from "@/lib/portraits/service";

export type RunnerPortraitCardCopy = {
  title: string;
  hint: string;
  noPortrait: string;
  sourceLabel: string;
  sourceAuto: string;
  sourceManual: string;
  sourceLegacy: string;
  yearLabel: string;
  photoLabel: string;
  lockLabel: string;
  lockedBadge: string;
  unlockedBadge: string;
  regenerateBtn: string;
  uploadBtn: string;
  deleteBtn: string;
  deleteConfirmBtn: string;
  deleteCancelBtn: string;
  galleryTitle: string;
  galleryEmpty: string;
  usePhotoBtn: string;
  activePhotoBadge: string;
  busy: string;
  savedMsg: string;
  deletedMsg: string;
  errorNoSolo: string;
  errorInvalidFile: string;
  errorGeneric: string;
};

export function McvvAdminRunnerPortraitCard({
  initialState,
  runnerName,
  canWrite,
  copy,
}: Readonly<{
  initialState: RunnerPortraitState;
  runnerName: string;
  canWrite: boolean;
  copy: RunnerPortraitCardCopy;
}>) {
  const [state, setState] = useState<RunnerPortraitState>(initialState);
  const [busy, setBusy] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const endpoint = `/api/admin/bezci/${encodeURIComponent(state.runnerId)}/profilovka`;

  async function runJsonAction(key: string, payload: Record<string, unknown>, successText: string) {
    setBusy(key);
    setStatusMsg(null);
    setErrorMsg(null);
    setConfirmDelete(false);
    try {
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        state?: RunnerPortraitState;
      };
      if (!res.ok || !data.state) {
        if (data.error === "no_solo_photo") setErrorMsg(copy.errorNoSolo);
        else setErrorMsg(copy.errorGeneric);
        return;
      }
      setState(data.state);
      setStatusMsg(successText);
    } catch {
      setErrorMsg(copy.errorGeneric);
    } finally {
      setBusy(null);
    }
  }

  async function handleUpload(file: File) {
    setBusy("upload");
    setStatusMsg(null);
    setErrorMsg(null);
    setConfirmDelete(false);
    try {
      const formData = new FormData();
      formData.append("file", file);
      const res = await fetch(endpoint, { method: "POST", body: formData });
      const data = (await res.json()) as {
        ok?: boolean;
        error?: string;
        state?: RunnerPortraitState;
      };
      if (!res.ok || !data.state) {
        setErrorMsg(data.error === "invalid_file" ? copy.errorInvalidFile : copy.errorGeneric);
        return;
      }
      setState(data.state);
      setStatusMsg(copy.savedMsg);
    } catch {
      setErrorMsg(copy.errorGeneric);
    } finally {
      setBusy(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  }

  async function handleDelete() {
    setBusy("delete");
    setStatusMsg(null);
    setErrorMsg(null);
    try {
      const res = await fetch(endpoint, { method: "DELETE" });
      const data = (await res.json()) as { ok?: boolean; state?: RunnerPortraitState };
      if (!res.ok || !data.state) {
        setErrorMsg(copy.errorGeneric);
        return;
      }
      setState(data.state);
      setConfirmDelete(false);
      setStatusMsg(copy.deletedMsg);
    } catch {
      setErrorMsg(copy.errorGeneric);
    } finally {
      setBusy(null);
    }
  }

  const imgSrc = state.hasPortrait
    ? `/api/bezec-foto?id=${encodeURIComponent(state.runnerId)}${state.version ? `&v=${encodeURIComponent(state.version)}` : ""}`
    : null;

  const sourceLabel = !state.hasPortrait
    ? "–"
    : state.meta?.source === "auto"
      ? copy.sourceAuto
      : state.meta?.source === "manual"
        ? copy.sourceManual
        : copy.sourceLegacy;

  return (
    <section
      className="mt-6 border border-race-line/55 bg-race-surface p-5"
      data-testid="runner-portrait-card"
    >
      <h2 className="font-display text-2xl font-bold text-foreground dark:text-white">
        {copy.title}
      </h2>
      <p className="mt-1 text-sm text-race-muted">{copy.hint}</p>

      {statusMsg ? (
        <p
          role="status"
          className="mt-4 border border-race-accent/40 bg-race-accent/10 px-3 py-2 text-sm"
        >
          {statusMsg}
        </p>
      ) : null}
      {errorMsg ? (
        <p
          role="alert"
          className="mt-4 border border-red-500/40 bg-red-500/10 px-3 py-2 text-sm text-red-700 dark:text-red-300"
        >
          {errorMsg}
        </p>
      ) : null}

      <div className="mt-4 flex flex-col gap-5 sm:flex-row sm:items-start">
        {imgSrc ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={imgSrc}
            alt={runnerName}
            width={144}
            height={144}
            className="size-36 shrink-0 border border-race-line/55 bg-race-forest object-cover"
            data-testid="runner-portrait-preview"
          />
        ) : (
          <div
            className="flex size-36 shrink-0 items-center justify-center border border-dashed border-race-line/70 bg-background/50 p-3 text-center text-xs text-race-muted"
            data-testid="runner-portrait-empty"
          >
            {copy.noPortrait}
          </div>
        )}

        <div className="min-w-0 flex-1 space-y-4">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
            <div>
              <dt className="text-xs uppercase tracking-wide text-race-muted">
                {copy.sourceLabel}
              </dt>
              <dd className="mt-0.5 font-medium text-foreground dark:text-white">{sourceLabel}</dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-race-muted">{copy.yearLabel}</dt>
              <dd className="mt-0.5 font-mono text-foreground dark:text-white">
                {state.meta?.year ?? "–"}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-race-muted">{copy.photoLabel}</dt>
              <dd className="mt-0.5 font-mono text-foreground dark:text-white">
                {state.meta?.photoId ? `#${state.meta.photoId}` : "–"}
              </dd>
            </div>
            <div>
              <dt className="text-xs uppercase tracking-wide text-race-muted">
                {state.meta?.locked ? copy.lockedBadge : copy.unlockedBadge}
              </dt>
              <dd className="mt-0.5 text-xs text-race-muted">{state.meta?.locked ? "🔒" : "–"}</dd>
            </div>
          </dl>

          {canWrite ? (
            <div className="space-y-3">
              <div className="flex flex-wrap items-center gap-2.5">
                <Button
                  type="button"
                  size="sm"
                  disabled={busy !== null || state.soloPhotos.length === 0}
                  onClick={() =>
                    void runJsonAction("regenerate", { action: "regenerate" }, copy.savedMsg)
                  }
                  data-testid="portrait-regenerate-btn"
                >
                  {busy === "regenerate" ? copy.busy : copy.regenerateBtn}
                </Button>

                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) void handleUpload(file);
                  }}
                />
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy !== null}
                  onClick={() => fileInputRef.current?.click()}
                  data-testid="portrait-upload-btn"
                >
                  {busy === "upload" ? copy.busy : copy.uploadBtn}
                </Button>

                {state.hasPortrait && !confirmDelete ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={busy !== null}
                    onClick={() => setConfirmDelete(true)}
                    className="border-red-500/40 text-red-700 hover:bg-red-500/10 dark:text-red-300"
                    data-testid="portrait-delete-btn"
                  >
                    {copy.deleteBtn}
                  </Button>
                ) : null}

                {confirmDelete ? (
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      variant="destructive"
                      disabled={busy !== null}
                      onClick={() => void handleDelete()}
                      data-testid="portrait-delete-confirm-btn"
                    >
                      {busy === "delete" ? copy.busy : copy.deleteConfirmBtn}
                    </Button>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      disabled={busy !== null}
                      onClick={() => setConfirmDelete(false)}
                    >
                      {copy.deleteCancelBtn}
                    </Button>
                  </div>
                ) : null}
              </div>

              <label className="flex items-center gap-2.5 text-sm">
                <input
                  type="checkbox"
                  checked={Boolean(state.meta?.locked)}
                  disabled={busy !== null}
                  onChange={(e) =>
                    void runJsonAction(
                      "lock",
                      { action: "lock", locked: e.target.checked },
                      copy.savedMsg,
                    )
                  }
                  className="size-4 accent-race-accent"
                  data-testid="portrait-lock-checkbox"
                />
                <span className="text-foreground dark:text-white">{copy.lockLabel}</span>
              </label>
            </div>
          ) : null}
        </div>
      </div>

      <div className="mt-6 border-t border-race-line/40 pt-4">
        <h3 className="text-sm font-semibold text-foreground dark:text-white">
          {copy.galleryTitle} ({state.soloPhotos.length})
        </h3>
        {state.soloPhotos.length === 0 ? (
          <p className="mt-2 text-sm text-race-muted">{copy.galleryEmpty}</p>
        ) : (
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
            {state.soloPhotos.map((photo) => {
              const isCurrent = state.meta?.photoId === photo.photoId;
              return (
                <div
                  key={photo.photoId}
                  className={`flex flex-col border p-2 ${
                    isCurrent
                      ? "border-race-accent bg-race-accent/10"
                      : "border-race-line/55 bg-background/60"
                  }`}
                >
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={`/api/fotka?id=${photo.photoId}`}
                    alt={`#${photo.photoId} (${photo.year})`}
                    loading="lazy"
                    className="aspect-square w-full bg-race-forest object-cover"
                  />
                  <div className="mt-1.5 flex items-center justify-between text-xs text-race-muted">
                    <span className="font-mono font-semibold text-foreground dark:text-white">
                      {photo.year}
                    </span>
                    <span className="truncate pl-1">{photo.locationDesc}</span>
                  </div>
                  {canWrite ? (
                    <Button
                      type="button"
                      size="sm"
                      variant={isCurrent ? "secondary" : "outline"}
                      disabled={busy !== null}
                      onClick={() =>
                        void runJsonAction(
                          `pick-${photo.photoId}`,
                          { action: "pick", photoId: photo.photoId },
                          copy.savedMsg,
                        )
                      }
                      className="mt-2 h-8 w-full text-xs"
                    >
                      {busy === `pick-${photo.photoId}`
                        ? copy.busy
                        : isCurrent
                          ? copy.activePhotoBadge
                          : copy.usePhotoBtn}
                    </Button>
                  ) : null}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </section>
  );
}
