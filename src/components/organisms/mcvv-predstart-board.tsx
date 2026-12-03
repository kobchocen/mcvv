"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo } from "react";

import { RACE_WORDMARK_BOTTOM, RACE_WORDMARK_TOP } from "@/components/atoms/race-brand";
import { useLiveSnapshot } from "@/hooks/use-live-snapshot";
import { Link } from "@/i18n/routing";
import {
  predstartQueues,
  PREDSTART_QUEUE_SIZE,
  tileCountdownMs,
  type PredstartSnapshot,
} from "@/lib/live/predstart-core";
import {
  formatPredstartClock,
  isPredstartClockCountdown,
  predstartGlyphs,
} from "@/lib/live/predstart-clock";
import { formatStartCountdown, isLongCountdown } from "@/lib/live/start-countdown";

import s from "./mcvv-predstart-board.module.css";

type Props = Readonly<{
  initial: PredstartSnapshot;
  initialEtag: string;
  serverNowMs: number;
  locale: string;
}>;

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/** Čas Europe/Prague vždy jako `HH:MM:SS` (pevná šířka, viz predstart-clock). */
function hms(ms: number): string {
  return formatPredstartClock(ms);
}

/** Oswald nemá tnum – každá cifra/dvojtečka v pevném boxu, ať hodiny neposkakují. */
function StableGlyphs({ text }: { text: string }) {
  return (
    <span className={s.glyphs} aria-label={text}>
      {predstartGlyphs(text).map((ch, i) => (
        <span key={i} className={s.glyph} data-ch={ch} aria-hidden="true">
          {ch}
        </span>
      ))}
    </span>
  );
}

/** Displej nesmí zhasnout (Screen Wake Lock), po návratu na záložku znovu. */
function useWakeLock() {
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
}

/**
 * Předstart (#376) – tablet 10" na šířku (funguje i na výšku): nahoře obří hodiny
 * Europe/Prague srovnané se serverem, dole dvě fronty koridorů po 4 dlaždicích
 * (číslo, jméno, plánovaný start, odpočet). Jen displej; data po 5 s s ETagem, bez spojení
 * zůstanou poslední data a hodiny běží dál z poslední synchronizace.
 */
export function McvvPredstartBoard({ initial, initialEtag, serverNowMs, locale }: Props) {
  const t = useTranslations("Predstart");
  const { snapshot, nowMs, updatedMs, stale } = useLiveSnapshot<PredstartSnapshot>(
    "/api/live/predstart",
    initial,
    initialEtag,
    serverNowMs,
  );
  useWakeLock();
  const queues = useMemo(() => predstartQueues(snapshot, nowMs), [snapshot, nowMs]);
  const countdown = (remaining: number, plannedMs: number) =>
    formatStartCountdown(remaining, plannedMs, locale, {
      hours: (hours, minutes) => t("cdHours", { hours, minutes }),
      hoursAgo: (hours, minutes) => t("cdHoursAgo", { hours, minutes }),
      hoursShort: (hours) => t("cdHoursShort", { hours }),
      hoursShortAgo: (hours) => t("cdHoursShortAgo", { hours }),
    });

  return (
    <div className={s.root} data-testid="predstart">
      <header className={s.hdr}>
        <Link href="/admin/obrazovky" className={s.brand} title={t("adminHome")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/logo/mcvv-logo-hlavicka-tmava.svg"
            alt=""
            width={108}
            height={52}
            className={s.mark}
            aria-hidden="true"
          />
          <span className={s.bt}>
            {RACE_WORDMARK_TOP}
            <span>{RACE_WORDMARK_BOTTOM}</span>
          </span>
        </Link>
        <div
          className={cx(s.title, snapshot.test && s.testTitle)}
          data-preview={snapshot.test || undefined}
        >
          {t("title")}
          {snapshot.test ? <small>{t("testYear", { year: snapshot.year })}</small> : null}
        </div>
        <div className={s.spacer} />
        <div
          className={cx(s.conn, stale && s.connOff)}
          aria-live="polite"
          data-testid="predstart-conn"
          data-stale={stale ? "1" : "0"}
        >
          <span className={s.dot} />
          {stale ? t("stale", { time: hms(updatedMs) }) : t("online")}
        </div>
      </header>
      <div className={s.clock} data-testid="predstart-clock" suppressHydrationWarning>
        <StableGlyphs text={hms(nowMs)} />
      </div>
      <main className={s.cols}>
        {queues.map((q) => (
          <section
            key={q.corridor}
            className={s.col}
            data-testid={`predstart-corridor-${q.corridor}`}
          >
            <div className={s.colHead}>
              <b>{t(q.corridor === 1 ? "corridor1" : "corridor2")}</b>
              <span>
                {q.range.last === null
                  ? t("rangeFrom", { first: q.range.first })
                  : t("range", { first: q.range.first, last: q.range.last })}
              </span>
              <span className={s.toStart}>
                {t("toStart")} <b className={s.num}>{q.toStart}</b>
              </span>
            </div>
            <div className={s.tiles}>
              {q.queue.map((row) => {
                const remaining = tileCountdownMs(row.plannedMs, nowMs);
                const cdText = row.zone === "red" ? "0:00" : countdown(remaining, row.plannedMs);
                return (
                  <div
                    key={row.bib}
                    className={cx(
                      s.tile,
                      row.zone === "now" && s.zNow,
                      row.zone === "next" && s.zNext,
                      row.zone === "red" && s.zRed,
                    )}
                    data-testid={`predstart-tile-${row.bib}`}
                    data-zone={row.zone}
                  >
                    <span className={cx(s.bib, s.num)}>{row.bib}</span>
                    <span className={s.mid}>
                      <span className={s.name}>{row.name}</span>
                      <span className={cx(s.planned, s.num)}>
                        {t("planned", { time: hms(row.plannedMs) })}
                      </span>
                    </span>
                    <span
                      className={cx(s.cd, isLongCountdown(remaining) && s.cdLong)}
                      suppressHydrationWarning
                    >
                      {isPredstartClockCountdown(cdText) ? <StableGlyphs text={cdText} /> : cdText}
                    </span>
                  </div>
                );
              })}
              {Array.from(
                { length: Math.max(0, PREDSTART_QUEUE_SIZE - q.queue.length) },
                (_, i) => (
                  <div key={`empty-${i}`} className={s.empty}>
                    {q.queue.length === 0 && i === 0 ? t("queueEmpty") : ""}
                  </div>
                ),
              )}
            </div>
          </section>
        ))}
      </main>
    </div>
  );
}
