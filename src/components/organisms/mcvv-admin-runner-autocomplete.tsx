"use client";

import { useEffect, useId, useRef, useState } from "react";

import {
  runnerIdFromAutocomplete,
  type RunnerAutocompleteHit,
} from "@/lib/admin/runner-autocomplete";

export type McvvAdminRunnerAutocompleteCopy = {
  label: string;
  placeholder: string;
  empty: string;
  needQuery: string;
  born: string;
  club: string;
};

type Props = Readonly<{
  name?: string;
  required?: boolean;
  compact?: boolean;
  copy: McvvAdminRunnerAutocompleteCopy;
}>;

/**
 * Našeptávač běžce podle jména (nebo přímo 8místného ID) pro admin párování.
 * Používá veřejné údaje z `/api/ucet/bezci` (stačí být přihlášený).
 */
export function McvvAdminRunnerAutocomplete({
  name = "runnerId",
  required = true,
  compact = false,
  copy,
}: Props) {
  const listId = useId();
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<RunnerAutocompleteHit[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [searched, setSearched] = useState(false);
  const [picked, setPicked] = useState<RunnerAutocompleteHit | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  const trimmed = query.trim();
  const canSearch = trimmed.length >= 2;
  const runnerId = runnerIdFromAutocomplete(query, picked);
  const showList = open && canSearch && !picked;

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
        const data = (await response.json()) as RunnerAutocompleteHit[];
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

  function pick(hit: RunnerAutocompleteHit) {
    setPicked(hit);
    setQuery(`${hit.name} (* ${hit.born})`);
    setOpen(false);
  }

  const inputClass = compact
    ? "h-8 w-full border border-race-line bg-background px-2 text-xs outline-none placeholder:text-race-dim focus:border-race-accent"
    : "h-10 w-full border border-race-line bg-race-surface px-2 text-sm text-foreground outline-none placeholder:text-race-dim focus:border-race-accent";

  return (
    <div className="grid gap-1" data-testid="admin-runner-autocomplete">
      <input type="hidden" name={name} value={runnerId ?? ""} />
      <label className={`grid gap-1 ${compact ? "text-xs" : "text-sm"}`}>
        <span className="text-race-muted">{copy.label}</span>
        <div className="relative">
          <input
            type="search"
            role="combobox"
            value={query}
            required={required && !runnerId}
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
            placeholder={copy.placeholder}
            autoComplete="off"
            aria-autocomplete="list"
            aria-controls={listId}
            aria-expanded={showList}
            className={inputClass}
          />
          {showList ? (
            <ul
              id={listId}
              role="listbox"
              className={
                compact
                  ? "z-40 mt-1 max-h-56 overflow-auto border border-race-line/55 bg-race-surface shadow-lg"
                  : "absolute z-40 mt-1 max-h-72 w-full overflow-auto border border-race-line/55 bg-race-surface shadow-lg"
              }
            >
              {items.length === 0 && searched ? (
                <li className="px-3 py-2 text-xs text-race-muted">{copy.empty}</li>
              ) : (
                items.map((item, index) => (
                  <li key={item.id} role="option" aria-selected={index === active}>
                    <button
                      type="button"
                      onMouseEnter={() => setActive(index)}
                      onClick={() => pick(item)}
                      className={`flex w-full flex-col items-start gap-0.5 px-3 py-2 text-left ${
                        compact ? "text-xs" : "text-sm"
                      } ${index === active ? "bg-race-accent/10" : ""}`}
                    >
                      <span className="flex w-full items-baseline justify-between gap-3">
                        <span className="font-semibold text-foreground">{item.name}</span>
                        <span className="shrink-0 whitespace-nowrap text-xs text-race-dim">
                          {copy.born.replace("{born}", item.born)}
                        </span>
                      </span>
                      <span className="text-xs text-race-muted">
                        {item.id}
                        {item.lastClub ? ` · ${copy.club.replace("{club}", item.lastClub)}` : ""}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          ) : null}
        </div>
      </label>
      {trimmed.length > 0 && trimmed.length < 2 ? (
        <span className="text-xs text-race-muted">{copy.needQuery}</span>
      ) : runnerId && picked ? (
        <span className="text-xs text-race-muted">
          {picked.id}
          {picked.lastClub ? ` · ${picked.lastClub}` : ""}
        </span>
      ) : runnerId && !picked ? (
        <span className="text-xs text-race-muted">{runnerId}</span>
      ) : null}
    </div>
  );
}
