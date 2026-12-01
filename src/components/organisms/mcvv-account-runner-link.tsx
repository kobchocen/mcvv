"use client";

import { useEffect, useId, useRef, useState, useTransition } from "react";

import {
  cancelRunnerLinkRequest,
  requestRunnerLink,
  unlinkRunner,
} from "@/lib/account/runner-link-actions";
import { ConfirmDialog } from "@/components/molecules/confirm-dialog";
import { Button } from "@/components/ui/button";
import { Link } from "@/i18n/routing";

export type AccountRunnerLinkCopy = {
  title: string;
  intro: string;
  linkedAs: string;
  openProfile: string;
  mailNote: string;
  unlink: string;
  unlinkConfirm: string;
  pendingAs: string;
  pendingStatus: string;
  cancelRequest: string;
  searchPlaceholder: string;
  searchEmpty: string;
  noteLabel: string;
  notePlaceholder: string;
  request: string;
  born: string;
  club: string;
  requested: string;
  unlinked: string;
  cancelled: string;
  needQuery: string;
  errors: Record<string, string>;
};

type Hit = { id: string; name: string; born: string; lastClub: string | null };

type Linked = { id: string; name: string } | null;

export function McvvAccountRunnerLink({
  runner,
  requested,
  copy,
}: {
  runner: Linked;
  requested: Linked;
  copy: AccountRunnerLinkCopy;
}) {
  const [pending, startTransition] = useTransition();
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unlinkOpen, setUnlinkOpen] = useState(false);

  function showError(code: string) {
    setMessage(null);
    setError(copy.errors[code] ?? copy.errors.failed ?? code);
  }

  return (
    <div className="mt-8">
      <h3 className="font-display text-lg font-semibold">{copy.title}</h3>
      <p className="mt-2 max-w-2xl text-sm text-race-muted">{copy.intro}</p>
      {runner ? (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-foreground">{copy.linkedAs}</p>
          <p className="text-sm">
            <Link
              href={{ pathname: "/bezec/[id]", params: { id: runner.id } }}
              className="font-medium text-race-accent hover:underline"
            >
              {copy.openProfile}
            </Link>
          </p>
          <p className="max-w-2xl text-sm text-race-muted">{copy.mailNote}</p>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            className="h-9 border-race-line bg-race-surface disabled:opacity-50"
            onClick={() => setUnlinkOpen(true)}
          >
            {copy.unlink}
          </Button>
          <ConfirmDialog
            open={unlinkOpen}
            onOpenChange={setUnlinkOpen}
            title={copy.unlink}
            description={copy.unlinkConfirm}
            confirmLabel={copy.unlink}
            pending={pending}
            onConfirm={() => {
              startTransition(async () => {
                const result = await unlinkRunner();
                if (!result.ok) {
                  setUnlinkOpen(false);
                  return showError(result.error);
                }
                setUnlinkOpen(false);
                setError(null);
                setMessage(copy.unlinked);
              });
            }}
          />
        </div>
      ) : requested ? (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-foreground">{copy.pendingAs}</p>
          <p className="text-sm font-medium text-race-accent">{copy.pendingStatus}</p>
          <Button
            type="button"
            variant="outline"
            disabled={pending}
            className="h-9 border-race-line bg-race-surface disabled:opacity-50"
            onClick={() => {
              startTransition(async () => {
                const result = await cancelRunnerLinkRequest();
                if (!result.ok) return showError(result.error);
                setError(null);
                setMessage(copy.cancelled);
              });
            }}
          >
            {copy.cancelRequest}
          </Button>
        </div>
      ) : (
        <ClaimForm
          copy={copy}
          pending={pending}
          onSubmit={(formData) => {
            startTransition(async () => {
              const result = await requestRunnerLink(formData);
              if (!result.ok) return showError(result.error);
              setError(null);
              setMessage(copy.requested);
            });
          }}
        />
      )}
      <p role="status" aria-live="polite" className="mt-3 text-sm font-medium text-race-accent">
        {message ?? ""}
      </p>
      {error ? (
        <p role="alert" className="mt-1 text-sm text-red-600 dark:text-red-400">
          {error}
        </p>
      ) : null}
    </div>
  );
}

function ClaimForm({
  copy,
  pending,
  onSubmit,
}: {
  copy: AccountRunnerLinkCopy;
  pending: boolean;
  onSubmit: (formData: FormData) => void;
}) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<Hit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [searched, setSearched] = useState(false);
  const [picked, setPicked] = useState<Hit | null>(null);
  const [note, setNote] = useState("");
  const abortRef = useRef<AbortController | null>(null);
  const trimmed = query.trim();
  const canSearch = trimmed.length >= 2;

  useEffect(() => {
    if (!canSearch) return;
    const handle = window.setTimeout(async () => {
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      try {
        const response = await fetch(`/api/ucet/bezci?q=${encodeURIComponent(trimmed)}`, {
          signal: controller.signal,
        });
        if (!response.ok) return;
        const data = (await response.json()) as Hit[];
        setItems(data);
        setSearched(true);
        setOpen(true);
        setActive(0);
      } catch (error) {
        if ((error as { name?: string }).name !== "AbortError") {
          setItems([]);
        }
      }
    }, 200);
    return () => window.clearTimeout(handle);
  }, [canSearch, trimmed]);

  function pick(hit: Hit) {
    setPicked(hit);
    setQuery(`${hit.name} (* ${hit.born})`);
    setOpen(false);
  }

  const showList = open && canSearch && !picked;

  return (
    <form
      className="mt-4 grid max-w-xl gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        if (!picked) return;
        const formData = new FormData();
        formData.set("runnerId", picked.id);
        formData.set("note", note);
        onSubmit(formData);
      }}
    >
      <label className="grid gap-1 text-sm">
        <span className="text-race-muted">{copy.searchPlaceholder}</span>
        <div className="relative">
          <input
            type="search"
            role="combobox"
            value={query}
            onChange={(event) => {
              const value = event.target.value;
              setQuery(value);
              setPicked(null);
              if (value.trim().length < 2) {
                abortRef.current?.abort();
                setItems([]);
                setSearched(false);
                setOpen(false);
              }
            }}
            onFocus={() => {
              if (canSearch && !picked) setOpen(true);
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                setActive((index) => Math.min(index + 1, Math.max(items.length - 1, 0)));
                setOpen(true);
              } else if (event.key === "ArrowUp") {
                event.preventDefault();
                setActive((index) => Math.max(index - 1, 0));
              } else if (event.key === "Enter" && open && items[active]) {
                event.preventDefault();
                pick(items[active]);
              } else if (event.key === "Escape") {
                setOpen(false);
              }
            }}
            placeholder={copy.searchPlaceholder}
            autoComplete="off"
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded={showList}
            className="h-12 w-full border border-race-line/55 bg-race-surface px-4 text-sm text-foreground outline-none placeholder:text-race-dim focus:border-race-accent"
          />
          {showList ? (
            <ul
              id={listId}
              role="listbox"
              className="absolute z-40 mt-1 max-h-72 w-full overflow-auto border border-race-line/55 bg-race-surface shadow-lg"
            >
              {items.length === 0 && searched ? (
                <li className="px-4 py-3 text-sm text-race-muted">{copy.searchEmpty}</li>
              ) : (
                items.map((item, index) => (
                  <li key={item.id} role="option" aria-selected={index === active}>
                    <button
                      type="button"
                      onMouseEnter={() => setActive(index)}
                      onClick={() => pick(item)}
                      className={`flex w-full flex-col items-start gap-0.5 px-4 py-2.5 text-left text-sm ${
                        index === active ? "bg-race-accent/10" : ""
                      }`}
                    >
                      <span className="flex w-full items-baseline justify-between gap-3">
                        <span className="font-semibold text-foreground">{item.name}</span>
                        <span className="shrink-0 whitespace-nowrap text-xs text-race-dim">
                          {copy.born.replace("{born}", item.born)}
                        </span>
                      </span>
                      {item.lastClub ? (
                        <span className="text-xs text-race-muted">
                          {copy.club.replace("{club}", item.lastClub)}
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))
              )}
            </ul>
          ) : null}
        </div>
        {trimmed.length > 0 && trimmed.length < 2 ? (
          <span className="text-xs text-race-muted">{copy.needQuery}</span>
        ) : null}
      </label>
      <label className="grid gap-1 text-sm">
        <span className="text-race-muted">{copy.noteLabel}</span>
        <input
          type="text"
          name="note"
          maxLength={255}
          value={note}
          onChange={(event) => setNote(event.target.value)}
          placeholder={copy.notePlaceholder}
          className="h-12 w-full border border-race-line/55 bg-race-surface px-4 text-sm text-foreground outline-none placeholder:text-race-dim focus:border-race-accent"
        />
      </label>
      <Button
        type="submit"
        variant="outline"
        disabled={!picked || pending}
        className="h-9 w-fit border-race-line bg-race-surface disabled:opacity-50"
      >
        {copy.request}
      </Button>
    </form>
  );
}
