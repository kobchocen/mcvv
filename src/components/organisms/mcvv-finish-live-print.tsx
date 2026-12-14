"use client";

import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { THERMAL_WIDTHS, type ThermalWidthMm } from "@/lib/print/escpos-core";
import {
  LIVE_PRINT_BAUD_RATES,
  livePrintBaseline,
  livePrintBibsPending,
  livePrintHeaderLines,
  livePrintPending,
  livePrintStorageKey,
  parseLivePrintSettings,
  type LivePrintBaud,
  type LivePrintBibRow,
  type LivePrintKind,
  type LivePrintRecord,
  type LivePrintSettings,
  type LivePrintTransport,
} from "@/lib/print/live-print-core";
import {
  LivePrintError,
  LivePrintRunner,
  type LivePrintStatus,
} from "@/lib/print/live-print-runner";
import {
  connectLivePrinter,
  forgetSerialPort,
  readSavedSerialInfo,
  requestSerialPort,
  serialPortLabel,
} from "@/lib/print/live-printer";
import { FINISH_KEEP_FOCUS_ATTR, formatFinishClock } from "@/lib/live/finish-layout";
import { isShadowYear } from "@/lib/testmode/config-core";

type Props = Readonly<{
  kind: LivePrintKind;
  year: number;
  userId: number;
  userName: string;
  stationLabel: string;
  /** Zápisy této stanice z fronty zařízení (tiskne se lokálně, nezávisle na síti). */
  records: readonly LivePrintRecord[];
  /**
   * Fronta Čísel z obrazovky (pořadí a čas ze stopek, jméno, výsledný čas) – podle ní se tiskne
   * stanice Čísla. U Stopek se nepoužívá.
   */
  bibRows?: readonly LivePrintBibRow[];
  desktop: boolean;
}>;

const NO_BIB_ROWS: readonly LivePrintBibRow[] = [];
const OFF: LivePrintStatus = { state: "off", error: null, queued: 0, label: null };
const TRANSPORTS: LivePrintTransport[] = ["serial", "bluetooth", "usb"];

function readPrinted(key: string): Set<string> {
  try {
    const value = JSON.parse(window.localStorage.getItem(key) ?? "[]") as unknown;
    return new Set(Array.isArray(value) ? value.map(String) : []);
  } catch {
    return new Set();
  }
}

/**
 * Průběžný tisk (Pavel 29. 11.): po zapnutí se každý nový zápis stanice hned vytiskne
 * jedním řádkem. Spojení zůstává otevřené, tisk běží asynchronně ve frontě a po
 * výpadku tiskárny se chybějící řádky dotisknou. Volba tiskárny a přepínač v localStorage.
 *
 * Výběr COM portu: `requestPort()` musí být první `await` v click handleru, jinak Chrome
 * ztratí user gesture a dialog s porty neukáže (Pavel 29. 11. po resetu oprávnění).
 */
export function McvvFinishLivePrint({
  kind,
  year,
  userId,
  userName,
  stationLabel,
  records,
  bibRows = NO_BIB_ROWS,
  desktop,
}: Props) {
  const t = useTranslations("Finish");
  const settingsKey = livePrintStorageKey("settings", year, userId, kind);
  const printedKey = livePrintStorageKey("printed", year, userId, kind);
  const [settings, setSettings] = useState<LivePrintSettings | null>(null);
  const [status, setStatus] = useState<LivePrintStatus>(OFF);
  const [open, setOpen] = useState(false);
  const [portLabel, setPortLabel] = useState<string | null>(null);
  const [hasPort, setHasPort] = useState(false);
  const settingsRef = useRef<LivePrintSettings | null>(null);
  const printedRef = useRef<Set<string>>(new Set());
  const runnerRef = useRef<LivePrintRunner | null>(null);
  const sessionRef = useRef<string>("");
  const recordsRef = useRef(records);
  const bibRowsRef = useRef(bibRows);
  const headerRef = useRef({ stationLabel, userName, year });
  const chosenPortRef = useRef<SerialPort | null>(null);

  useEffect(() => {
    recordsRef.current = records;
    bibRowsRef.current = bibRows;
    headerRef.current = { stationLabel, userName, year };
  });

  const rememberPort = (port: SerialPort | null) => {
    chosenPortRef.current = port;
    if (!port) {
      setPortLabel(null);
      setHasPort(false);
      return;
    }
    setPortLabel(serialPortLabel(port.getInfo()));
    setHasPort(true);
  };

  const jobsNow = () => {
    const current = settingsRef.current;
    if (!current?.enabled) return [];
    const hdr = `hdr:${sessionRef.current}`;
    const head = headerRef.current;
    const header = printedRef.current.has(hdr)
      ? []
      : [
          {
            key: hdr,
            lines: livePrintHeaderLines(
              {
                station: head.stationLabel,
                operator: head.userName,
                year: head.year,
                test: isShadowYear(head.year),
                startedAt: new Date().toLocaleString("cs-CZ", { timeZone: "Europe/Prague" }),
              },
              current.width,
            ),
          },
        ];
    const clock = (ms: number) => formatFinishClock(ms, true);
    return [
      ...header,
      ...(kind === "bibs"
        ? livePrintBibsPending(
            recordsRef.current,
            bibRowsRef.current,
            printedRef.current,
            clock,
            current.width,
            Date.now(),
          )
        : livePrintPending(recordsRef.current, printedRef.current, clock, current.width)),
    ];
  };

  // načtení nastavení, vytvoření fronty; zapnutý tisk se po reloadu připojí bez dialogu
  useEffect(() => {
    sessionRef.current = `${Date.now().toString(36)}`;
    const hasSerial = "serial" in navigator;
    const loaded = parseLivePrintSettings(window.localStorage.getItem(settingsKey), hasSerial);
    settingsRef.current = loaded;
    printedRef.current = readPrinted(printedKey);
    const saved = readSavedSerialInfo(localStorage);
    const runner = new LivePrintRunner({
      connect: (prompt) => {
        const current = settingsRef.current ?? loaded;
        return connectLivePrinter(
          navigator,
          current.transport,
          current.baud,
          prompt,
          localStorage,
          chosenPortRef.current,
        );
      },
      markPrinted: (key) => {
        printedRef.current.add(key);
        try {
          window.localStorage.setItem(printedKey, JSON.stringify([...printedRef.current]));
        } catch {
          /* plné úložiště – v této relaci se stejně netiskne znovu */
        }
      },
      onStatus: setStatus,
    });
    runnerRef.current = runner;
    void Promise.resolve().then(() => {
      setSettings(loaded);
      if (saved) {
        setPortLabel(serialPortLabel(saved));
        setHasPort(true);
      }
      if (loaded.enabled) {
        runner.setJobs(jobsNow());
        void runner.start(false);
      }
    });
    return () => {
      runnerRef.current = null;
      void runner.stop();
    };
  }, [settingsKey, printedKey]);

  // Čísla: otisk fronty (pořadí, čas, číslo, jméno, výsledek) – změna řádku znovu spustí tisk
  const bibSignature = bibRows
    .map(
      (row) =>
        `${row.recordId}|${row.position}|${row.punchedAt}|${row.bib}|${row.name}|${row.time}|${row.confirmed}`,
    )
    .join(";");

  // nový zápis / smazání / změna fronty → hned do fronty tisku
  useEffect(() => {
    if (!settingsRef.current?.enabled) return;
    runnerRef.current?.setJobs(jobsNow());
  }, [records, settings, bibSignature]);

  // Čísla: nepotvrzené číslo se po výpadku sítě vytiskne po lhůtě, i když se fronta nemění
  useEffect(() => {
    if (kind !== "bibs") return;
    const timer = window.setInterval(() => {
      if (settingsRef.current?.enabled) runnerRef.current?.setJobs(jobsNow());
    }, 5000);
    return () => window.clearInterval(timer);
    // jobsNow čte jen refy, takže stačí vázat časovač na druh stanice
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kind]);

  const save = (next: LivePrintSettings) => {
    settingsRef.current = next;
    setSettings(next);
    try {
      window.localStorage.setItem(settingsKey, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  };

  const startWithJobs = () => {
    const runner = runnerRef.current;
    if (!runner) return;
    if (settingsRef.current) save({ ...settingsRef.current, enabled: true });
    void runner.start(false);
    runner.setJobs(jobsNow());
  };

  /**
   * Serial: první await MUSÍ být requestPort() (user gesture). Až potom stop/open.
   * BT/USB nechávají výběr zařízení na connect(true), proto ho spouštějí bez předchozího await.
   */
  const pickAndConnect = async () => {
    const current = settingsRef.current;
    const runner = runnerRef.current;
    if (!current || !runner) return;
    if (current.transport === "serial") {
      let port: SerialPort;
      try {
        port = await requestSerialPort(navigator);
      } catch (cause) {
        const code = cause instanceof LivePrintError ? cause.code : "serial-open";
        setOpen(true);
        if (settingsRef.current) save({ ...settingsRef.current, enabled: true });
        runner.reportError(code);
        return;
      }
      rememberPort(port);
      await runner.stop();
      startWithJobs();
      return;
    }
    // requestDevice / requestDevice musí začít v tomto ticku, bez předchozího await
    if (settingsRef.current) save({ ...settingsRef.current, enabled: true });
    void runner.start(true);
    runner.setJobs(jobsNow());
  };

  const enable = () => {
    if (!settings) return;
    // historie se netiskne, jen nové zápisy
    for (const key of livePrintBaseline(recordsRef.current)) printedRef.current.add(key);
    sessionRef.current = `${Date.now().toString(36)}`;
    if (settings.transport === "serial" && !chosenPortRef.current) {
      void pickAndConnect();
      return;
    }
    save({ ...settings, enabled: true });
    const runner = runnerRef.current;
    if (!runner) return;
    void runner.start(Boolean(settings.transport !== "serial" && !chosenPortRef.current));
    runner.setJobs(jobsNow());
  };

  const disable = () => {
    if (!settings) return;
    save({ ...settings, enabled: false });
    void runnerRef.current?.stop();
  };

  const forgetPort = async () => {
    const runner = runnerRef.current;
    if (runner) await runner.stop();
    if (settingsRef.current) save({ ...settingsRef.current, enabled: false });
    const port = chosenPortRef.current;
    if (port) await forgetSerialPort(port, localStorage);
    rememberPort(null);
  };

  const change = (patch: Partial<LivePrintSettings>) => {
    if (!settings) return;
    const next = { ...settings, ...patch };
    save(next);
    if (!next.enabled) return;
    if (patch.transport) {
      void pickAndConnect();
      return;
    }
    const runner = runnerRef.current;
    if (!runner) return;
    void runner.stop().then(() => startWithJobs());
  };

  if (!settings) return null;
  const on = settings.enabled;
  const failing = on && status.state === "error";
  const badge = !on
    ? t("livePrintOff")
    : status.state === "ready" || status.state === "printing"
      ? t("livePrintReady", { label: status.label ?? "" })
      : status.state === "connecting"
        ? t("livePrintConnecting")
        : t("livePrintFailing");
  const portText =
    hasPort && portLabel
      ? t("livePrintPortSelected", { label: portLabel })
      : hasPort
        ? t("livePrintPortUnknown")
        : t("livePrintNoPort");
  const serial = settings.transport === "serial";

  return (
    <section
      data-testid="finish-live-print"
      aria-label={t("livePrintTitle")}
      className={`flex flex-col gap-2 ${desktop ? "w-72 shrink-0 text-sm" : "text-xs"}`}
    >
      <div className="flex flex-wrap items-center gap-2 max-md:gap-1.5">
        <button
          type="button"
          role="switch"
          aria-checked={on}
          data-testid="finish-live-print-toggle"
          onClick={on ? disable : enable}
          className={`h-9 whitespace-nowrap rounded-md border px-3 font-semibold ${
            on
              ? "border-race-accent bg-race-accent-solid text-white"
              : "border-race-line/60 bg-race-surface text-foreground dark:text-white"
          }`}
        >
          {t("livePrintTitle")}: {on ? t("livePrintOnShort") : t("livePrintOffShort")}
        </button>
        <span
          data-testid="finish-live-print-status"
          className={`whitespace-nowrap rounded-full border px-2 py-0.5 font-semibold ${
            failing
              ? "border-red-500 text-red-600 dark:text-red-400"
              : on
                ? "border-race-accent/60 text-race-accent"
                : "border-race-line text-race-muted"
          }`}
        >
          {badge}
          {on && status.queued > 0 ? ` · ${t("livePrintQueued", { count: status.queued })}` : ""}
        </span>
        <button
          type="button"
          onClick={() => setOpen((value) => !value)}
          aria-expanded={open}
          className="h-9 whitespace-nowrap px-2 text-race-muted underline max-md:px-1"
        >
          {t("livePrintSettings")}
        </button>
      </div>
      {failing ? (
        <div
          role="alert"
          data-testid="finish-live-print-alert"
          className="flex flex-wrap items-center gap-3 rounded-md border-2 border-red-600 bg-red-600/10 px-3 py-2 font-semibold text-red-700 dark:text-red-300"
        >
          <span className="flex-1">
            {t("livePrintAlert")} {t(`livePrintError.${status.error ?? "write"}`)}{" "}
            {status.queued > 0 ? t("livePrintWillCatchUp", { count: status.queued }) : ""}
          </span>
          {serial ||
          status.error === "serial-open" ||
          status.error === "serial-blocked" ||
          status.error === "no-saved-device" ? (
            <button
              type="button"
              data-testid="finish-live-print-select-other"
              onClick={() => void pickAndConnect()}
              className="h-9 whitespace-nowrap rounded-md bg-red-600 px-3 text-white"
            >
              {t("livePrintSelectOtherPort")}
            </button>
          ) : (
            <button
              type="button"
              data-testid="finish-live-print-reconnect"
              onClick={() => void pickAndConnect()}
              className="h-9 whitespace-nowrap rounded-md bg-red-600 px-3 text-white"
            >
              {t("livePrintReconnect")}
            </button>
          )}
        </div>
      ) : null}
      {open ? (
        <div
          {...{ [FINISH_KEEP_FOCUS_ATTR]: "" }}
          className="grid gap-2 rounded-md border border-race-line/60 bg-race-surface p-3"
        >
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex items-center gap-2">
              {t("livePrintTransport")}
              <select
                value={settings.transport}
                onChange={(event) =>
                  change({ transport: event.target.value as LivePrintTransport })
                }
                className="h-9 rounded-md border border-race-line/60 bg-race-deep px-2"
              >
                {TRANSPORTS.map((item) => (
                  <option key={item} value={item}>
                    {t(`livePrintTransports.${item}`)}
                  </option>
                ))}
              </select>
            </label>
            {serial ? (
              <label className="flex items-center gap-2">
                {t("livePrintBaud")}
                <select
                  value={settings.baud}
                  onChange={(event) =>
                    change({ baud: Number(event.target.value) as LivePrintBaud })
                  }
                  className="h-9 rounded-md border border-race-line/60 bg-race-deep px-2"
                >
                  {LIVE_PRINT_BAUD_RATES.map((rate) => (
                    <option key={rate} value={rate}>
                      {rate}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            <label className="flex items-center gap-2">
              {t("livePrintWidth")}
              <select
                value={settings.width}
                onChange={(event) =>
                  change({ width: Number(event.target.value) as ThermalWidthMm })
                }
                className="h-9 rounded-md border border-race-line/60 bg-race-deep px-2"
              >
                {THERMAL_WIDTHS.map((width) => (
                  <option key={width} value={width}>
                    {width} mm
                  </option>
                ))}
              </select>
            </label>
          </div>
          {serial ? (
            <p
              data-testid="finish-live-print-port"
              className="font-semibold text-foreground dark:text-white"
            >
              {portText}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-2">
            {serial ? (
              <button
                type="button"
                data-testid="finish-live-print-select-port"
                onClick={() => void pickAndConnect()}
                className="h-9 whitespace-nowrap rounded-md border border-race-accent px-3 font-semibold text-race-accent"
              >
                {t("livePrintSelectPort")}
              </button>
            ) : null}
            <button
              type="button"
              data-testid="finish-live-print-connect"
              onClick={() => void pickAndConnect()}
              className="h-9 whitespace-nowrap rounded-md border border-race-accent px-3 font-semibold text-race-accent"
            >
              {t("livePrintConnect")}
            </button>
            {serial && hasPort ? (
              <button
                type="button"
                data-testid="finish-live-print-forget-port"
                onClick={() => void forgetPort()}
                className="h-9 whitespace-nowrap rounded-md border border-race-line/60 px-3 font-semibold text-race-muted"
              >
                {t("livePrintForgetPort")}
              </button>
            ) : null}
          </div>
          {serial ? (
            <details data-testid="finish-live-print-help">
              <summary className="cursor-pointer text-race-muted underline">
                {t("livePrintSerialHelpTitle")}
              </summary>
              <p className="mt-1 text-race-muted">{t("livePrintSerialHelp")}</p>
            </details>
          ) : null}
          <p className="text-race-muted">{t("livePrintHint")}</p>
        </div>
      ) : null}
    </section>
  );
}
