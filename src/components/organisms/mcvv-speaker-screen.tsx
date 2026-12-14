"use client";

import { useTranslations } from "next-intl";
import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";

import { RACE_WORDMARK_BOTTOM, RACE_WORDMARK_TOP } from "@/components/atoms/race-brand";

import {
  LeaderBanner,
  LeaderChip,
  leaderBoxClass,
  leaderStyles,
} from "@/components/molecules/leader-alert";
import { RecordBadge, RecordOverlay } from "@/components/molecules/record-alert";
import { useLeaderAlerts } from "@/hooks/use-leader-alerts";
import { useTeamLeaderAlerts } from "@/hooks/use-team-leader-alerts";
import { liveTeamCompetition } from "@/lib/teams/live";
import { useRecordAlerts } from "@/hooks/use-record-alerts";
import { useSpeakerSounds } from "@/hooks/use-speaker-sounds";
import { useTrDemo } from "@/hooks/use-tr-demo";
import { useLiveSnapshot } from "@/hooks/use-live-snapshot";
import { useResultboardInfo } from "@/hooks/use-resultboard-info";
import { Link } from "@/i18n/routing";
import { leaderPassages } from "@/lib/live/leader-core";
import type { ResultboardInfo } from "@/lib/live/resultboard";
import {
  buildSearchIndex,
  byCategory,
  categoryModalRows,
  categoryState,
  clubName,
  formatDayTime,
  formatMinutes,
  highlightRanges,
  lastPoint,
  nextPoint,
  pointsFor,
  rankAt,
  recentPassages,
  runnerStatus,
  searchRunners,
  type PointKey,
  type SpeakerInternalPoint,
  type SpeakerRunner,
  type SpeakerSnapshot,
} from "@/lib/live/speaker-core";
import type { SpeakerSoundFrame } from "@/lib/live/speaker-events";
import { simApiUrl, type SimClient } from "@/lib/sim/client-core";

import s from "./mcvv-speaker-screen.module.css";

type Props = Readonly<{
  initial: SpeakerSnapshot;
  initialEtag: string;
  /** Čas serveru při vykreslení – první render klienta je tak shodný se serverem. */
  serverNowMs: number;
  /** Nastavení upozornění „nový lídr“ (sdílené s resultboardem, obnovuje se po 30 s). */
  initialInfo: ResultboardInfo;
  initialInfoEtag: string;
  /**
   * Testovací režim (ověřeno na serveru přes getLiveRaceContext): data testu B+ z
   * `/api/live/speaker`; jediný znak testu je podbarvený nadpis, bez pruhu navíc.
   */
  preview?: boolean;
  /**
   * Zpětná simulace (ověřeno na serveru, jen admin): data z `/api/sim/*` s tokenem, virtuální
   * hodiny simulovaného dne; nadpis podbarvený jako u testu (pruh dodá `McvvSimFrame`).
   */
  sim?: SimClient;
}>;

const cx = (...names: (string | false | null | undefined)[]) => names.filter(Boolean).join(" ");
const u = (rem: number) => `calc(${rem} * var(--u))`;

/**
 * Celoobrazovková obrazovka pro speakera (#188): 13 kategorií (top 10 společného seznamu),
 * poslední průchody a vyhledání běžce. Data chodí jednou za 5 s (304, když se nic nezměnilo);
 * pořadí, ✓, běžící časy a virtuální pořadí se přepočítávají každou sekundu na klientu.
 */
export function McvvSpeakerScreen({
  initial,
  initialEtag,
  serverNowMs,
  initialInfo,
  initialInfoEtag,
  preview = false,
  sim,
}: Props) {
  const t = useTranslations("Speaker");
  const { snapshot, nowMs, updatedMs, stale } = useLiveSnapshot(
    sim ? simApiUrl("speaker", sim.token) : "/api/live/speaker",
    initial,
    initialEtag,
    serverNowMs,
    sim,
  );
  const testMode = preview || snapshot.test || sim !== undefined;
  const { config } = useResultboardInfo(initialInfo, initialInfoEtag);
  const leaderPoints = config.leader.points;
  const alerts = useLeaderAlerts({
    runners: snapshot.runners,
    updatedMs,
    nowMs,
    resetKey: `${snapshot.year}|${snapshot.test}|${leaderPoints.join()}`,
    points: leaderPoints,
    enabled: config.leader.speaker,
  });
  const records = useRecordAlerts({
    marks: snapshot.tr,
    updatedMs,
    resetKey: `${snapshot.year}|${snapshot.test}`,
    demo: useTrDemo(),
  });
  const [query, setQuery] = useState("");
  const [sel, setSel] = useState(0);
  const [cardBib, setCardBib] = useState<number | null>(null);
  const [legendOpen, setLegendOpen] = useState(false);
  const [catOpen, setCatOpen] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const cardRef = useRef<HTMLDivElement>(null);
  /** Scroll (kolečko, prst, posuvník) nesmí modal zavřít; resetuje se na pointerdown. */
  const skipCatClose = useRef(false);

  const now = Math.floor(nowMs / 1000);
  const grouped = useMemo(() => byCategory(snapshot.runners), [snapshot]);
  const catById = useMemo(
    () => new Map(snapshot.categories.map((c) => [c.id, c])),
    [snapshot.categories],
  );
  const teamSource = useMemo(
    () => ({
      runners: snapshot.runners.map((r) => ({ ...r, club: r.club ?? null })),
      clubs: snapshot.clubs ?? [],
      categories: snapshot.categories,
    }),
    [snapshot],
  );
  const teamCompetition = useMemo(() => liveTeamCompetition(teamSource), [teamSource]);
  const teamAlert = useTeamLeaderAlerts({
    source: teamSource,
    updatedMs,
    nowMs,
    resetKey: `${snapshot.year}|${snapshot.test}`,
    enabled: true,
  });
  const index = useMemo(() => buildSearchIndex(snapshot.runners), [snapshot.runners]);
  const results = useMemo(() => searchRunners(index, query), [index, query]);
  const card = cardBib === null ? null : (snapshot.runners.find((r) => r.bib === cardBib) ?? null);
  // aktivní body = veřejné mezičasy (nejvýš 3, #316) + cíl
  const points = pointsFor(snapshot.pts?.length);
  const splitPoints = points.filter((k) => k !== "fin");
  const pointLabel = (k: PointKey) =>
    k === "m1"
      ? t("pointM1")
      : k === "m2"
        ? t("pointM2")
        : k === "m3"
          ? t("pointM3")
          : t("pointFin");
  const colLabel = (k: PointKey) =>
    k === "m1" ? t("colM1") : k === "m2" ? t("colM2") : t("colM3");

  const openCard = (r: SpeakerRunner) => {
    setCardBib(r.bib);
    inputRef.current?.blur();
  };
  const closeCard = useCallback(() => {
    setCardBib(null);
    setQuery("");
    setSel(0);
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (cardBib !== null) cardRef.current?.focus();
  }, [cardBib]);

  // Enter/Esc na kartě → zpět do hledání; psaní kdekoli → do hledání
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && (legendOpen || catOpen !== null)) {
        e.preventDefault();
        e.stopPropagation();
        if (catOpen !== null) setCatOpen(null);
        else setLegendOpen(false);
        return;
      }
      if (cardBib !== null && (e.key === "Enter" || e.key === "Escape")) {
        e.preventDefault();
        e.stopPropagation();
        closeCard();
      } else if (
        cardBib === null &&
        document.activeElement !== inputRef.current &&
        e.key.length === 1 &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey
      ) {
        inputRef.current?.focus();
      }
    };
    document.addEventListener("keydown", onKey, true);
    return () => document.removeEventListener("keydown", onKey, true);
  }, [cardBib, catOpen, closeCard, legendOpen]);

  const timeCells = (r: SpeakerRunner, hit: boolean, keys: readonly PointKey[] = points) => {
    const cur = lastPoint(r);
    const next = nextPoint(r, points);
    return keys.map((k) => {
      const value = r[k];
      if (value != null) {
        return (
          <td
            key={k}
            className={cx(
              k === "fin" ? s.fin : s.t,
              k !== "fin" && k === cur && s.cur,
              hit && k === cur && s.hit,
              s.num,
            )}
          >
            {formatMinutes(value)}
          </td>
        );
      }
      if (k === next && now >= r.start) {
        return (
          <td key={k} className={cx(s.run, s.num)}>
            <span className={s.runv}>{formatMinutes(now - r.start)}</span>
          </td>
        );
      }
      return (
        <td key={k} className={cx(s.na, s.num)}>
          –
        </td>
      );
    });
  };

  const tags = {
    b: (chunks: ReactNode) => <b>{chunks}</b>,
    ok: (chunks: ReactNode) => <span className={s.okc}>{chunks}</span>,
  };

  const statusShort = (r: SpeakerRunner) => {
    const st = runnerStatus(r, grouped.get(r.cat) ?? [], now, points);
    if (st.kind === "before-start") return t("acBefore", { time: formatDayTime(st.start) });
    if (st.kind === "finished") return t("acFinished", { rank: st.rank });
    if (st.last) {
      return t("acOnCourseAt", { point: pointLabel(st.last.point), rank: st.last.rank });
    }
    return t("acOnCourse");
  };

  const renderName = (name: string) => {
    const marks = highlightRanges(name, query);
    const parts: ReactNode[] = [];
    let i = 0;
    while (i < name.length) {
      const on = marks[i];
      let j = i;
      while (j < name.length && marks[j] === on) j += 1;
      const text = name.slice(i, j);
      parts.push(on ? <mark key={i}>{text}</mark> : <Fragment key={i}>{text}</Fragment>);
      i = j;
    }
    return parts;
  };

  const renderCard = (r: SpeakerRunner) => {
    const catRunners = grouped.get(r.cat) ?? [];
    const cat = catById.get(r.cat);
    const state = categoryState(catRunners, now);
    const st = runnerStatus(r, catRunners, now, points);
    const sex = cat?.sex === "F" ? "F" : "M";
    let badge: ReactNode;
    let big: ReactNode;
    if (st.kind === "before-start") {
      badge = <span className={cx(s.cSt, s.stNs)}>{t("stBefore")}</span>;
      big = (
        <>
          <div className={s.lbl}>{t("cardStartLabel")}</div>
          <div className={cx(s.val, s.num)}>{formatDayTime(st.start)}</div>
          <div className={s.sub}>{t("cardStartIn", { in: formatMinutes(st.inS) })}</div>
        </>
      );
    } else if (st.kind === "finished") {
      badge = <span className={cx(s.cSt, s.stFin)}>{t("stFinished")}</span>;
      big = (
        <>
          <div className={s.lbl}>{t("cardFinLabel")}</div>
          <div className={cx(s.val, s.num)} data-testid="card-rank">
            {st.rank}.<small>{t("cardPlaceWord")}</small> {formatMinutes(st.time)}
          </div>
          <div className={s.sub}>{st.final ? t.rich("cardFinal", tags) : t("cardProvisional")}</div>
        </>
      );
    } else {
      badge = <span className={cx(s.cSt, s.stOn)}>{t("stOnCourse")}</span>;
      big = (
        <>
          <div className={s.lbl}>{t("cardRunLabel")}</div>
          <div className={cx(s.val, s.runc, s.num)}>▸ {formatMinutes(st.live)}</div>
          <div className={s.sub}>
            {st.last
              ? t.rich("cardLastSplit", {
                  ...tags,
                  point: pointLabel(st.last.point),
                  time: formatMinutes(st.last.time),
                  rank: st.last.rank,
                  next: pointLabel(st.next),
                })
              : t("cardNoSplit", { next: pointLabel(st.next) })}
          </div>
          <div className={s.virt} data-testid="card-virtual">
            {t.rich("cardVirtual", { ...tags, rank: st.virtualRank, sex })}
          </div>
        </>
      );
    }
    const next = nextPoint(r, points);
    const pts = points.map((k) => {
      const value = r[k];
      if (value != null) {
        return (
          <div key={k} className={s.cPt}>
            <span className={s.k}>{pointLabel(k)}</span>
            <span className={cx(s.v, s.num)}>{formatMinutes(value)}</span>
            <span className={s.r}>
              {k === "fin" && st.kind === "finished"
                ? t.rich("ptPlace", { ...tags, rank: st.rank, point: pointLabel(k) })
                : t.rich("ptPlace", {
                    ...tags,
                    rank: rankAt(catRunners, k, value),
                    point: pointLabel(k),
                  })}
            </span>
          </div>
        );
      }
      if (k === next && st.kind === "on-course") {
        return (
          <div key={k} className={s.cPt}>
            <span className={s.k}>{pointLabel(k)}</span>
            <span className={cx(s.v, s.num)}>
              <span className={s.runv}>{formatMinutes(st.live)}</span>
            </span>
            <span className={s.r}>
              {k === "fin"
                ? t.rich("ptVirtual", { ...tags, rank: st.virtualRank, sex })
                : t("ptWaiting")}
            </span>
          </div>
        );
      }
      return (
        <div key={k} className={cx(s.cPt, s.ptNone)}>
          <span className={s.k}>{pointLabel(k)}</span>
          <span className={s.v}>–</span>
          <span className={s.r} />
        </div>
      );
    });
    return (
      <div
        ref={cardRef}
        className={s.card}
        tabIndex={-1}
        role="dialog"
        aria-label={r.name}
        data-testid="speaker-card"
      >
        <div className={s.cTop}>
          <span className={cx(s.cBibb, s.num)}>{r.bib}</span>
          <span className={s.cName}>
            <RecordBadge kind={records.badges.get(r.bib)} />
            {r.name}
          </span>
          {badge}
        </div>
        <div className={s.cCat}>
          {t.rich("cardCat", {
            ...tags,
            cat: cat?.name ?? r.cat,
            fin: state.finished,
            on: state.onCourse,
          })}
        </div>
        <div className={s.cMain}>
          <div className={s.cBig}>{big}</div>
          <div className={s.cPts}>{pts}</div>
        </div>
        <div className={s.cFoot}>{t.rich("cardFoot", { k: (c) => <kbd>{c}</kbd> })}</div>
      </div>
    );
  };

  const passages = recentPassages(snapshot.runners, now);
  const stars = leaderPassages(passages, snapshot.runners);

  const soundFrame = useMemo((): SpeakerSoundFrame => {
    const leaders: string[] = [];
    for (const [cat, alert] of alerts) leaders.push(`${cat}:${alert.bib}`);
    const finals: string[] = [];
    for (const c of snapshot.categories) {
      const state = categoryState(grouped.get(c.id) ?? [], now);
      if (state.done) finals.push(`${c.id}:done`);
      for (const row of state.shown) {
        if (row.final && row.runner.bib) finals.push(`${c.id}:${row.runner.bib}`);
      }
    }
    return {
      leaders,
      courseRecords: snapshot.tr.map((m) => `${m.bib}:${m.rec}`),
      personalRecords: [],
      teamLeader: teamCompetition.official[0]?.clubId ?? null,
      finals,
    };
  }, [alerts, grouped, now, snapshot.categories, snapshot.tr, teamCompetition.official]);
  const { soundEnabled, setSoundEnabled } = useSpeakerSounds(soundFrame, nowMs);

  const openCat = catOpen ? snapshot.categories.find((c) => c.id === catOpen) : undefined;
  const internalPts: SpeakerInternalPoint[] = snapshot.ixPts ?? [];

  return (
    <div className={s.root} data-testid="speaker-screen">
      <header className={s.hdr}>
        <Link
          href="/admin/den-zavodu"
          className={s.brand}
          title={t("adminHome")}
          data-testid="speaker-logo"
        >
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/images/logo/mcvv-logo-hlavicka-tmava.svg"
            alt=""
            width={108}
            height={52}
            className={s.mark}
            aria-hidden="true"
          />
          <div className={s.bt}>
            {RACE_WORDMARK_TOP}
            <span>{RACE_WORDMARK_BOTTOM}</span>
          </div>
        </Link>
        <button
          type="button"
          className={cx(s.title, testMode && s.testTitle)}
          data-preview={testMode || undefined}
          data-testid="speaker-title"
          onClick={() => setLegendOpen(true)}
          aria-haspopup="dialog"
          aria-expanded={legendOpen}
        >
          {t("title")}
        </button>
        <div className={cx(s.teamSum, teamAlert && s.teamFlash)} data-testid="speaker-teams">
          <span>{t("teamClassified", { n: teamCompetition.official.length })}</span>
          {teamCompetition.official[0] ? (
            <span data-testid="speaker-team-lead">
              {t("teamLead", { name: teamCompetition.official[0].team })}
            </span>
          ) : (
            <span>{t("teamNone")}</span>
          )}
        </div>
        <div className={s.spacer} />
        <button
          type="button"
          className={cx(s.soundBtn, soundEnabled && s.soundOn)}
          data-testid="speaker-sound"
          aria-pressed={soundEnabled}
          title={soundEnabled ? t("soundDisable") : t("soundEnable")}
          onClick={() => setSoundEnabled(!soundEnabled)}
        >
          {soundEnabled ? (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M3 9v6h4l5 5V4L7 9H3zm13.5 3c0-1.77-1-3.29-2.5-4.03v8.05c1.5-.73 2.5-2.24 2.5-4.02zM14 3.23v2.06c2.89.86 5 3.54 5 6.71s-2.11 5.85-5 6.71v2.06c4.01-.91 7-4.49 7-8.77s-2.99-7.86-7-8.77z"
              />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path
                fill="currentColor"
                d="M16.5 12c0-1.77-1-3.29-2.5-4.03v2.21l2.45 2.45c.03-.2.05-.41.05-.63zm2.5 0c0 .94-.2 1.82-.54 2.64l1.51 1.51C20.63 14.91 21 13.5 21 12c0-4.28-2.99-7.86-7-8.77v2.06c2.89.86 5 3.54 5 6.71zM4.27 3 3 4.27 7.73 9H3v6h4l5 5v-6.73l4.25 4.25c-.67.52-1.42.93-2.25 1.18v2.06c1.38-.31 2.63-.95 3.69-1.81L19.73 21 21 19.73l-9-9L4.27 3zM12 4 9.91 6.09 12 8.18V4z"
              />
            </svg>
          )}
        </button>
        <div className={cx(s.upd, stale && s.stale)} aria-live="polite">
          <span className={s.dot} />
          {t.rich("updated", {
            b: (c) => <b className={s.num}>{c}</b>,
            time: formatDayTime(Math.floor(updatedMs / 1000)),
          })}
          <br />
          <span className={s.sub}>{stale ? t("stale") : t("live")}</span>
        </div>
        <div className={cx(s.clock, s.num)} suppressHydrationWarning>
          {formatDayTime(now)}
        </div>
      </header>
      <main className={s.grid}>
        {snapshot.categories.map((c) => {
          const state = categoryState(grouped.get(c.id) ?? [], now);
          const count =
            state.done && state.onCourse === 0
              ? t.rich("countDone", { ...tags, fin: state.finished })
              : t.rich("count", { ...tags, fin: state.finished, on: state.onCourse });
          const alert = alerts.get(c.id);
          return (
            <section
              key={c.id}
              className={cx(s.cat, s.catBtn, state.done && s.done, leaderBoxClass(alert, nowMs))}
              data-testid={`speaker-cat-${c.id}`}
              data-lead={alert ? alert.point : undefined}
              role="button"
              tabIndex={0}
              aria-haspopup="dialog"
              onClick={() => setCatOpen(c.id)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setCatOpen(c.id);
                }
              }}
            >
              <div className={cx(s.ch, c.sex === "F" && s.f, state.done && s.done)}>
                <h2>{c.name}</h2>
                <span className={s.cnt}>{count}</span>
                {alert ? (
                  <LeaderChip alert={alert} />
                ) : state.done ? (
                  <span className={s.kbadge}>{t("catFinal")}</span>
                ) : null}
              </div>
              {state.shown.length ? (
                <table>
                  <colgroup>
                    <col className={s.cRk} />
                    <col className={s.cBib} />
                    <col />
                    {splitPoints.map((k) => (
                      <col key={k} className={s.cT} />
                    ))}
                    <col className={s.cF} />
                  </colgroup>
                  <thead>
                    <tr>
                      <th>{t("colRank")}</th>
                      <th>{t("colBib")}</th>
                      <th className={s.nmh}>{t("colName")}</th>
                      {splitPoints.map((k) => (
                        <th key={k}>{colLabel(k)}</th>
                      ))}
                      <th>{t("colFin")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {state.shown.map((row) => (
                      <tr
                        key={row.runner.bib}
                        className={cx(
                          s.r,
                          row.recent && s.new,
                          row.final && s.final,
                          row.rank === null && s.on,
                          alert?.bib === row.runner.bib && leaderStyles.row,
                        )}
                      >
                        <td className={cx(s.rk, s.num)}>
                          {row.rank !== null ? (
                            <>
                              {row.final ? <span className={s.okc}>✓</span> : null}
                              {row.rank}.
                            </>
                          ) : null}
                        </td>
                        <td className={cx(s.bib, s.num)}>{row.runner.bib}</td>
                        <td className={s.nm} title={row.runner.name}>
                          <RecordBadge kind={records.badges.get(row.runner.bib)} />
                          {row.runner.name}
                        </td>
                        {timeCells(row.runner, row.recent)}
                      </tr>
                    ))}
                  </tbody>
                </table>
              ) : (
                <div className={s.empty}>{t("catEmpty")}</div>
              )}
              {alert ? <LeaderBanner alert={alert} /> : null}
            </section>
          );
        })}
        <section className={s.last}>
          <div className={s.ch}>
            <h2>{t("recentTitle")}</h2>
            <span className={s.cnt}>
              {t("recentNote")}
              {config.leader.speaker ? (
                <>
                  {" · "}
                  <b className={leaderStyles.star}>★</b> {t("recentLeader")}
                </>
              ) : null}
            </span>
          </div>
          <div className={s.recentBox} data-testid="speaker-recent">
            {passages.length ? (
              <table>
                <colgroup>
                  <col style={{ width: u(4.9) }} />
                  <col style={{ width: u(3) }} />
                  <col style={{ width: u(2.6) }} />
                  <col />
                  <col style={{ width: u(8.6) }} />
                  <col style={{ width: u(3.3) }} />
                  <col style={{ width: u(3.2) }} />
                </colgroup>
                <thead>
                  <tr>
                    <th className={s.l}>{t("colAt")}</th>
                    <th>{t("colPoint")}</th>
                    <th>{t("colBib")}</th>
                    <th className={s.nmh}>{t("colName")}</th>
                    <th className={s.l}>{t("colCat")}</th>
                    <th>{t("colTime")}</th>
                    <th>{t("colRank")}</th>
                  </tr>
                </thead>
                <tbody>
                  {passages.map((p) => (
                    <tr key={`${p.runner.bib}-${p.point}`} className={s.r}>
                      <td className={cx(s.lt, s.num)}>{formatDayTime(p.at)}</td>
                      <td>
                        <span className={cx(s.pt, p.point === "fin" && s.ptFin)}>
                          {pointLabel(p.point).toUpperCase()}
                        </span>
                      </td>
                      <td className={cx(s.bib, s.num)}>{p.runner.bib}</td>
                      <td className={s.nm}>
                        {config.leader.speaker && stars.has(`${p.runner.bib}|${p.point}`) ? (
                          <b className={leaderStyles.star} data-testid="speaker-recent-leader">
                            ★{" "}
                          </b>
                        ) : null}
                        {p.point === "fin" ? (
                          <RecordBadge kind={records.badges.get(p.runner.bib)} />
                        ) : null}
                        {p.runner.name}
                      </td>
                      <td className={s.lt}>{catById.get(p.runner.cat)?.name ?? p.runner.cat}</td>
                      <td className={cx(p.point === "fin" ? s.fin : cx(s.t, s.cur), s.num)}>
                        {formatMinutes(p.time)}
                      </td>
                      <td>
                        <span
                          className={
                            p.rank <= 3
                              ? cx(s.medal, p.rank === 1 ? s.m1c : p.rank === 2 ? s.m2c : s.m3c)
                              : s.mx
                          }
                        >
                          {p.rank}.
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : (
              <p className={s.recentEmpty}>{t("recentEmpty")}</p>
            )}
          </div>
          <div className={s.search}>
            {query.trim() && cardBib === null ? (
              <div className={s.ac} role="listbox" data-testid="speaker-ac">
                {results.length ? (
                  results.map((r, i) => (
                    <div
                      key={r.bib}
                      role="option"
                      aria-selected={i === sel}
                      className={cx(s.it, i === sel && s.sel)}
                      onMouseDown={(e) => {
                        e.preventDefault();
                        openCard(r);
                      }}
                    >
                      <span className={cx(s.b, s.num)}>{r.bib}</span>
                      <span className={s.n}>{renderName(r.name)}</span>
                      <span className={s.c}>{catById.get(r.cat)?.name ?? r.cat}</span>
                      <span className={s.s}>{statusShort(r)}</span>
                    </div>
                  ))
                ) : (
                  <div className={s.none}>{t("searchNone")}</div>
                )}
              </div>
            ) : null}
            <div className={s.sbox}>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                strokeWidth="2.4"
                strokeLinecap="round"
                aria-hidden
              >
                <circle cx="10.5" cy="10.5" r="6.5" />
                <path d="M20 20l-4.8-4.8" />
              </svg>
              <input
                ref={inputRef}
                className={s.q}
                value={query}
                // obrazovka speakera: hledání je hlavní ovládací prvek, fokus hned po načtení
                autoFocus
                autoComplete="off"
                spellCheck={false}
                aria-label={t("searchLabel")}
                placeholder={t("searchPlaceholder")}
                data-testid="speaker-search"
                onChange={(e) => {
                  setQuery(e.target.value);
                  setSel(0);
                }}
                onKeyDown={(e) => {
                  if (e.key === "ArrowDown") {
                    setSel((v) => Math.min(v + 1, Math.max(results.length - 1, 0)));
                    e.preventDefault();
                  } else if (e.key === "ArrowUp") {
                    setSel((v) => Math.max(v - 1, 0));
                    e.preventDefault();
                  } else if (e.key === "Enter") {
                    const r = results[sel];
                    if (r) openCard(r);
                    e.preventDefault();
                  } else if (e.key === "Escape") {
                    setQuery("");
                    setSel(0);
                  }
                }}
              />
              <span className={s.hint}>{t.rich("searchHint", { k: (c) => <kbd>{c}</kbd> })}</span>
            </div>
          </div>
          {card ? renderCard(card) : null}
        </section>
      </main>
      {legendOpen ? (
        <div
          className={s.modal}
          role="presentation"
          data-testid="speaker-legend-modal"
          onClick={() => setLegendOpen(false)}
        >
          <div
            className={s.modalBox}
            role="dialog"
            aria-labelledby="speaker-legend-title"
            onClick={(e) => e.stopPropagation()}
          >
            <div className={s.modalTop}>
              <h2 id="speaker-legend-title">{t("title")}</h2>
              <button type="button" className={s.modalClose} onClick={() => setLegendOpen(false)}>
                {t("closeModal")}
              </button>
            </div>
            <div className={s.legend}>
              <span>
                <i className={s.lgNew} />
                {t("legendNew")}
              </span>
              {config.leader.speaker ? (
                <span>
                  <i className={s.lgLead} />
                  <b className={leaderStyles.star}>★</b> {t("legendLeader")}
                </span>
              ) : null}
              {records.badges.size ? (
                <span>
                  <RecordBadge kind="tr" />
                  {t("legendRecord")}
                </span>
              ) : null}
              <span>{t.rich("legendRank", { b: (c) => <b className={s.lgB}>{c}</b> })}</span>
              <span>
                <b className={s.lgMuted}>{t("legendOnWord")}</b>
                {t("legendOn")}
              </span>
              <span>
                {t.rich("legendCatFinal", { badge: (c) => <span className={s.kbadge}>{c}</span> })}
              </span>
              <span>{t.rich("legendFinal", { ok: (c) => <b className={s.lgOk}>{c}</b> })}</span>
              <span>
                <span className={cx(s.runv, s.num)}>12:34</span>
                {t("legendRun")}
              </span>
            </div>
          </div>
        </div>
      ) : null}
      {openCat ? (
        <div
          className={cx(s.modal, s.catOverlay)}
          role="presentation"
          data-testid="speaker-cat-modal"
          onPointerDown={() => {
            skipCatClose.current = false;
          }}
          onScrollCapture={() => {
            skipCatClose.current = true;
          }}
          onClick={() => {
            if (skipCatClose.current) {
              skipCatClose.current = false;
              return;
            }
            setCatOpen(null);
          }}
        >
          <div
            className={cx(s.modalBox, s.catModal)}
            role="dialog"
            aria-labelledby="speaker-cat-title"
            aria-describedby="speaker-cat-close-hint"
          >
            <div className={s.modalTop}>
              <h2 id="speaker-cat-title">{openCat.name}</h2>
              <span id="speaker-cat-close-hint" className={s.modalHint}>
                {t("closeHint")}
              </span>
            </div>
            <div className={s.modalTable}>
              <table>
                <thead>
                  <tr>
                    <th>{t("colRank")}</th>
                    <th>{t("colBib")}</th>
                    <th className={s.nmh}>{t("colName")}</th>
                    <th className={s.clubh}>{t("colClub")}</th>
                    {splitPoints.map((k) => (
                      <th key={k}>{colLabel(k)}</th>
                    ))}
                    {internalPts.map((pt) => (
                      <th key={pt.c} title={pt.l}>
                        {pt.l}
                      </th>
                    ))}
                    <th>{t("colFin")}</th>
                  </tr>
                </thead>
                <tbody>
                  {categoryModalRows(grouped.get(openCat.id) ?? [], now).map((row) => {
                    const club = clubName(row.runner, snapshot.clubs);
                    return (
                      <tr
                        key={row.runner.bib}
                        className={cx(
                          s.r,
                          row.recent && s.new,
                          row.final && s.final,
                          row.rank === null && s.on,
                        )}
                      >
                        <td className={cx(s.rk, s.num)}>
                          {row.rank !== null ? (
                            <>
                              {row.final ? <span className={s.okc}>✓</span> : null}
                              {row.rank}.
                            </>
                          ) : null}
                        </td>
                        <td className={cx(s.bib, s.num)}>{row.runner.bib}</td>
                        <td className={s.nm} title={row.runner.name}>
                          <RecordBadge kind={records.badges.get(row.runner.bib)} />
                          {row.runner.name}
                        </td>
                        <td className={s.club} title={club ?? undefined}>
                          {club ?? ""}
                        </td>
                        {timeCells(row.runner, row.recent, splitPoints)}
                        {internalPts.map((pt) => {
                          const val = row.runner.ix?.find((item) => item.c === pt.c)?.t;
                          return (
                            <td key={pt.c} className={cx(val != null ? s.t : s.na, s.num)}>
                              {val != null ? formatMinutes(val) : "–"}
                            </td>
                          );
                        })}
                        {timeCells(row.runner, row.recent, ["fin"])}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : null}
      <RecordOverlay
        batch={records.batch}
        mode="speaker"
        runner={(bib) => snapshot.runners.find((r) => r.bib === bib)}
        catName={(id) => catById.get(id)?.name ?? id}
      />
    </div>
  );
}
