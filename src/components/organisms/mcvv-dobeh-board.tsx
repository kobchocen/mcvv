"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo } from "react";

import { RACE_WORDMARK_BOTTOM, RACE_WORDMARK_TOP } from "@/components/atoms/race-brand";
import { useLiveSnapshot } from "@/hooks/use-live-snapshot";
import { Link } from "@/i18n/routing";
import {
  DOBEH_ROWS,
  latestFinishes,
  pbMap,
  type DobehRow,
  type DobehWire,
} from "@/lib/live/dobeh-core";
import { decodeOnline } from "@/lib/live/online-results-core";
import { formatDayTime, formatMinutes } from "@/lib/live/speaker-core";

import s from "./mcvv-dobeh-board.module.css";

type Props = Readonly<{
  initial: DobehWire;
  initialEtag: string;
  serverNowMs: number;
}>;

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");

/** Rozdíl `0:23` (bez znaménka – směr říká štítek). */
const diff = (seconds: number) => formatMinutes(Math.abs(seconds));

/** Monitor nesmí zhasnout (Screen Wake Lock), po návratu na záložku znovu. */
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
 * Doběh (#377) – monitor 27" 16:9 na šířku za cílem: 12 stejně velkých řádků posledních
 * doběhlých (nejnovější nahoře) se jménem, klubem, cílovým časem, pořadím v kategorii,
 * absolutním pořadím mezi muži / ženami a srovnáním s osobním rekordem. Data po 5 s
 * s ETagem; bez spojení zůstanou poslední data s upozorněním.
 */
export function McvvDobehBoard({ initial, initialEtag, serverNowMs }: Props) {
  const t = useTranslations("Dobeh");
  const { snapshot, nowMs, updatedMs, stale } = useLiveSnapshot<DobehWire>(
    "/api/live/dobeh",
    initial,
    initialEtag,
    serverNowMs,
  );
  useWakeLock();
  const data = useMemo(() => decodeOnline(snapshot.o), [snapshot.o]);
  const pb = useMemo(() => pbMap(snapshot.pb), [snapshot.pb]);
  const now = Math.floor(nowMs / 1000);
  const rows = useMemo(() => latestFinishes(data, pb, now), [data, pb, now]);
  const liveWindow = data.window ?? "open";

  const pbCell = (row: DobehRow) => {
    switch (row.pb.kind) {
      case "pb":
        return (
          <span className={cx(s.pb, s.pbNew)}>
            <b>{t("pbNew")}</b>
            <span className={s.num}>−{diff(row.pb.gain)}</span>
          </span>
        );
      case "equal":
        return (
          <span className={cx(s.pb, s.pbNew)}>
            <b>{t("pbEqual")}</b>
          </span>
        );
      case "loss":
        return (
          <span className={cx(s.pb, s.pbLoss)}>
            <span className={s.num}>+{diff(row.pb.loss)}</span>
            <small className={s.num}>{t("pbLoss", { best: formatMinutes(row.pb.best) })}</small>
          </span>
        );
      default:
        return (
          <span className={cx(s.pb, s.pbFirst)}>
            <b>{row.pb.starts === 0 ? t("firstStart") : t("firstPb")}</b>
          </span>
        );
    }
  };

  return (
    <div className={s.root} data-testid="dobeh">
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
          <small>
            {snapshot.test
              ? t("testYear", { year: data.year })
              : t("subtitle", { count: DOBEH_ROWS })}
          </small>
        </div>
        <div className={s.legend}>
          <span>{t.rich("legendFinal", { ok: (c) => <b className={s.ok}>{c}</b> })}</span>
          <span>{t.rich("legendPb", { pb: (c) => <b className={s.lgPb}>{c}</b> })}</span>
          <span>{t("legendSex")}</span>
        </div>
        <div className={s.spacer} />
        <div
          className={cx(s.upd, stale && s.stale)}
          aria-live="polite"
          data-testid="dobeh-upd"
          data-stale={stale ? "1" : "0"}
        >
          <span className={s.dot} />
          {stale ? t("stale", { time: formatDayTime(Math.floor(updatedMs / 1000)) }) : t("online")}
        </div>
        <div className={cx(s.clock, s.num)} suppressHydrationWarning>
          {formatDayTime(now)}
        </div>
      </header>
      <div className={s.thead} aria-hidden="true">
        <span>{t("colRank")}</span>
        <span>{t("colName")}</span>
        <span className={s.r}>{t("colTime")}</span>
        <span>{t("colPb")}</span>
        <span className={s.r}>{t("colSex")}</span>
        <span className={s.r}>{t("colAt")}</span>
      </div>
      {liveWindow !== "open" ? (
        <div className={s.message} data-testid="dobeh-window" data-window={liveWindow}>
          <b>
            {liveWindow === "published"
              ? t("windowPublished")
              : liveWindow === "closed"
                ? t("windowClosed")
                : t("windowBefore")}
          </b>
        </div>
      ) : rows.length === 0 ? (
        <div className={s.message} data-testid="dobeh-empty">
          <b>{t("empty")}</b>
        </div>
      ) : (
        <main className={s.rows} data-testid="dobeh-rows">
          {rows.map((row) => (
            <div
              key={row.bib}
              className={cx(s.row, row.fresh && s.fresh, row.sex === "F" && s.f)}
              data-testid={`dobeh-row-${row.bib}`}
              data-fresh={row.fresh ? "1" : "0"}
            >
              <span className={s.rank}>
                <b className={s.num}>{row.rank}.</b>
                <span className={s.cat}>{row.catShort}</span>
                {row.final ? (
                  <span className={s.ok} title={t("finalTitle")}>
                    ✓
                  </span>
                ) : null}
              </span>
              <span className={s.who}>
                <span className={s.name}>
                  {row.name}
                  <span className={cx(s.bib, s.num)}>{row.bib}</span>
                </span>
                <span className={s.club}>
                  {row.club ?? ""}
                  <span className={s.of}>
                    {t("ofFinished", { count: row.catFinished, cat: row.catShort })}
                  </span>
                </span>
              </span>
              <span className={cx(s.time, s.num)}>{formatMinutes(row.fin)}</span>
              {pbCell(row)}
              <span className={cx(s.sexRank, s.num)}>
                {t(row.sex === "F" ? "sexRankF" : "sexRankM", { rank: row.sexRank })}
              </span>
              <span className={cx(s.at, s.num)}>{formatDayTime(row.at)}</span>
            </div>
          ))}
        </main>
      )}
    </div>
  );
}
