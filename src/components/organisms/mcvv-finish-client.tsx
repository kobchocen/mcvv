"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { useDesktopSplitsLayout } from "@/hooks/use-desktop-splits";
import { Link } from "@/i18n/routing";
import { McvvThermalPrintButton } from "@/components/organisms/mcvv-thermal-print-button";
import type { FinishOpResult } from "@/lib/live/finish-core";
import type { FinishPrintDocument } from "@/lib/print/escpos-core";
import {
  addFinishBib,
  addFinishPunch,
  applyFinishAck,
  countFinish,
  deleteFinishRecord,
  dueFinishStations,
  EMPTY_FINISH_QUEUE,
  FINISH_STATIONS,
  finishQueueKey,
  nextFinishBatch,
  otherStationPending,
  rejectFinishBatch,
  reviveFinishQueue,
  scheduleFinishRetry,
  type FinishQueue,
  type StationKind,
  type StationRecord,
} from "@/lib/live/finish-queue-core";
import {
  compactPairing,
  pendingBibsOf,
  projectPairing,
  type PairingRow,
  type PairingView,
  type PairingViewRow,
} from "@/lib/live/finish-pairing-view";
import {
  FINISH_BIB_INPUT_ID,
  finishBibKeyAction,
  sanitizeFinishBibInput,
  typedFinishBib,
} from "@/lib/live/finish-layout";
import { clockSample, pickOffset } from "@/lib/live/queue-core";
import { loadValue, saveValue } from "@/lib/live/queue-store";

type Props = {
  year: number;
  userId: number;
  userName: string;
  locale: string;
  /** Zamčená stanice z role, nebo typ z URL (Měření). */
  lockedKind: StationKind | null;
  /** Měření a admin smí přepínat Stopky / Čísla. */
  canSwitch: boolean;
};

const RECENT = 40;

const EMPTY_QUEUES: Record<StationKind, FinishQueue> = {
  watch: EMPTY_FINISH_QUEUE,
  bibs: EMPTY_FINISH_QUEUE,
};

function uuid(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) return crypto.randomUUID();
  return `${Date.now().toString(16)}-${Math.random().toString(16).slice(2)}-4000-8000-${Math.random().toString(16).slice(2, 14)}`;
}

/** Razítko = hodiny zařízení + korekce proti serveru. */
function stampNow(offset: number): number {
  return Date.now() + offset;
}

/** hh:mm:ss.d v Europe/Prague (desetiny kvůli dvojicím ve stejné sekundě). */
function clockTenths(ms: number): string {
  const base = new Date(ms).toLocaleTimeString("cs-CZ", { timeZone: "Europe/Prague" });
  return `${base}.${Math.floor((ms % 1000) / 100)}`;
}

/**
 * Stanice v cíli (#252): Stopky (klik při průběhu cílovou čárou) a Čísla (opis čísel v pořadí
 * doběhu). Fronta v zařízení přežije výpadek sítě i zavření prohlížeče a dosynchronizuje se;
 * čas zařízení se koriguje proti serveru stejně jako na mezičasech.
 */
export function McvvFinishClient({ year, userId, userName, locale, lockedKind, canSwitch }: Props) {
  const t = useTranslations("Finish");
  const [chosenKind, setChosenKind] = useState<StationKind>(lockedKind ?? "watch");
  const kind = lockedKind ?? chosenKind;
  const kindRef = useRef<StationKind>("watch");
  // fronty obou stanic – odesílají se obě bez ohledu na zvolenou stanici (#366)
  const [queues, setQueuesState] = useState<Record<StationKind, FinishQueue>>(EMPTY_QUEUES);
  const queuesRef = useRef<Record<StationKind, FinishQueue>>(EMPTY_QUEUES);
  const [loaded, setLoaded] = useState(false);
  const queue = queues[kind];
  const [offset, setOffset] = useState<number | null>(null);
  const offsetRef = useRef(0);
  const [online, setOnline] = useState(true);
  const [problem, setProblem] = useState<"login" | "forbidden" | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [input, setInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  const inFlight = useRef<Set<string>>(new Set());
  const sending = useRef(false);
  /** PC (≥ 1200 px, myš): široké rozložení a ovládání fyzickou klávesnicí. */
  const desktop = useDesktopSplitsLayout();
  const inputRef = useRef<HTMLInputElement>(null);
  /** Fronta časů ze Stopek (párování pořadím ze serveru) pro stanici Čísla. */
  const [pairing, setPairing] = useState<PairingRow[] | null>(null);
  const reloadPairing = useRef<() => void>(() => undefined);

  const setQueue = useCallback(
    (station: StationKind, update: (state: FinishQueue) => FinishQueue) => {
      const next = update(queuesRef.current[station]);
      queuesRef.current = { ...queuesRef.current, [station]: next };
      setQueuesState(queuesRef.current);
      void saveValue(finishQueueKey(year, userId, station), next);
    },
    [year, userId],
  );

  useEffect(() => {
    kindRef.current = kind;
  }, [kind]);

  // uložená stanice a offset hodin
  useEffect(() => {
    void (async () => {
      const [savedKind, savedOffset] = await Promise.all([
        loadValue<StationKind>("finishStation"),
        loadValue<number>("clockOffset"),
      ]);
      if (!lockedKind && (savedKind === "watch" || savedKind === "bibs")) setChosenKind(savedKind);
      if (typeof savedOffset === "number") {
        offsetRef.current = savedOffset;
        setOffset(savedOffset);
      }
    })();
  }, [lockedKind]);

  // fronty obou stanic
  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const [watch, bibs] = await Promise.all(
        FINISH_STATIONS.map(async (station) =>
          reviveFinishQueue(await loadValue(finishQueueKey(year, userId, station))),
        ),
      );
      if (cancelled) return;
      queuesRef.current = { watch, bibs };
      setQueuesState(queuesRef.current);
      if (!navigator.onLine) setOnline(false);
      setLoaded(true);
    })();
    return () => {
      cancelled = true;
    };
  }, [year, userId]);

  // service worker – stránka cíle se otevře i bez signálu (#366), API se necachuje
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    navigator.serviceWorker
      .register("/cil-sw.js", { scope: `/${locale}/cil` })
      .then(() => navigator.serviceWorker.ready)
      .then((registration) => {
        const urls = [
          window.location.pathname,
          ...performance
            .getEntriesByType("resource")
            .map((entry) => entry.name)
            .filter((name) => name.includes("/_next/static/")),
        ];
        registration.active?.postMessage({ type: "precache", urls });
      })
      .catch(() => undefined);
  }, [locale]);

  // obrazovka nezhasne
  useEffect(() => {
    let lock: { release: () => Promise<void> } | null = null;
    const nav = navigator as Navigator & {
      wakeLock?: { request: (type: "screen") => Promise<{ release: () => Promise<void> }> };
    };
    const acquire = () => {
      if (document.visibilityState === "visible" && nav.wakeLock) {
        nav.wakeLock
          .request("screen")
          .then((l) => (lock = l))
          .catch(() => undefined);
      }
    };
    acquire();
    document.addEventListener("visibilitychange", acquire);
    return () => {
      document.removeEventListener("visibilitychange", acquire);
      void lock?.release().catch(() => undefined);
    };
  }, []);

  // korekce hodin proti serveru (vzorek s nejkratší odezvou)
  useEffect(() => {
    const samples: { offset: number; rtt: number }[] = [];
    const sync = async () => {
      try {
        const sentAt = Date.now();
        const response = await fetch("/api/live/clock", { cache: "no-store" });
        const receivedAt = Date.now();
        const body = (await response.json()) as { now: number };
        samples.push(clockSample(sentAt, receivedAt, body.now));
        if (samples.length > 5) samples.shift();
        const best = pickOffset(samples);
        if (best !== null) {
          offsetRef.current = best;
          setOffset(best);
          void saveValue("clockOffset", best);
        }
      } catch {
        // offline – platí poslední známý offset
      }
    };
    void sync();
    const id = window.setInterval(sync, 30_000);
    return () => window.clearInterval(id);
  }, []);

  useEffect(() => {
    let id: number | undefined;
    const tick = () => {
      setNow(Date.now());
      id = window.setTimeout(tick, 250);
    };
    tick();
    return () => window.clearTimeout(id);
  }, []);

  const flushStation = useCallback(
    async (station: StationKind) => {
      const batch = nextFinishBatch(queuesRef.current[station]);
      if (batch.length === 0) return;
      batch.forEach((op) => inFlight.current.add(op.id));
      try {
        const response = await fetch("/api/live/finish", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ops: batch }),
          cache: "no-store",
          credentials: "same-origin",
        });
        if (response.ok) {
          const body = (await response.json()) as { results: FinishOpResult[] };
          setQueue(station, (s) => applyFinishAck(s, body.results));
          if (station === "bibs") reloadPairing.current();
          setOnline(true);
          setProblem(null);
          setLastSyncAt(Date.now());
        } else if (response.status === 422) {
          // A2: mimo den závodu a mimo test se zápisy neukládají – neopakovat, ať se
          // neodešlou až v den závodu do ostrých dat.
          const ids = batch.map((op) => op.id);
          setQueue(station, (s) => rejectFinishBatch(s, ids, "race_day_only"));
          setOnline(true);
        } else {
          if (response.status === 401) setProblem("login");
          if (response.status === 403) setProblem("forbidden");
          setOnline(response.status < 500 && response.status !== 429);
          setQueue(station, (s) => scheduleFinishRetry(s, Date.now()));
        }
      } catch {
        setOnline(false);
        setQueue(station, (s) => scheduleFinishRetry(s, Date.now()));
      } finally {
        batch.forEach((op) => inFlight.current.delete(op.id));
      }
    },
    [setQueue],
  );

  // odešle obě stanice (zvolenou první), každá má vlastní odstup po výpadku
  const flush = useCallback(async () => {
    if (sending.current) return;
    const due = dueFinishStations(queuesRef.current, Date.now(), kindRef.current).filter(
      (station) => canSwitch || station === kindRef.current,
    );
    if (due.length === 0) return;
    sending.current = true;
    try {
      for (const station of due) await flushStation(station);
    } finally {
      sending.current = false;
    }
  }, [flushStation, canSwitch]);

  useEffect(() => {
    if (!loaded) return;
    const id = window.setInterval(() => void flush(), 1000);
    const wake = () => {
      for (const station of FINISH_STATIONS) setQueue(station, (s) => ({ ...s, nextAttemptAt: 0 }));
      void flush();
    };
    const offline = () => setOnline(false);
    window.addEventListener("online", wake);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", wake);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("online", wake);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", wake);
    };
  }, [flush, loaded, setQueue]);

  const show = (message: string) => {
    setFlash(message);
    window.setTimeout(() => setFlash((current) => (current === message ? null : current)), 1500);
  };

  const punch = useCallback(() => {
    const at = stampNow(offsetRef.current);
    setQueue("watch", (s) => addFinishPunch(s, at, uuid));
    navigator.vibrate?.(25);
  }, [setQueue]);

  const submitBib = () => {
    const at = stampNow(offsetRef.current);
    const bib = Number(input);
    setInput("");
    inputRef.current?.focus();
    if (!Number.isInteger(bib) || bib < 1 || bib > 999) return;
    setQueue("bibs", (s) => addFinishBib(s, bib, at, uuid));
    navigator.vibrate?.(25);
    show(t("bibSaved", { bib }));
  };
  const submitRef = useRef(submitBib);
  useEffect(() => {
    submitRef.current = submitBib;
  });

  // klávesnice: mezerník / Enter = klik (Stopky)
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.repeat) return;
      if (kind === "watch" && (event.code === "Space" || event.key === "Enter")) {
        event.preventDefault();
        punch();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [kind, punch]);

  // Čísla: číslice, Backspace, Esc a Enter z fyzické klávesnice odkudkoli na stránce
  // (pole čísla je zaměřené; po kliku jinam se fokus vrátí do pole).
  useEffect(() => {
    if (kind !== "bibs") return;
    const onKey = (event: KeyboardEvent) => {
      const action = finishBibKeyAction(event);
      if (action === "ignore") return;
      event.preventDefault();
      if (action === "submit") submitRef.current();
      else setInput((value) => sanitizeFinishBibInput(value, event.key));
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [kind]);

  // fronta časů ze Stopek (jen stanice Čísla): každé 3 s a hned po odeslání čísla
  useEffect(() => {
    if (kind !== "bibs") return;
    let cancelled = false;
    let timer: number | undefined;
    const load = async () => {
      window.clearTimeout(timer);
      try {
        const response = await fetch("/api/live/finish", {
          cache: "no-store",
          credentials: "same-origin",
        });
        if (response.ok) {
          const body = (await response.json()) as { year: number; rows: PairingRow[] };
          if (!cancelled && body.year === year) setPairing(body.rows);
        }
      } catch {
        // offline – zůstává poslední známá fronta
      }
      if (!cancelled) timer = window.setTimeout(() => void load(), 3000);
    };
    reloadPairing.current = () => void load();
    void load();
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      reloadPairing.current = () => undefined;
    };
  }, [kind, year]);

  const press = (key: string) => {
    if (key === "C") setInput("");
    else if (key === "⌫") setInput((value) => value.slice(0, -1));
    else if (key === "OK") submitBib();
    else setInput((value) => (value.length >= 3 ? value : (value + key).replace(/^0+/, "")));
  };

  const chooseKind = (next: StationKind) => {
    if (!canSwitch) return;
    setChosenKind(next);
    void saveValue("finishStation", next);
  };

  const remove = (record: StationRecord) => {
    if (confirmDelete !== record.id) {
      setConfirmDelete(record.id);
      return;
    }
    setQueue(record.kind === "punch" ? "watch" : "bibs", (s) =>
      deleteFinishRecord(s, record.id, uuid, inFlight.current),
    );
    setConfirmDelete(null);
  };

  const recordKind = kind === "watch" ? "punch" : "bib";
  const counts = countFinish(queue, recordKind);
  const rows = queue.records.filter((r) => r.kind === recordKind);
  const active = rows.filter((r) => r.state !== "deleted" && r.state !== "rejected");
  const order = new Map(
    [...active].sort((a, b) => a.at - b.at).map((r, index) => [r.id, index + 1]),
  );
  const pending = queue.outbox.length;
  const other = otherStationPending(queues, kind);
  const pendingAll = pending + (canSwitch ? (other?.count ?? 0) : 0);
  const visibleOther = canSwitch ? other : null;
  const printDoc: FinishPrintDocument = {
    title: t("printTitle"),
    kindLabel: t(kind === "watch" ? "kindWatch" : "kindBibs"),
    year,
    operator: userName,
    printedAt: new Date().toLocaleString("cs-CZ", { timeZone: "Europe/Prague" }),
    total: counts.total,
    pending: counts.pending,
    rows: active
      .slice()
      .sort((a, b) => a.at - b.at)
      .map((row) => ({
        clock: clockTenths(row.at),
        value: row.kind === "bib" && row.bib ? String(row.bib) : clockTenths(row.at),
        pending: row.state === "pending",
      })),
  };
  const stateClass = (r: StationRecord) =>
    r.state === "applied" || r.state === "duplicate"
      ? "border-race-accent/60 text-race-accent"
      : r.state === "pending"
        ? "border-sky-500/60 text-sky-600 dark:text-sky-300"
        : r.state === "deleted"
          ? "border-race-line text-race-muted line-through"
          : "border-red-500/60 text-red-600 dark:text-red-400";

  const pairingView = projectPairing(pairing ?? [], pendingBibsOf(queues.bibs.records));
  const recentRows = rows.slice(0, RECENT);
  const syncBadge = (
    <span
      data-testid="sync-status"
      className={`rounded-full border px-3 py-1 text-xs font-semibold ${
        online && pendingAll === 0
          ? "border-race-accent/60 text-race-accent"
          : online
            ? "border-sky-500/60 text-sky-600 dark:text-sky-300"
            : "border-red-500/60 text-red-600 dark:text-red-400"
      }`}
    >
      {online ? t("online") : t("offline")} ·{" "}
      {visibleOther ? `${t(kind === "watch" ? "stationWatch" : "stationBibs")}: ` : ""}
      {t("queued", { count: pending })}
      {visibleOther
        ? ` · ${t("otherQueued", {
            station: t(visibleOther.station === "watch" ? "stationWatch" : "stationBibs"),
            count: visibleOther.count,
          })}`
        : ""}
    </span>
  );
  const countsBox = (
    <p
      data-testid="finish-counts"
      className={
        desktop
          ? "flex items-baseline gap-3 border border-race-line/50 bg-race-surface px-4 py-3 text-base"
          : "border border-race-line/50 bg-race-surface px-3 py-2 text-sm"
      }
    >
      {t(kind === "watch" ? "countPunches" : "countBibs")}:{" "}
      <strong
        className={`font-display tabular-nums ${desktop ? "text-5xl leading-none" : "text-lg"}`}
      >
        {counts.total}
      </strong>
      {counts.pending > 0 ? ` · ${t("countPending", { count: counts.pending })}` : ""}
      {counts.rejected > 0 ? ` · ${t("countRejected", { count: counts.rejected })}` : ""}
    </p>
  );
  const flashLine = flash ? (
    <p
      role="status"
      className={`text-center font-semibold text-race-accent ${desktop ? "text-xl" : "text-sm"}`}
    >
      {flash}
    </p>
  ) : null;
  const recentList = (
    <section
      aria-label={t("recent")}
      data-testid="finish-recent"
      className={desktop ? "flex min-h-0 min-w-0 flex-col" : undefined}
    >
      <h2 className={`mb-2 font-display font-semibold ${desktop ? "text-2xl" : "text-lg"}`}>
        {t("recent")}
      </h2>
      <ul
        className={
          desktop ? "flex max-h-[68vh] flex-col gap-1 overflow-y-auto pr-1" : "flex flex-col gap-1"
        }
      >
        {recentRows.map((record) => (
          <li
            key={record.id}
            className={`flex items-center gap-2 border border-race-line/50 bg-race-surface px-3 ${
              desktop ? "py-2.5 text-base" : "py-2 text-sm"
            }`}
          >
            <span className={`tabular-nums text-race-muted ${desktop ? "w-14" : "w-10"}`}>
              {order.has(record.id) ? `${order.get(record.id)}.` : ""}
            </span>
            {record.kind === "bib" ? (
              <strong
                className={`font-display tabular-nums ${desktop ? "w-20 text-3xl" : "w-14 text-xl"}`}
              >
                {record.bib}
              </strong>
            ) : null}
            <span className="flex-1 tabular-nums">{clockTenths(record.at)}</span>
            <span
              className={`rounded-full border px-2 py-0.5 font-semibold ${
                desktop ? "text-xs" : "text-[11px]"
              } ${stateClass(record)}`}
            >
              {t(`state.${record.state}`)}
            </span>
            {record.state !== "deleted" && record.state !== "rejected" ? (
              <button
                type="button"
                onClick={() => remove(record)}
                className="h-9 rounded-md border border-red-500/60 px-2 text-xs font-semibold text-red-600 dark:text-red-400"
              >
                {confirmDelete === record.id ? t("deleteConfirm") : t("delete")}
              </button>
            ) : null}
          </li>
        ))}
      </ul>
    </section>
  );

  return (
    <div
      data-testid="finish-layout"
      data-layout={desktop ? "desktop" : "phone"}
      data-kind={kind}
      className={
        desktop
          ? "mx-auto flex w-full max-w-[1800px] flex-col gap-4 px-6 pb-6 pt-4"
          : "mx-auto flex w-full max-w-md flex-col gap-4 px-3 pb-10 pt-4"
      }
    >
      <header className="flex flex-col gap-3">
        <div className="flex items-center justify-between gap-2">
          <Link
            href="/"
            className="inline-flex h-9 items-center text-sm font-semibold text-race-accent hover:underline"
          >
            ← mcvv.org
          </Link>
          {syncBadge}
        </div>
        <div className="flex items-end justify-between gap-2">
          <h1
            className={`font-display font-bold text-foreground dark:text-white ${
              desktop ? "text-4xl" : "text-2xl"
            }`}
          >
            {t("title", { year })}
            {!canSwitch ? ` · ${t(kind === "watch" ? "kindWatch" : "kindBibs")}` : ""}
          </h1>
          <div className="flex items-center gap-2">
            <McvvThermalPrintButton doc={printDoc} />
            <p
              data-testid="finish-clock"
              className={`font-display font-bold leading-none tabular-nums text-foreground dark:text-white ${
                desktop ? "text-6xl" : "text-3xl"
              }`}
            >
              <time suppressHydrationWarning>
                {now === null ? "--:--:--" : clockTenths(now + (offset ?? 0)).slice(0, 8)}
              </time>
            </p>
          </div>
        </div>
        {canSwitch ? (
          <div
            role="radiogroup"
            aria-label={t("station")}
            className={desktop ? "grid max-w-xl grid-cols-2 gap-2" : "grid grid-cols-2 gap-2"}
          >
            {(["watch", "bibs"] as const).map((value) => (
              <button
                key={value}
                type="button"
                role="radio"
                aria-checked={value === kind}
                onClick={() => chooseKind(value)}
                className={`h-12 rounded-md border text-base font-semibold ${
                  value === kind
                    ? "border-race-accent bg-race-accent-solid text-white"
                    : "border-race-line/60 bg-race-surface text-foreground"
                }`}
              >
                {t(value === "watch" ? "stationWatch" : "stationBibs")}
              </button>
            ))}
          </div>
        ) : null}
        {desktop ? null : countsBox}
        <p className="text-xs text-race-muted">
          {t("operator", { name: userName })} ·{" "}
          {offset === null ? t("clockUnknown") : t("clockOffset", { ms: offset })}
          {lastSyncAt ? ` · ${t("lastSync", { time: clockTenths(lastSyncAt).slice(0, 8) })}` : ""}
        </p>
        {problem ? (
          <p role="alert" className="text-sm text-red-600 dark:text-red-400">
            {t(problem === "login" ? "problemLogin" : "problemForbidden")}
          </p>
        ) : null}
      </header>

      {kind === "watch" ? (
        <div
          className={
            desktop
              ? "grid grid-cols-[minmax(0,1fr)_minmax(22rem,34rem)] gap-6"
              : "flex flex-col gap-4"
          }
        >
          <section className="flex flex-col gap-3">
            <button
              type="button"
              data-testid="finish-punch"
              onPointerDown={(event) => {
                event.preventDefault();
                punch();
              }}
              className={
                desktop
                  ? "h-[62vh] min-h-80 w-full select-none rounded-xl bg-race-accent-solid font-display text-[10rem] font-bold leading-none text-white hover:bg-race-accent-solid-hover active:scale-[0.995] active:brightness-110"
                  : "h-[42vh] min-h-56 w-full select-none bg-race-accent-solid font-display text-6xl font-bold text-white active:scale-[0.99] active:brightness-110"
              }
            >
              {t("punch")}
            </button>
            <p className={desktop ? "text-base text-race-muted" : "text-xs text-race-muted"}>
              {t("watchHint")}
            </p>
            {desktop ? (
              <p className="text-sm text-race-muted" data-testid="finish-shortcuts">
                <Kbd>{t("keySpace")}</Kbd> / <Kbd>Enter</Kbd> {t("shortcutPunch")}
              </p>
            ) : null}
          </section>
          {desktop ? (
            <div className="flex min-h-0 min-w-0 flex-col gap-4">
              {countsBox}
              {flashLine}
              {recentList}
            </div>
          ) : (
            <>
              {flashLine}
              {recentList}
            </>
          )}
        </div>
      ) : desktop ? (
        <div className="grid grid-cols-[minmax(20rem,28rem)_minmax(0,1fr)_minmax(0,1fr)] gap-6">
          <section className="flex flex-col gap-3" data-testid="finish-bib-entry">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                submitBib();
              }}
              className="grid gap-3"
            >
              <label
                htmlFor={FINISH_BIB_INPUT_ID}
                className="font-display text-xl font-semibold text-foreground dark:text-white"
              >
                {t("bibLabel")}
              </label>
              <input
                ref={inputRef}
                id={FINISH_BIB_INPUT_ID}
                data-testid="finish-bib-input"
                inputMode="numeric"
                enterKeyHint="done"
                autoComplete="off"
                autoCorrect="off"
                autoCapitalize="off"
                spellCheck={false}
                autoFocus
                value={input}
                onChange={(event) => setInput(typedFinishBib(event.target.value))}
                onKeyDown={(event) => {
                  if (event.key === "Escape") {
                    event.preventDefault();
                    setInput("");
                  }
                }}
                placeholder="–"
                className="h-28 w-full min-w-0 rounded-lg border-2 border-race-line/60 bg-race-surface text-center font-display text-8xl font-bold tabular-nums text-foreground focus:border-race-accent focus:outline-none dark:text-white"
              />
              <div className="grid grid-cols-[1fr_2fr] gap-3">
                <button
                  type="button"
                  data-testid="finish-bib-clear"
                  onClick={() => {
                    setInput("");
                    inputRef.current?.focus();
                  }}
                  className="h-16 rounded-lg border border-race-line/60 bg-race-surface font-display text-xl font-semibold text-foreground hover:bg-race-accent/10 dark:text-white"
                >
                  {t("bibClear")} <span className="text-sm text-race-muted">Esc</span>
                </button>
                <button
                  type="submit"
                  data-testid="finish-bib-submit"
                  className="h-16 rounded-lg bg-race-accent-solid font-display text-2xl font-bold text-white hover:bg-race-accent-solid-hover"
                >
                  {t("bibOk")} <span className="text-base font-semibold opacity-80">Enter</span>
                </button>
              </div>
            </form>
            {flashLine}
            {countsBox}
            <p className="text-sm text-race-muted" data-testid="finish-shortcuts">
              <Kbd>0–9</Kbd> {t("shortcutDigits")} · <Kbd>Enter</Kbd> {t("shortcutSubmit")} ·{" "}
              <Kbd>Backspace</Kbd> {t("shortcutBackspace")} · <Kbd>Esc</Kbd> {t("shortcutClear")}
            </p>
            <p className="text-sm text-race-muted">{t("bibsHint")}</p>
          </section>
          <PairingQueue view={pairingView} loaded={pairing !== null} desktop />
          {recentList}
        </div>
      ) : (
        <>
          <section className="flex flex-col gap-3">
            <output
              aria-live="polite"
              data-testid="finish-bib-display"
              className="flex h-20 items-center justify-center rounded-lg border border-race-line/60 bg-race-surface font-display text-5xl font-bold tabular-nums"
            >
              {input || "–"}
            </output>
            <div className="grid grid-cols-3 gap-2" data-testid="finish-keypad">
              {["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"].map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => press(key)}
                  className="h-16 rounded-lg border border-race-line/60 bg-race-surface font-display text-2xl font-bold"
                >
                  {key}
                </button>
              ))}
            </div>
            <button
              type="button"
              onClick={() => press("OK")}
              className="h-16 rounded-lg bg-race-accent-solid font-display text-2xl font-bold text-white"
            >
              {t("bibOk")}
            </button>
            <p className="text-xs text-race-muted">{t("bibsHint")}</p>
          </section>
          {flashLine}
          <PairingQueue view={pairingView} loaded={pairing !== null} desktop={false} />
          {recentList}
        </>
      )}
    </div>
  );
}

function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="rounded border border-race-line/70 bg-race-surface px-1.5 py-0.5 font-mono text-xs text-foreground dark:text-white">
      {children}
    </kbd>
  );
}

/**
 * Fronta časů ze Stopek na stanici Čísla: pořadí doběhu, čas kliku a napárované číslo.
 * Zvýrazněný řádek = klik, na který se napáruje příští zapsané číslo.
 */
function PairingQueue({
  view,
  loaded,
  desktop,
}: {
  view: PairingView;
  loaded: boolean;
  desktop: boolean;
}) {
  const t = useTranslations("Finish");
  const nextRef = useRef<HTMLLIElement>(null);
  const next = view.rows.find((row) => row.next) ?? null;
  useEffect(() => {
    if (desktop) nextRef.current?.scrollIntoView({ block: "center" });
  }, [desktop, view.nextPosition]);
  const rows = desktop ? view.rows : compactPairing(view);
  const summary = !loaded
    ? t("pairingLoading")
    : next
      ? t("pairingNext", {
          position: next.position,
          time: next.punchedAt === null ? "" : clockTenths(next.punchedAt),
        })
      : t("pairingWaiting", { position: view.nextPosition });
  const row = (item: PairingViewRow) => {
    const bib = item.bib ?? item.pendingBib;
    const issue = item.issues[0];
    return (
      <li
        key={item.position}
        ref={item.next ? nextRef : undefined}
        data-testid={item.next ? "pairing-next" : "pairing-row"}
        aria-current={item.next ? "step" : undefined}
        className={`grid grid-cols-[3.5rem_1fr_auto] items-center gap-2 border px-3 ${
          desktop ? "py-2 text-base" : "py-1.5 text-sm"
        } ${
          item.next
            ? "border-race-accent bg-race-accent/15 font-semibold"
            : bib !== null
              ? "border-race-line/40 bg-race-surface text-race-muted"
              : "border-race-line/60 bg-race-surface"
        }`}
      >
        <span className="tabular-nums">{item.position}.</span>
        <span className="tabular-nums">
          {item.punchedAt === null ? t("pairingNoPunch") : clockTenths(item.punchedAt)}
        </span>
        <span className="flex items-center gap-2">
          {issue ? (
            <span className="rounded-full border border-red-500/60 px-2 py-0.5 text-[11px] font-semibold text-red-600 dark:text-red-400">
              {t(`issue.${issue}`)}
            </span>
          ) : null}
          {item.next ? (
            <span className="rounded-full bg-race-accent-solid px-2 py-0.5 text-xs font-bold text-white">
              {t("pairingNextBadge")}
            </span>
          ) : bib !== null ? (
            <strong
              className={`font-display tabular-nums ${desktop ? "text-2xl" : "text-lg"} ${
                item.bib === null
                  ? "text-sky-600 dark:text-sky-300"
                  : "text-foreground dark:text-white"
              }`}
              title={item.bib === null ? t("pairingPendingBib") : undefined}
            >
              {bib}
            </strong>
          ) : (
            <span className="text-race-muted">–</span>
          )}
        </span>
      </li>
    );
  };
  return (
    <section
      aria-label={t("pairingTitle")}
      data-testid="finish-pairing"
      className={desktop ? "flex min-h-0 min-w-0 flex-col" : "flex flex-col gap-2"}
    >
      <h2 className={`font-display font-semibold ${desktop ? "mb-1 text-2xl" : "text-lg"}`}>
        {t("pairingTitle")}
      </h2>
      <p
        className={`${desktop ? "mb-2 text-base" : "text-sm"} ${next ? "text-race-accent" : "text-race-muted"}`}
        data-testid="pairing-summary"
      >
        {summary}
        {loaded && view.unpairedPunches > 1
          ? ` · ${t("pairingUnpaired", { count: view.unpairedPunches })}`
          : ""}
      </p>
      {rows.length ? (
        <ol
          className={
            desktop
              ? "flex max-h-[68vh] flex-col gap-1 overflow-y-auto pr-1"
              : "flex flex-col gap-1"
          }
        >
          {rows.map(row)}
        </ol>
      ) : loaded ? (
        <p className="text-sm text-race-muted">{t("pairingEmpty")}</p>
      ) : null}
    </section>
  );
}
