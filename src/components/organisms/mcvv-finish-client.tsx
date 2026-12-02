"use client";

import { useTranslations } from "next-intl";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

import { useFinishDesktopLayout } from "@/hooks/use-finish-desktop";
import { McvvLiveVersionWatcher } from "@/components/molecules/mcvv-live-version-watcher";
import { Link } from "@/i18n/routing";
import { McvvFinishLivePrint } from "@/components/organisms/mcvv-finish-live-print";
import type { FinishOpResult } from "@/lib/live/finish-core";
import { formatRaceTime } from "@/lib/utils";
import {
  addFinishBib,
  addFinishPunch,
  editFinishBib,
  applyFinishAck,
  countFinish,
  deleteFinishRecord,
  dueFinishStations,
  EMPTY_FINISH_QUEUE,
  FINISH_STATIONS,
  finishQueueKey,
  nextFinishBatch,
  otherStationPending,
  pauseFinishRetry,
  rejectFinishBatch,
  reviveFinishQueue,
  scheduleFinishRetry,
  type FinishQueue,
  type StationKind,
  type StationRecord,
} from "@/lib/live/finish-queue-core";
import {
  compactPairing,
  overlayBibEdits,
  pendingBibsOf,
  projectPairing,
  type PairingRow,
  type PairingView,
  type PairingViewRow,
  STATION_KEY_SEPARATOR,
  watchQueue,
  type WatchQueueRow,
} from "@/lib/live/finish-pairing-view";
import { stationCode } from "@/lib/live/finish-layout";
import type { FinishSummary } from "@/lib/live/finish-summary";
import {
  DELETE_LAST_ARM_MS,
  FINISH_BIB_INPUT_ID,
  finishBibKeyAction,
  isFinishBlankBibKey,
  shouldRefocusBibInput,
  formatFinishClock,
  sanitizeFinishBibInput,
  typedFinishBib,
} from "@/lib/live/finish-layout";
import { clockSample, pickOffset } from "@/lib/live/queue-core";
import {
  finishTestStorageFamilies,
  loadValue,
  purgeStaleTestStorage,
  saveValue,
  testRunSessionTag,
} from "@/lib/live/queue-store";
import { decideFinishFlushFailure } from "@/lib/live/finish-flush-core";
import {
  evaluateStaleFinishOutbox,
  finishQueueAgeParts,
  type StaleFinishOutbox,
} from "@/lib/live/finish-stale-queue";

type Props = {
  year: number;
  /** ID běžícího testu (9026); mimo test nedefinované. */
  testRunId?: number;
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
  return formatFinishClock(ms, true);
}

function staleQueueAgeLabel(
  t: (key: string, values?: Record<string, string | number>) => string,
  stale: StaleFinishOutbox,
): string {
  if (stale.ageMs === null) return t("staleQueueAgeUnknown");
  const parts = finishQueueAgeParts(stale.ageMs);
  if (parts.days > 0) return t("staleQueueAgeDays", parts);
  if (parts.hours > 0) return t("staleQueueAgeHours", parts);
  return t("staleQueueAgeMinutes", { count: Math.max(1, parts.minutes) });
}

/**
 * Stanice v cíli (#252): Stopky (klik při průběhu cílovou čárou) a Čísla (opis čísel v pořadí
 * doběhu). Fronta v zařízení přežije výpadek sítě i zavření prohlížeče a dosynchronizuje se;
 * čas zařízení se koriguje proti serveru stejně jako na mezičasech.
 */
export function McvvFinishClient({
  year,
  testRunId,
  userId,
  userName,
  locale,
  lockedKind,
  canSwitch,
}: Props) {
  const t = useTranslations("Finish");
  const sessionTag = testRunSessionTag(testRunId);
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
  const [problem, setProblem] = useState<"login" | "forbidden" | "test_ended" | null>(null);
  const [lastSyncAt, setLastSyncAt] = useState<number | null>(null);
  const [input, setInput] = useState("");
  const [confirmDelete, setConfirmDelete] = useState<string | null>(null);
  const [now, setNow] = useState<number | null>(null);
  const [flash, setFlash] = useState<string | null>(null);
  /** Místní opravy už odeslaných čísel (bibKey → nové číslo), než se fronta znovu načte. */
  const [bibOverrides, setBibOverrides] = useState<Map<string, number | null>>(() => new Map());
  const inFlight = useRef<Set<string>>(new Set());
  const sending = useRef(false);
  /** PC (≥ 1024 px, myš/trackpad): široké rozložení, pole čísla a fyzická klávesnice. */
  const desktop = useFinishDesktopLayout();
  const inputRef = useRef<HTMLInputElement>(null);
  /** Fronta časů ze Stopek (párování pořadím ze serveru) pro stanici Čísla. */
  const [pairing, setPairing] = useState<PairingRow[] | null>(null);
  const pairingRef = useRef<PairingRow[] | null>(null);
  const [summary, setSummary] = useState<FinishSummary | null>(null);
  const reloadPairing = useRef<() => void>(() => undefined);
  /**
   * Kód této stanice (záložky): víc obrazovek Stopek najednou se v jedné frontě rozliší.
   * Drží se v sessionStorage (přežije obnovení stránky, nová záložka = nová stanice).
   */
  const [station, setStation] = useState<string | null>(null);
  const stationRef = useRef<string | null>(null);
  const newRecordId = useCallback(
    () => (stationRef.current ? `${stationRef.current}${STATION_KEY_SEPARATOR}${uuid()}` : uuid()),
    [],
  );

  const setQueue = useCallback(
    (station: StationKind, update: (state: FinishQueue) => FinishQueue) => {
      const next = update(queuesRef.current[station]);
      queuesRef.current = { ...queuesRef.current, [station]: next };
      setQueuesState(queuesRef.current);
      void saveValue(finishQueueKey(year, userId, station, sessionTag), next);
    },
    [year, userId, sessionTag],
  );

  useEffect(() => {
    kindRef.current = kind;
  }, [kind]);

  useEffect(() => {
    void (async () => {
      let code: string | null = null;
      try {
        code = window.sessionStorage.getItem("mcvvFinishStation");
      } catch {
        code = null;
      }
      if (!code || !/^[A-Z0-9]{4}$/.test(code)) {
        code = stationCode(Math.random);
        try {
          window.sessionStorage.setItem("mcvvFinishStation", code);
        } catch {
          // bez sessionStorage platí kód do zavření stránky
        }
      }
      stationRef.current = code;
      setStation(code);
    })();
  }, []);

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
      await purgeStaleTestStorage({
        year,
        sessionTag,
        families: finishTestStorageFamilies(userId),
      });
      if (cancelled) return;
      const [watch, bibs] = await Promise.all(
        FINISH_STATIONS.map(async (station) =>
          reviveFinishQueue(await loadValue(finishQueueKey(year, userId, station, sessionTag))),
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
  }, [year, userId, sessionTag]);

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
          reloadPairing.current();
          setOnline(true);
          setProblem(null);
          setLastSyncAt(Date.now());
        } else {
          const body = await response.json().catch(() => null);
          const decision = decideFinishFlushFailure(response.status, body);
          if (decision.action === "reject") {
            // A2: mimo den závodu a mimo test se zápisy neukládají – neopakovat, ať se
            // neodešlou až v den závodu do ostrých dat.
            const ids = batch.map((op) => op.id);
            setQueue(station, (s) => rejectFinishBatch(s, ids, decision.note));
            setOnline(true);
          } else if (decision.action === "pause") {
            // Test skončil: frontu nechat na ruční odeslání po prodloužení, nehlasit Offline.
            setQueue(station, (s) => pauseFinishRetry(s));
            setOnline(true);
            setProblem(decision.problem);
          } else {
            if (decision.problem) setProblem(decision.problem);
            setOnline(decision.online);
            setQueue(station, (s) => scheduleFinishRetry(s, Date.now()));
          }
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

  const sendBibsNow = useCallback(() => {
    setQueue("bibs", (s) => ({ ...s, nextAttemptAt: 0 }));
    void flush();
  }, [flush, setQueue]);

  const retryFlushNow = useCallback(() => {
    for (const station of FINISH_STATIONS) setQueue(station, (s) => ({ ...s, nextAttemptAt: 0 }));
    void flush();
  }, [flush, setQueue]);

  const show = (message: string, ms = 1500) => {
    setFlash(message);
    window.setTimeout(() => setFlash((current) => (current === message ? null : current)), ms);
  };

  const punch = useCallback(() => {
    const at = stampNow(offsetRef.current);
    setQueue("watch", (s) => addFinishPunch(s, at, newRecordId));
    navigator.vibrate?.(25);
  }, [setQueue, newRecordId]);

  const isDuplicateBib = (bib: number) =>
    queuesRef.current.bibs.records.some(
      (r) => r.kind === "bib" && r.bib === bib && r.state !== "deleted" && r.state !== "rejected",
    ) || (pairingRef.current ?? []).some((row) => row.bib === bib);

  const submitBib = (value?: number | null) => {
    const at = stampNow(offsetRef.current);
    const bib = value !== undefined ? value : Number(input);
    setInput("");
    inputRef.current?.focus();
    if (bib !== null && (!Number.isInteger(bib) || bib < 1 || bib > 999)) return;
    // jen upozornění – zapíše se i tak (párování pořadím se nemění, 2× číslo řeší Měření)
    const twice = bib !== null && isDuplicateBib(bib);
    setQueue("bibs", (s) => addFinishBib(s, bib, at, newRecordId));
    navigator.vibrate?.(twice ? [40, 60, 40] : 25);
    if (bib === null) show(t("blankSaved"));
    else if (twice) show(t("bibDuplicate", { bib }), 4000);
    else show(t("bibSaved", { bib }));
  };

  const editBib = (recordId: string, bib: number | null) => {
    const current = queuesRef.current.bibs.records.find((r) => r.id === recordId);
    const previous =
      current?.bib ?? (pairingRef.current ?? []).find((row) => row.bibKey === recordId)?.bib;
    if (previous === bib) return;
    setQueue("bibs", (s) => editFinishBib(s, recordId, bib, newRecordId, inFlight.current));
    setBibOverrides((map) => {
      const next = new Map(map);
      next.set(recordId, bib);
      return next;
    });
    const twice = bib !== null && isDuplicateBib(bib) && previous !== bib;
    navigator.vibrate?.(twice ? [40, 60, 40] : 25);
    if (bib === null) show(t("bibEditedBlank"));
    else if (twice) show(t("bibDuplicate", { bib }), 4000);
    else show(t("bibEdited", { bib }));
    inputRef.current?.focus();
  };
  const remove = (record: StationRecord) => {
    if (confirmDelete !== record.id) {
      setConfirmDelete(record.id);
      return;
    }
    setQueue(record.kind === "punch" ? "watch" : "bibs", (s) =>
      deleteFinishRecord(s, record.id, newRecordId, inFlight.current),
    );
    setConfirmDelete(null);
  };

  /**
   * Oprava překlepu z klávesnice: Delete v prázdném poli označí poslední zapsané číslo,
   * druhý Delete (do 4 s) ho smaže – stejné dvoukrokové mazání jako tlačítkem.
   */
  const deleteLastBib = () => {
    const last = [...queuesRef.current.bibs.records]
      .filter((r) => r.kind === "bib" && r.state !== "deleted" && r.state !== "rejected")
      .sort((a, b) => b.at - a.at)[0];
    if (!last) return;
    const armed = confirmDelete === last.id;
    remove(last);
    if (armed) {
      show(t("deleteLastDone", { bib: last.bib ?? "" }), 2500);
      return;
    }
    show(t("deleteLastArm", { bib: last.bib ?? "" }), DELETE_LAST_ARM_MS);
    window.setTimeout(
      () => setConfirmDelete((current) => (current === last.id ? null : current)),
      DELETE_LAST_ARM_MS,
    );
  };
  const submitRef = useRef(submitBib);
  const deleteLastRef = useRef(deleteLastBib);
  const inputValueRef = useRef(input);
  useEffect(() => {
    submitRef.current = submitBib;
    deleteLastRef.current = deleteLastBib;
    inputValueRef.current = input;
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
      else if (action === "blank") submitRef.current(null);
      else if (event.key === "Delete" && inputValueRef.current === "") deleteLastRef.current();
      else setInput((value) => sanitizeFinishBibInput(value, event.key));
      inputRef.current?.focus();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [kind]);

  // PC Čísla: fokus trvale v poli čísla – po načtení, po kliku jinam, po návratu do okna
  // i po zavření menu/dialogu (fokus spadne na body). Mobil pole nemá (žádná systémová
  // klávesnice), klávesy z případné fyzické klávesnice obslouží handler výše.
  useEffect(() => {
    if (kind !== "bibs" || !desktop) return;
    const refocus = () => {
      const el = inputRef.current;
      if (!el || document.activeElement === el) return;
      if (shouldRefocusBibInput(document.activeElement as HTMLElement | null)) {
        el.focus({ preventScroll: true });
      }
    };
    const later = () => window.setTimeout(refocus, 0);
    refocus();
    document.addEventListener("pointerup", later);
    document.addEventListener("focusout", later);
    window.addEventListener("focus", later);
    document.addEventListener("visibilitychange", later);
    const guard = window.setInterval(refocus, 500);
    return () => {
      document.removeEventListener("pointerup", later);
      document.removeEventListener("focusout", later);
      window.removeEventListener("focus", later);
      document.removeEventListener("visibilitychange", later);
      window.clearInterval(guard);
    };
  }, [kind, desktop, loaded]);

  // společná fronta kliků všech stanic + párování + souhrn: každé 3 s a hned po odeslání
  useEffect(() => {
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
          const body = (await response.json()) as {
            year: number;
            rows: PairingRow[];
            summary?: FinishSummary;
          };
          if (!cancelled && body.year === year) {
            setPairing(body.rows);
            pairingRef.current = body.rows;
            setSummary(body.summary ?? null);
            setBibOverrides((map) => {
              if (map.size === 0) return map;
              const next = new Map(map);
              for (const row of body.rows) {
                if (row.bibKey && next.has(row.bibKey) && next.get(row.bibKey) === row.bib) {
                  next.delete(row.bibKey);
                }
              }
              return next.size === map.size ? map : next;
            });
          }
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
  }, [year]);

  const press = (key: string) => {
    if (key === "C") setInput("");
    else if (key === "⌫") setInput((value) => value.slice(0, -1));
    else if (key === "OK") submitBib();
    else setInput((value) => (value.length >= 3 ? value : (value + key).replace(/^0+/, "")));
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
  // stáří fronty bere existující tik hodin (`now`); prázdná fronta žádný interval nepřidává
  const staleQueue =
    problem !== "test_ended" && kind === "bibs" && queue.outbox.length > 0 && now !== null
      ? evaluateStaleFinishOutbox(queue.outbox, now)
      : null;
  const stateClass = (r: StationRecord) =>
    r.state === "applied" || r.state === "duplicate"
      ? "border-race-accent/60 text-race-accent"
      : r.state === "pending"
        ? "border-sky-500/60 text-sky-600 dark:text-sky-300"
        : r.state === "deleted"
          ? "border-race-line text-race-muted line-through"
          : "border-red-500/60 text-red-600 dark:text-red-400";

  const pairingView = projectPairing(
    overlayBibEdits(pairing ?? [], bibOverrides),
    pendingBibsOf(queues.bibs.records),
  );
  const sharedWatch = watchQueue(pairing ?? [], queues.watch.records, station);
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
      {t(kind === "watch" ? "countPunchesAll" : "countBibs")}:{" "}
      <strong
        className={`font-display tabular-nums ${desktop ? "text-5xl leading-none" : "text-lg"}`}
      >
        {kind === "watch" ? sharedWatch.length : counts.total}
      </strong>
      {kind === "watch" ? ` · ${t("countOwn", { count: counts.total })}` : ""}
      {counts.pending > 0 ? ` · ${t("countPending", { count: counts.pending })}` : ""}
      {counts.rejected > 0 ? ` · ${t("countRejected", { count: counts.rejected })}` : ""}
    </p>
  );
  const summaryTiles = (
    <SummaryTiles
      summary={summary}
      desktop={desktop}
      clicks={sharedWatch.length}
      ownClicks={counts.total}
      pending={counts.pending}
      rejected={counts.rejected}
      clock={now === null ? "--:--:--" : formatFinishClock(now + (offset ?? 0))}
      status={syncBadge}
    />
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
              record.state === "deleted" || record.state === "rejected" ? (
                <strong
                  className={`font-display tabular-nums ${desktop ? "w-20 text-3xl" : "w-14 text-xl"}`}
                >
                  {record.bib ?? "–"}
                </strong>
              ) : (
                <EditableFinishBib
                  bib={record.bib ?? null}
                  desktop={desktop}
                  onSave={(bib) => editBib(record.id, bib)}
                />
              )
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
          ? "mx-auto flex min-h-[100dvh] w-full max-w-[1800px] flex-col gap-3 px-6 pb-4 pt-3"
          : "mx-auto flex w-full max-w-md flex-col gap-4 px-3 pb-10 pt-4"
      }
    >
      <McvvLiveVersionWatcher hasPendingQueue={pendingAll > 0} />
      <header className="flex shrink-0 flex-col gap-2">
        <div
          data-testid="finish-header"
          className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1"
        >
          <div className="flex min-w-0 items-baseline gap-3">
            <Link
              href="/"
              className="inline-flex h-9 shrink-0 items-center text-sm font-semibold text-race-accent hover:underline"
            >
              ← mcvv.org
            </Link>
            <h1 className="min-w-0 truncate whitespace-nowrap font-display text-base font-semibold text-foreground dark:text-white sm:text-lg">
              {t("title", { year })}
            </h1>
          </div>
          <p className="max-w-full text-right text-xs text-race-muted">
            {t("operator", { name: userName })}
            {station ? ` · ${t("stationCode", { code: station })}` : ""} ·{" "}
            {offset === null ? t("clockUnknown") : t("clockOffset", { ms: offset })}
            {lastSyncAt ? ` · ${t("lastSync", { time: clockTenths(lastSyncAt).slice(0, 8) })}` : ""}
          </p>
        </div>
        <div className={desktop ? "relative flex items-start gap-3" : "flex flex-col gap-2"}>
          {summaryTiles}
          {loaded ? (
            <McvvFinishLivePrint
              key={kind}
              kind={kind}
              year={year}
              userId={userId}
              userName={userName}
              stationLabel={`${t("title", { year })} · ${t(kind === "watch" ? "kindWatch" : "kindBibs")}`}
              records={queue.records}
              desktop={desktop}
            />
          ) : null}
        </div>
        {problem ? (
          <div
            role="alert"
            data-testid="finish-problem"
            className={
              problem === "test_ended"
                ? "grid gap-2 border border-amber-500/70 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200"
                : "text-sm text-red-600 dark:text-red-400"
            }
          >
            <p>
              {t(
                problem === "login"
                  ? "problemLogin"
                  : problem === "forbidden"
                    ? "problemForbidden"
                    : "problemTestEnded",
              )}
            </p>
            {problem === "test_ended" ? (
              <button
                type="button"
                data-testid="finish-test-ended-send"
                onClick={retryFlushNow}
                className="h-11 w-full bg-race-accent-solid font-semibold text-white hover:bg-race-accent-solid-hover"
              >
                {t("staleQueueSendNow")}
              </button>
            ) : null}
          </div>
        ) : null}
      </header>

      {staleQueue ? (
        <div
          role="alert"
          data-testid="stale-bib-queue"
          className={
            staleQueue.severity === "critical"
              ? "grid gap-2 border border-red-500/80 bg-red-500/15 p-3 text-sm text-red-800 dark:text-red-200"
              : "grid gap-2 border border-amber-500/70 bg-amber-500/10 p-3 text-sm text-amber-800 dark:text-amber-200"
          }
        >
          <p className="font-semibold">{t("staleQueueTitle")}</p>
          <p>
            {t("staleQueueBody", {
              count: staleQueue.count,
              age: staleQueueAgeLabel(t, staleQueue),
            })}
          </p>
          <button
            type="button"
            data-testid="stale-bib-queue-send"
            onClick={sendBibsNow}
            className="h-11 w-full bg-race-accent-solid font-semibold text-white hover:bg-race-accent-solid-hover"
          >
            {t("staleQueueSendNow")}
          </button>
        </div>
      ) : null}

      {kind === "watch" ? (
        <div
          className={
            desktop
              ? "grid min-h-0 flex-1 grid-cols-[auto_minmax(0,1fr)] gap-4"
              : "flex flex-col gap-4"
          }
        >
          <section className="flex shrink-0 flex-col gap-2">
            <button
              type="button"
              data-testid="finish-punch"
              onPointerDown={(event) => {
                event.preventDefault();
                punch();
              }}
              className={
                desktop
                  ? "h-40 w-52 select-none rounded-xl bg-race-accent-solid font-display text-6xl font-bold leading-none text-white hover:bg-race-accent-solid-hover active:scale-[0.995] active:brightness-110"
                  : "h-[42vh] min-h-56 w-full select-none bg-race-accent-solid font-display text-6xl font-bold text-white active:scale-[0.99] active:brightness-110"
              }
            >
              {t("punch")}
            </button>
            <p className={desktop ? "max-w-52 text-xs text-race-muted" : "text-xs text-race-muted"}>
              {t("watchHint")}
            </p>
            {desktop ? (
              <p className="max-w-52 text-xs text-race-muted" data-testid="finish-shortcuts">
                <Kbd>{t("keySpace")}</Kbd> / <Kbd>Enter</Kbd> {t("shortcutPunch")}
              </p>
            ) : null}
          </section>
          <div
            className={
              desktop ? "flex min-h-0 min-w-0 flex-1 flex-col gap-2" : "flex flex-col gap-3"
            }
          >
            {flashLine}
            <WatchQueueList
              rows={sharedWatch}
              loaded={pairing !== null}
              desktop={desktop}
              confirmDelete={confirmDelete}
              onDelete={(id) => {
                const record = queues.watch.records.find((r) => r.id === id);
                if (record) remove(record);
              }}
            />
          </div>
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
                  } else if (event.key === "Delete" && input === "") {
                    event.preventDefault();
                    deleteLastBib();
                  } else if (isFinishBlankBibKey(event)) {
                    event.preventDefault();
                    submitBib(null);
                  }
                }}
                placeholder="–"
                className="h-28 w-full min-w-0 rounded-lg border-2 border-race-line/60 bg-race-surface text-center font-display text-8xl font-bold tabular-nums text-foreground focus:border-race-accent focus:outline-none dark:text-white"
              />
              <div className="grid grid-cols-[1fr_1fr_2fr] gap-3">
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
                  type="button"
                  data-testid="finish-bib-blank"
                  onClick={() => submitBib(null)}
                  className="h-16 rounded-lg border border-race-line/60 bg-race-surface font-display text-xl font-semibold text-foreground hover:bg-race-accent/10 dark:text-white"
                >
                  {t("blankBib")} <span className="text-sm text-race-muted">–</span>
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
              <Kbd>Backspace</Kbd> {t("shortcutBackspace")} · <Kbd>Esc</Kbd> {t("shortcutClear")} ·{" "}
              <Kbd>–</Kbd> {t("shortcutBlank")} · <Kbd>Delete</Kbd> 2× {t("shortcutDeleteLast")}
            </p>
            <p className="text-sm text-race-muted">{t("bibsHint")}</p>
          </section>
          <PairingQueue view={pairingView} loaded={pairing !== null} desktop onEdit={editBib} />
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
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                data-testid="finish-bib-blank"
                onClick={() => submitBib(null)}
                className="h-16 rounded-lg border border-race-line/60 bg-race-surface font-display text-2xl font-bold"
              >
                {t("blankBib")}
              </button>
              <button
                type="button"
                onClick={() => press("OK")}
                className="h-16 rounded-lg bg-race-accent-solid font-display text-2xl font-bold text-white"
              >
                {t("bibOk")}
              </button>
            </div>
            <p className="text-xs text-race-muted">{t("bibsHint")}</p>
          </section>
          {flashLine}
          <PairingQueue
            view={pairingView}
            loaded={pairing !== null}
            desktop={false}
            onEdit={editBib}
          />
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

/** In-line oprava čísla ve frontě: Enter / Uložit zapíše, Esc zruší, časy ostatních se nemění. */
function EditableFinishBib({
  bib,
  desktop,
  onSave,
}: {
  bib: number | null;
  desktop: boolean;
  onSave: (bib: number | null) => void;
}) {
  const t = useTranslations("Finish");
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState("");
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) {
      ref.current?.focus();
      ref.current?.select();
    }
  }, [editing]);
  const commit = () => {
    const next = value === "" ? null : Number(value);
    if (next !== null && (!Number.isInteger(next) || next < 1 || next > 999)) return;
    setEditing(false);
    if (next === bib) return;
    onSave(next);
  };
  if (!editing) {
    return (
      <button
        type="button"
        data-testid="pairing-bib-edit"
        title={t("editBibHint")}
        onClick={() => {
          setValue(bib === null ? "" : String(bib));
          setEditing(true);
        }}
        className={`rounded px-1 text-left font-display font-bold tabular-nums hover:bg-race-accent/15 focus:outline-none focus:ring-2 focus:ring-race-accent ${
          desktop ? "min-w-14 text-2xl" : "min-w-10 text-lg"
        }`}
      >
        {bib === null ? t("blankBib") : bib}
      </button>
    );
  }
  return (
    <span className="flex items-center gap-1">
      <input
        ref={ref}
        data-testid="pairing-bib-input"
        inputMode="numeric"
        enterKeyHint="done"
        autoComplete="off"
        value={value}
        aria-label={t("bibLabel")}
        onChange={(event) => setValue(typedFinishBib(event.target.value))}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            event.stopPropagation();
            commit();
          } else if (event.key === "Escape") {
            event.preventDefault();
            event.stopPropagation();
            setEditing(false);
          } else if (isFinishBlankBibKey(event)) {
            event.preventDefault();
            event.stopPropagation();
            setEditing(false);
            if (bib !== null) onSave(null);
          }
        }}
        onBlur={() => setEditing(false)}
        className={`h-10 w-20 rounded border-2 border-race-accent bg-race-surface px-1 text-center font-display font-bold tabular-nums focus:outline-none ${
          desktop ? "text-2xl" : "text-lg"
        }`}
      />
      <button
        type="button"
        data-testid="pairing-bib-save"
        onMouseDown={(event) => event.preventDefault()}
        onClick={commit}
        className="h-9 rounded-md bg-race-accent-solid px-2 text-xs font-semibold text-white"
      >
        {t("editBibSave")}
      </button>
    </span>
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
  onEdit,
}: {
  view: PairingView;
  loaded: boolean;
  desktop: boolean;
  onEdit: (recordId: string, bib: number | null) => void;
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
          ) : item.bibKey || item.pendingRecordId ? (
            <span
              className={
                item.bib === null && item.pendingRecordId
                  ? "text-sky-600 dark:text-sky-300"
                  : undefined
              }
              title={item.pendingRecordId ? t("pairingPendingBib") : t("editBibHint")}
            >
              <EditableFinishBib
                bib={bib}
                desktop={desktop}
                onSave={(value) => onEdit((item.pendingRecordId ?? item.bibKey)!, value)}
              />
            </span>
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

/** Souhrn nahoře: v cíli, časy bez čísla, na trati, na startu, kliky a hodiny se stavem. */
function SummaryTiles({
  summary,
  desktop,
  clicks,
  ownClicks,
  pending,
  rejected,
  clock,
  status,
}: {
  summary: FinishSummary | null;
  desktop: boolean;
  clicks: number;
  ownClicks: number;
  pending: number;
  rejected: number;
  clock: string;
  status: ReactNode;
}) {
  const t = useTranslations("Finish");
  const tiles = [
    { key: "finished", label: t("sumFinished"), value: summary?.finished, accent: false },
    {
      key: "unpaired",
      label: t("sumUnpaired"),
      value: summary?.unpairedPunches,
      accent: (summary?.unpairedPunches ?? 0) > 0,
    },
    { key: "onCourse", label: t("sumOnCourse"), value: summary?.onCourse, accent: false },
    { key: "atStart", label: t("sumAtStart"), value: summary?.atStart, accent: false },
  ] as const;
  return (
    <dl
      data-testid="finish-summary"
      className={
        desktop
          ? "grid min-w-0 flex-1 grid-cols-3 gap-2 min-[1280px]:grid-cols-6"
          : "grid grid-cols-2 gap-1.5 sm:grid-cols-3"
      }
    >
      {tiles.map((tile) => (
        <div
          key={tile.key}
          data-testid={`finish-summary-${tile.key}`}
          className={`flex flex-col border bg-race-surface ${
            desktop ? "gap-0.5 rounded-md px-3 py-2" : "rounded-md px-2 py-1.5"
          } ${tile.accent ? "border-amber-500/70" : "border-race-line/50"}`}
        >
          <dt
            className={`text-race-muted ${desktop ? "text-[11px] font-semibold leading-tight" : "text-[10px] leading-tight"}`}
          >
            {tile.label}
          </dt>
          <dd
            className={`font-display font-bold leading-none tabular-nums text-foreground dark:text-white ${
              desktop ? "text-3xl" : "text-2xl"
            }`}
          >
            {tile.value ?? "–"}
          </dd>
        </div>
      ))}
      <div
        data-testid="finish-summary-clicks"
        className={`flex flex-col border-2 border-race-accent bg-race-accent/10 ${
          desktop ? "gap-0.5 rounded-md px-3 py-2" : "rounded-md px-2 py-1.5"
        }`}
      >
        <dt
          className={`font-semibold text-race-accent ${desktop ? "text-[11px] leading-tight" : "text-[10px] leading-tight"}`}
        >
          {t("countPunchesAll")}
        </dt>
        <dd
          data-testid="finish-counts"
          className={`font-display font-bold leading-none tabular-nums text-foreground dark:text-white ${
            desktop ? "text-3xl" : "text-2xl"
          }`}
        >
          {clicks}
        </dd>
        <p className="text-[10px] leading-tight text-race-muted">
          {t("countOwn", { count: ownClicks })}
          {pending > 0 ? ` · ${t("countPending", { count: pending })}` : ""}
          {rejected > 0 ? ` · ${t("countRejected", { count: rejected })}` : ""}
        </p>
      </div>
      <div
        data-testid="finish-summary-clock"
        className={`flex flex-col border border-race-line/50 bg-race-surface ${
          desktop ? "gap-1 rounded-md px-3 py-2" : "rounded-md px-2 py-1.5"
        }`}
      >
        <dt className="sr-only">{t("online")}</dt>
        <dd
          data-testid="finish-clock"
          className={`min-w-[8.5ch] whitespace-nowrap font-display font-bold leading-none tabular-nums text-foreground dark:text-white ${
            desktop ? "text-3xl" : "text-2xl"
          }`}
        >
          <time suppressHydrationWarning>{clock}</time>
        </dd>
        <div className="mt-auto">{status}</div>
      </div>
    </dl>
  );
}

/**
 * Společná fronta Stopek: kliky všech stanic (globální pořadí podle času), u každého
 * napárované číslo, jméno závodníka a čistý čas; smazat jde jen vlastní.
 */
function WatchQueueList({
  rows,
  loaded,
  desktop,
  confirmDelete,
  onDelete,
}: {
  rows: readonly WatchQueueRow[];
  loaded: boolean;
  desktop: boolean;
  confirmDelete: string | null;
  onDelete: (recordId: string) => void;
}) {
  const t = useTranslations("Finish");
  const shown = [...rows].reverse().slice(0, desktop ? 200 : RECENT);
  return (
    <section
      aria-label={t("watchQueueTitle")}
      data-testid="watch-queue"
      className={desktop ? "flex min-h-0 min-w-0 flex-1 flex-col" : undefined}
    >
      <h2 className={`mb-2 font-display font-semibold ${desktop ? "text-xl" : "text-lg"}`}>
        {t("watchQueueTitle")}
      </h2>
      {!loaded && rows.length === 0 ? (
        <p className="text-sm text-race-muted">{t("pairingLoading")}</p>
      ) : null}
      <ol
        className={
          desktop
            ? "flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1"
            : "flex flex-col gap-1"
        }
      >
        {shown.map((row) => (
          <li
            key={row.recordId ?? `${row.position}-${row.at}`}
            data-testid="watch-queue-row"
            className={`grid items-center gap-2 border px-3 ${
              desktop
                ? "grid-cols-[3.5rem_8.5rem_minmax(0,1fr)_auto] py-2 text-base"
                : "grid-cols-[2.5rem_minmax(0,1fr)_auto] py-1.5 text-sm"
            } ${row.own ? "border-race-line/60 bg-race-surface" : "border-race-line/40 bg-race-surface/60"}`}
          >
            <span className="tabular-nums text-race-muted">{row.position}.</span>
            <span className="flex flex-col">
              <span className="tabular-nums">{clockTenths(row.at)}</span>
              <span className="text-[11px] text-race-muted">
                {row.own
                  ? t("stationThis")
                  : [row.station ? t("stationCode", { code: row.station }) : null, row.operator]
                      .filter(Boolean)
                      .join(" · ") || t("stationOther")}
                {row.pending ? ` · ${t("state.pending")}` : ""}
              </span>
            </span>
            <span
              className={`min-w-0 ${desktop ? "flex items-baseline gap-3" : "col-span-1 flex flex-col"}`}
            >
              <strong
                className={`font-display tabular-nums ${desktop ? "w-14 shrink-0 text-2xl" : "text-lg"} ${
                  row.bib === null ? "text-race-muted" : "text-foreground dark:text-white"
                }`}
                data-testid="watch-queue-bib"
              >
                {row.bib ?? "–"}
              </strong>
              {row.bib !== null ? (
                <span className="min-w-0 truncate">
                  <span data-testid="watch-queue-name">{row.runnerName ?? ""}</span>
                  {row.time !== null ? (
                    <span
                      data-testid="watch-queue-time"
                      className="ml-2 font-semibold tabular-nums text-foreground dark:text-white"
                    >
                      {formatRaceTime(row.time)}
                    </span>
                  ) : null}
                </span>
              ) : null}
            </span>
            <span className="flex items-center justify-end gap-2">
              {row.maybeDouble ? (
                <span className="rounded-full border border-amber-500/70 px-2 py-0.5 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
                  {t("maybeDouble")}
                </span>
              ) : null}
              {row.own && row.recordId ? (
                <button
                  type="button"
                  onClick={() => onDelete(row.recordId!)}
                  className="h-9 rounded-md border border-red-500/60 px-2 text-xs font-semibold text-red-600 dark:text-red-400"
                >
                  {confirmDelete === row.recordId ? t("deleteConfirm") : t("delete")}
                </button>
              ) : null}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
