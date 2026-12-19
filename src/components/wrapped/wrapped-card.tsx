/* eslint-disable @next/next/no-img-element -- satori (next/og) vykresluje jen obyčejné <img> */
import type { CSSProperties, ReactNode } from "react";

import { wrappedTexts, type WrappedCardData, type WrappedVariant } from "@/lib/wrapped/core";

/**
 * Karta MCVV Wrapped 1080 × 1920 – věrný přepis návrhů A–D od MCVV media
 * (/workspace/socmed/wrapped-karty/src/gen.py) do JSX pro next/og (satori): jen flexbox a inline
 * styly. Pozadí, vrstevnice, profil trati a ozdoby jsou SVG (vykreslí je resvg), texty jsou JSX.
 */
export const WRAPPED_SIZE = { width: 1080, height: 1920 } as const;

export type WrappedAssets = {
  /** Vrstevnice (d atribut path, souřadnice 1080 × 1920). */
  contours: string;
  /** Profil trati: rozměry a body. */
  profile: { PW: number; PH: number; pts: [number, number][] };
  /** Šířky znaků Oswald Bold v em (pro přizpůsobení délky jména). */
  widths: Record<string, number>;
  /** Loga jako data URI: na tmavém, na světlém a forest. */
  logos: { dark: string; light: string; forest: string };
};

const C = {
  forest: "#07210e",
  accent: "#fb5d1e",
  fg: "#eef4ee",
  muted: "#aabeaa",
  dim: "#91a591",
  line: "#294b31",
  cream: "#f6f3ee",
  soft: "#b5cbb5",
};

const row: CSSProperties = { display: "flex", flexDirection: "row" };
const col: CSSProperties = { display: "flex", flexDirection: "column" };
const OSW = "Oswald";
const INTER = "Inter";
const LOGO_H = 96;
const LOGO_W = Math.round((LOGO_H * 214.07) / 102.52);

function ed(text: string, accentBold: boolean, color: string, accent = C.accent) {
  const parts = text.split(" · ");
  return (
    <div
      style={{
        ...row,
        fontFamily: OSW,
        fontWeight: 600,
        fontSize: 30,
        letterSpacing: 3,
        textTransform: "uppercase",
        color,
      }}
    >
      <span style={{ color: accentBold ? accent : color, fontWeight: accentBold ? 600 : 600 }}>
        {parts[0]}
      </span>
      <span style={{ whiteSpace: "pre" }}>{" · " + parts.slice(1).join(" · ")}</span>
    </div>
  );
}

/** Velikost písma jména: zmenšuje po 2 px, dokud se vejde do šířky (jako .fit v návrhu). */
export function fitFontSize(
  text: string,
  base: number,
  maxWidth: number,
  letterSpacing: number,
  widths: Record<string, number>,
): number {
  const upper = text.toLocaleUpperCase("cs");
  const em = [...upper].reduce((sum, ch) => sum + (widths[ch] ?? 0.55), 0);
  let size = base;
  while (size > 20 && em * size + upper.length * letterSpacing > maxWidth) size -= 2;
  return size;
}

function profilePath(a: WrappedAssets, w: number, h: number, padTop = 0, padBot = 0): string {
  const sx = w / a.profile.PW;
  const sy = (h - padTop - padBot) / a.profile.PH;
  return (
    "M" +
    a.profile.pts
      .map(([x, y]) => (x * sx).toFixed(1) + "," + (padTop + y * sy).toFixed(1))
      .join(" L")
  );
}

/** Celoplošné SVG pozadí (gradienty a ozdoby). */
function Bg({ children }: { children: ReactNode }) {
  return (
    <svg
      width={1080}
      height={1920}
      viewBox="0 0 1080 1920"
      style={{ position: "absolute", left: 0, top: 0 }}
    >
      {children}
    </svg>
  );
}

function Time({
  time,
  size,
  ls,
  ml,
  mt,
  color,
  accent,
  lh,
}: {
  time: string;
  size: number;
  ls: number;
  ml: number;
  mt: number;
  color: string;
  accent: string;
  lh: number;
}) {
  const [m, s] = time.split(":");
  return (
    <div
      style={{
        ...row,
        fontFamily: OSW,
        fontWeight: 700,
        fontSize: size,
        lineHeight: lh,
        letterSpacing: ls,
        marginLeft: ml,
        marginTop: mt,
        color,
      }}
    >
      <span>{m}</span>
      <span style={{ color: accent }}>:</span>
      <span>{s}</span>
    </div>
  );
}

function Pill({ text, bg, color }: { text: string; bg: string; color: string }) {
  return (
    <div
      style={{
        ...row,
        alignSelf: "flex-start",
        background: bg,
        color,
        fontFamily: OSW,
        fontWeight: 700,
        letterSpacing: 5,
        fontSize: 30,
        padding: "10px 28px 8px",
        borderRadius: 40,
        textTransform: "uppercase",
      }}
    >
      {text}
    </div>
  );
}

function NameBlock({
  name,
  size,
  color,
  ls,
  mt,
  a,
}: {
  name: string;
  size: number;
  color: string;
  ls: number;
  mt: number;
  a: WrappedAssets;
}) {
  const fs = fitFontSize(name, size, 936, ls, a.widths);
  return (
    <div
      style={{
        ...row,
        fontFamily: OSW,
        fontWeight: 700,
        textTransform: "uppercase",
        color,
        fontSize: fs,
        lineHeight: 1.04,
        letterSpacing: ls,
        marginTop: mt,
        whiteSpace: "nowrap",
      }}
    >
      {name}
    </div>
  );
}

function Safe({ children, height = 1520 }: { children: ReactNode; height?: number }) {
  return (
    <div
      style={{
        ...col,
        position: "absolute",
        left: 72,
        top: 200,
        width: 936,
        height,
        justifyContent: "space-between",
      }}
    >
      {children}
    </div>
  );
}

function Invite({ next, style }: { next: string; style: "A" | "D" }) {
  const outer: CSSProperties =
    style === "A"
      ? {
          borderRadius: 40,
          border: "3px solid " + C.accent,
          padding: "18px 20px 20px",
          background: "rgba(251,93,30,0.10)",
        }
      : { background: C.forest, borderRadius: 44, padding: "20px 20px 22px" };
  return (
    <div style={{ ...col, alignItems: "center", ...outer }}>
      <div
        style={{
          ...row,
          fontFamily: OSW,
          fontWeight: 700,
          fontSize: 52,
          color: "#fff",
          letterSpacing: 3,
          textTransform: "uppercase",
        }}
      >
        Vidíme se za rok
      </div>
      <div
        style={{
          ...row,
          fontFamily: OSW,
          fontWeight: 500,
          fontSize: style === "A" ? 29 : 30,
          color: style === "A" ? C.muted : C.soft,
          letterSpacing: 3,
          marginTop: 6,
        }}
      >
        <span style={{ color: C.accent, fontWeight: 600 }}>{next}</span>
        <span style={{ whiteSpace: "pre" }}>{" · mcvv.org"}</span>
      </div>
    </div>
  );
}

function Dot() {
  return <span style={{ color: C.accent }}>.</span>;
}

/* ============================== A – Spotify Wrapped Dark ============================== */
function CardA({ card, a }: { card: WrappedCardData; a: WrappedAssets }) {
  const t = wrappedTexts(card);
  const on = card.pbKind === "new" || card.pbKind === "first";
  const hills = profilePath(a, 936, 100);
  return (
    <div style={{ ...col, width: 1080, height: 1920, position: "relative", fontFamily: INTER }}>
      <Bg>
        <defs>
          <radialGradient id="bg" gradientUnits="userSpaceOnUse" cx="540" cy="768" r="980">
            <stop offset="0" stopColor="#15602f" />
            <stop offset="0.34" stopColor="#0d3f1d" />
            <stop offset="0.68" stopColor="#07210e" />
            <stop offset="1" stopColor="#031106" />
          </radialGradient>
        </defs>
        <rect width="1080" height="1920" fill="url(#bg)" />
        <g fill="none" stroke="rgba(255,255,255,0.07)" strokeWidth="3">
          <circle cx="540" cy="800" r="420" />
          <circle cx="540" cy="800" r="620" />
          <circle cx="540" cy="800" r="820" />
          <circle cx="540" cy="800" r="1020" />
        </g>
      </Bg>
      <Safe>
        <div style={{ ...row, justifyContent: "space-between", alignItems: "center" }}>
          <img src={a.logos.dark} width={LOGO_W} height={LOGO_H} alt="" />
          {ed(t.editionLine, true, C.fg)}
        </div>
        <div style={col}>
          <Pill text="MCVV WRAPPED" bg={C.accent} color={C.forest} />
          <NameBlock name={card.name} size={116} color="#fff" ls={-0.5} mt={22} a={a} />
          <div style={{ ...row, marginTop: 12 }}>
            <div
              style={{
                ...row,
                border: "3px solid rgba(238,244,238,0.5)",
                color: C.fg,
                fontFamily: OSW,
                fontWeight: 600,
                fontSize: 34,
                letterSpacing: 4,
                padding: "6px 24px 4px",
                borderRadius: 40,
                textTransform: "uppercase",
              }}
            >
              {card.categoryName}
            </div>
          </div>
        </div>
        <div style={col}>
          <div
            style={{
              ...row,
              fontFamily: OSW,
              fontWeight: 600,
              fontSize: 28,
              letterSpacing: 6,
              color: C.accent,
              textTransform: "uppercase",
            }}
          >
            Tvůj čas
          </div>
          <Time
            time={t.time}
            size={350}
            ls={-5}
            ml={-10}
            mt={6}
            color="#fff"
            accent={C.accent}
            lh={0.86}
          />
          <svg width={936} height={100} viewBox="-6 -6 948 112" style={{ marginTop: 6 }}>
            <defs>
              <filter id="glow" x="-10%" y="-60%" width="120%" height="220%">
                <feGaussianBlur stdDeviation="9" />
              </filter>
            </defs>
            <path
              d={hills}
              fill="none"
              stroke="rgba(251,93,30,0.7)"
              strokeWidth="14"
              strokeLinecap="round"
              strokeLinejoin="round"
              filter="url(#glow)"
            />
            <path
              d={hills}
              fill="none"
              stroke="#fb5d1e"
              strokeWidth="10"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
          </svg>
        </div>
        <div
          style={{
            ...row,
            justifyContent: "space-between",
            alignItems: "center",
            transform: "rotate(-1.6deg)",
            borderRadius: 40,
            ...(on
              ? { background: C.accent, color: C.forest, padding: "24px 40px 26px" }
              : {
                  border: "4px solid " + C.accent,
                  color: C.accent,
                  background: "rgba(7,33,14,0.55)",
                  padding: "20px 36px 22px",
                }),
          }}
        >
          <div style={{ ...col, flex: 1 }}>
            <div
              style={{
                ...row,
                fontFamily: OSW,
                fontWeight: 700,
                fontSize: card.pbKind === "first" ? 44 : 58,
                letterSpacing: card.pbKind === "first" ? 0.5 : 0,
                lineHeight: 1.02,
                textTransform: "uppercase",
              }}
            >
              {t.prHead}
            </div>
            <div style={{ ...row, fontWeight: 600, fontSize: 27, marginTop: 10, lineHeight: 1.25 }}>
              {t.prSub}
            </div>
          </div>
          <div
            style={{
              ...row,
              fontFamily: OSW,
              fontWeight: 700,
              fontSize: 118,
              lineHeight: 1,
              letterSpacing: -2,
            }}
          >
            {t.prBig}
          </div>
        </div>
        <div style={{ ...row, gap: 18 }}>
          {[
            { n: String(card.sexPlace), grow: 1, label: <div style={row}>{t.sexLabel}</div> },
            { n: String(card.categoryPlace), grow: 1, label: <div style={row}>v kategorii</div> },
            {
              n: String(card.starts),
              grow: 1.08,
              label: (
                <div style={col}>
                  <div style={row}>start na Verandě</div>
                  <div style={row}>
                    <span style={{ color: C.accent, fontWeight: 700 }}>{t.km + " km"}</span>
                    <span style={{ whiteSpace: "pre" }}>{" naběháno"}</span>
                  </div>
                </div>
              ),
            },
          ].map((s, i) => (
            <div
              key={i}
              style={{
                ...col,
                flexGrow: s.grow,
                flexBasis: 0,
                border: "2px solid rgba(238,244,238,0.18)",
                background: "rgba(255,255,255,0.06)",
                borderRadius: 32,
                padding: "18px 26px 20px",
              }}
            >
              <div
                style={{
                  ...row,
                  fontFamily: OSW,
                  fontWeight: 700,
                  fontSize: 100,
                  lineHeight: 1,
                  color: "#fff",
                }}
              >
                {s.n}
                <Dot />
              </div>
              <div
                style={{
                  ...row,
                  fontSize: 27,
                  fontWeight: 600,
                  color: C.muted,
                  marginTop: 4,
                  lineHeight: 1.2,
                }}
              >
                {s.label}
              </div>
            </div>
          ))}
        </div>
        <Invite next={t.next} style="A" />
      </Safe>
    </div>
  );
}

/* ============================== B – Strava / telemetrie ============================== */
function CardB({ card, a }: { card: WrappedCardData; a: WrappedAssets }) {
  const t = wrappedTexts(card);
  const hot = card.pbKind === "new" || card.pbKind === "first";
  const cw = 888;
  const chh = 168;
  const OFF = 34;
  const prof = profilePath(a, cw, chh, 14, 0);
  const sx = cw / a.profile.PW;
  const peaks: [number, number][] = [
    [110, 1],
    [293, 2],
    [620, 3],
    [880, 4],
  ];
  const peakY = (p: number) => {
    const nearest = a.profile.pts.reduce((best, q) =>
      Math.abs(q[0] - p) < Math.abs(best[0] - p) ? q : best,
    );
    return (nearest[1] * (chh - 14)) / a.profile.PH + 14;
  };
  const gridX = [1, 2, 3, 4].map((k) => (cw * k) / 4.3);
  const labelStyle: CSSProperties = {
    ...row,
    position: "absolute",
    fontFamily: OSW,
    fontWeight: 500,
    fontSize: 22,
    letterSpacing: 2,
    color: C.dim,
    top: chh + 34 - 22 + OFF,
    textTransform: "uppercase",
  };
  const cell = (k: string, v: string, s: ReactNode, hotCell = false) => (
    <div
      style={{
        ...col,
        flexGrow: 1,
        flexBasis: 0,
        border: "2px solid " + (hotCell ? C.accent : C.line),
        borderRadius: 28,
        background: hotCell ? "rgba(251,93,30,0.16)" : "rgba(10,41,19,0.78)",
        padding: "16px 28px 18px",
      }}
    >
      <div
        style={{
          ...row,
          fontFamily: OSW,
          fontWeight: 600,
          fontSize: 25,
          letterSpacing: 5,
          color: C.dim,
          textTransform: "uppercase",
        }}
      >
        {k}
      </div>
      <div
        style={{
          ...row,
          fontFamily: OSW,
          fontWeight: 700,
          fontSize: 96,
          lineHeight: 1.05,
          color: hotCell ? C.accent : C.fg,
          marginTop: 2,
          letterSpacing: -1,
        }}
      >
        {v}
      </div>
      <div
        style={{
          ...row,
          fontSize: 26,
          fontWeight: 600,
          color: C.muted,
          marginTop: 2,
          lineHeight: 1.3,
        }}
      >
        {s}
      </div>
    </div>
  );
  return (
    <div style={{ ...col, width: 1080, height: 1920, position: "relative", fontFamily: INTER }}>
      <Bg>
        <defs>
          <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#031106" />
            <stop offset="0.55" stopColor="#07210e" />
            <stop offset="1" stopColor="#052010" />
          </linearGradient>
        </defs>
        <rect width="1080" height="1920" fill="url(#bg)" />
        <path d={a.contours} fill="none" stroke="#2f6a40" strokeWidth="2" strokeLinejoin="round" />
      </Bg>
      <Safe>
        <div style={{ ...row, justifyContent: "space-between", alignItems: "center" }}>
          <img src={a.logos.dark} width={LOGO_W} height={LOGO_H} alt="" />
          {ed(t.editionLine, true, C.muted)}
        </div>
        <div style={col}>
          <div
            style={{
              ...row,
              alignItems: "center",
              gap: 16,
              fontFamily: OSW,
              fontWeight: 600,
              fontSize: 28,
              letterSpacing: 5,
              color: C.accent,
              textTransform: "uppercase",
            }}
          >
            <div
              style={{
                width: 16,
                height: 16,
                borderRadius: 8,
                background: C.accent,
                boxShadow: "0 0 0 7px rgba(251,93,30,0.25)",
              }}
            />
            <span>Závod dokončen</span>
            <span style={{ color: C.dim, whiteSpace: "pre" }}>{" · MCVV WRAPPED"}</span>
          </div>
          <NameBlock name={card.name} size={104} color={C.fg} ls={0} mt={14} a={a} />
          <div
            style={{
              ...row,
              marginTop: 10,
              fontFamily: OSW,
              fontWeight: 500,
              fontSize: 32,
              letterSpacing: 5,
              color: C.muted,
              textTransform: "uppercase",
            }}
          >
            <span style={{ color: C.accent, fontWeight: 600 }}>{card.categoryName}</span>
            <span style={{ whiteSpace: "pre" }}>{" · Choceň, lesní kros"}</span>
          </div>
        </div>
        <div
          style={{
            ...col,
            border: "2px solid " + C.line,
            borderRadius: 32,
            background: "rgba(3,17,6,0.72)",
            padding: "22px 24px 18px 24px",
          }}
        >
          <div
            style={{
              ...row,
              justifyContent: "space-between",
              fontFamily: OSW,
              fontWeight: 600,
              fontSize: 26,
              letterSpacing: 4,
              textTransform: "uppercase",
              color: C.muted,
              marginBottom: 12,
            }}
          >
            <span>Výškový profil</span>
            <span style={{ color: C.accent }}>4,3 km · +200 m</span>
          </div>
          <div style={{ ...row, position: "relative", width: cw, height: chh + 44 + OFF }}>
            <svg
              width={cw}
              height={chh + 44 + OFF}
              viewBox={"0 0 " + cw + " " + (chh + 44 + OFF)}
              style={{ position: "absolute", left: 0, top: 0 }}
            >
              <defs>
                <linearGradient id="g" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0" stopColor="#fb5d1e" stopOpacity="0.55" />
                  <stop offset="1" stopColor="#fb5d1e" stopOpacity="0" />
                </linearGradient>
              </defs>
              <g transform={"translate(0 " + OFF + ")"}>
                {gridX.map((x) => (
                  <line
                    key={x}
                    x1={x}
                    y1="0"
                    x2={x}
                    y2={chh}
                    stroke={C.line}
                    strokeWidth="2"
                    strokeDasharray="4 8"
                  />
                ))}
                <path d={prof + " L" + cw + "," + chh + " L0," + chh + " Z"} fill="url(#g)" />
                <path
                  d={prof}
                  fill="none"
                  stroke="#fb5d1e"
                  strokeWidth="7"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              </g>
              {peaks.map(([p]) => (
                <circle
                  key={p}
                  cx={p * sx}
                  cy={peakY(p) - 30 + OFF}
                  r="17"
                  fill="#07210e"
                  stroke="#fb5d1e"
                  strokeWidth="3"
                />
              ))}
            </svg>
            {peaks.map(([p, n]) => (
              <div
                key={n}
                style={{
                  ...row,
                  position: "absolute",
                  left: p * sx - 17,
                  top: peakY(p) - 30 - 17 + OFF,
                  width: 34,
                  height: 34,
                  alignItems: "center",
                  justifyContent: "center",
                  fontFamily: OSW,
                  fontWeight: 700,
                  fontSize: 21,
                  color: C.accent,
                }}
              >
                {n}
              </div>
            ))}
            <div style={{ ...labelStyle, left: 0 }}>START</div>
            {[1, 2, 3].map((k) => (
              <div
                key={k}
                style={{
                  ...labelStyle,
                  left: (cw * k) / 4.3 - 50,
                  width: 100,
                  justifyContent: "center",
                }}
              >
                {k + " KM"}
              </div>
            ))}
            <div style={{ ...labelStyle, right: 0 }}>CÍL · 4,3 KM</div>
          </div>
        </div>
        <div style={{ ...col, gap: 20 }}>
          <div style={{ ...row, gap: 20 }}>
            {cell("Čas", t.time, "oficiální čas v cíli")}
            {cell(t.prCell, t.prBig, t.prShortB, hot)}
          </div>
          <div style={{ ...row, gap: 20 }}>
            {cell(
              "Pořadí",
              card.sexPlace + ".",
              <div style={row}>
                <span>{t.sexLabel + " · "}</span>
                <span style={{ color: "#fff", fontWeight: 700 }}>
                  {card.categoryPlace + ". v kategorii"}
                </span>
              </div>,
            )}
            {cell("Účast", card.starts + ".", "start · " + t.km + " km na Verandě")}
          </div>
        </div>
        {card.veteran ? (
          <div
            style={{
              ...col,
              border: "2px solid " + C.accent,
              borderRadius: 32,
              background: "rgba(251,93,30,0.16)",
              padding: "18px 32px 20px",
            }}
          >
            <div
              style={{
                ...row,
                alignItems: "center",
                gap: 14,
                fontFamily: OSW,
                fontWeight: 700,
                fontSize: 42,
                letterSpacing: 2.5,
                color: C.accent,
                textTransform: "uppercase",
                lineHeight: 1,
              }}
            >
              <svg width="52" height="52" viewBox="0 0 64 64">
                <path
                  d="M32 4 L39.4 24.2 L60.8 25.2 L44.2 38.2 L49.6 59.2 L32 47.6 L14.4 59.2 L19.8 38.2 L3.2 25.2 L24.6 24.2 Z"
                  fill="#fb5d1e"
                />
              </svg>
              <span>Člen klubu veteránů</span>
            </div>
            <div
              style={{
                ...row,
                fontFamily: OSW,
                fontWeight: 500,
                fontSize: 32,
                letterSpacing: 1.5,
                color: C.fg,
                marginTop: 12,
              }}
            >
              {t.vetLine}
            </div>
          </div>
        ) : (
          <div
            style={{
              ...col,
              border: "2px solid " + C.line,
              borderRadius: 32,
              background: "rgba(3,17,6,0.72)",
              padding: "14px 32px 16px",
            }}
          >
            <div
              style={{
                ...row,
                fontFamily: OSW,
                fontWeight: 600,
                fontSize: 25,
                letterSpacing: 5,
                color: C.dim,
                textTransform: "uppercase",
              }}
            >
              Celkem na Verandě
            </div>
            <div style={{ ...row, gap: 48, alignItems: "baseline", marginTop: 2 }}>
              {[
                [t.km, "km"],
                [t.elevValue, "m"],
              ].map(([v, u]) => (
                <div
                  key={u}
                  style={{
                    ...row,
                    alignItems: "baseline",
                    fontFamily: OSW,
                    fontWeight: 700,
                    fontSize: 80,
                    lineHeight: 1,
                    color: C.fg,
                    letterSpacing: -1,
                  }}
                >
                  <span>{v}</span>
                  <span
                    style={{
                      fontSize: 40,
                      letterSpacing: 1,
                      color: C.accent,
                      marginLeft: 8,
                      fontWeight: 600,
                    }}
                  >
                    {u}
                  </span>
                </div>
              ))}
            </div>
            <div style={{ ...row, fontSize: 26, fontWeight: 600, color: C.muted, marginTop: 4 }}>
              {t.totSub}
            </div>
          </div>
        )}
        <div
          style={{
            ...col,
            borderLeft: "10px solid " + C.accent,
            background: "rgba(251,93,30,0.10)",
            borderRadius: "0 28px 28px 0",
            padding: "16px 32px 18px",
          }}
        >
          <div
            style={{
              ...row,
              fontFamily: OSW,
              fontWeight: 700,
              fontSize: 44,
              letterSpacing: 2,
              color: C.fg,
              textTransform: "uppercase",
            }}
          >
            Vidíme se za rok
          </div>
          <div
            style={{
              ...row,
              fontFamily: OSW,
              fontWeight: 500,
              fontSize: 29,
              letterSpacing: 3,
              color: C.muted,
              marginTop: 4,
            }}
          >
            <span style={{ color: C.accent, fontWeight: 600 }}>{t.next}</span>
            <span style={{ whiteSpace: "pre" }}>{" · mcvv.org"}</span>
          </div>
        </div>
      </Safe>
    </div>
  );
}

/* ============================== C – Editorial krémová ============================== */
function CardC({ card, a }: { card: WrappedCardData; a: WrappedAssets }) {
  const t = wrappedTexts(card);
  const on = card.pbKind === "new" || card.pbKind === "first";
  const hills = profilePath(a, 936, 90);
  const rows: [string, string, string, string][] = [
    [String(card.sexPlace), t.sexLabel, "trať 4,3 km · +200 m", "r1"],
    [String(card.categoryPlace), "v kategorii", card.categoryName, "r2"],
    [String(card.starts), t.startC, t.km + " km naběháno na Verandě", "r3"],
  ];
  return (
    <div style={{ ...col, width: 1080, height: 1920, position: "relative", fontFamily: INTER }}>
      <Bg>
        <rect width="1080" height="1920" fill="#f6f3ee" />
        {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
          <rect key={i} x={i * 135} y="0" width="2" height="1920" fill="rgba(7,33,14,0.035)" />
        ))}
        <rect x="0" y="1560" width="1080" height="360" fill="#07210e" />
      </Bg>
      <div style={{ ...col, position: "absolute", left: 72, top: 1592, width: 936 }}>
        <div
          style={{
            ...row,
            fontFamily: OSW,
            fontWeight: 700,
            fontSize: 54,
            color: C.cream,
            letterSpacing: 3,
            textTransform: "uppercase",
          }}
        >
          Vidíme se za rok
        </div>
        <div
          style={{
            ...row,
            fontFamily: OSW,
            fontWeight: 500,
            fontSize: 30,
            color: C.soft,
            letterSpacing: 3,
            marginTop: 6,
          }}
        >
          <span style={{ color: C.accent, fontWeight: 600 }}>{t.next}</span>
          <span style={{ whiteSpace: "pre" }}>{" · mcvv.org"}</span>
        </div>
      </div>
      <Safe height={1340}>
        <div style={{ ...row, justifyContent: "space-between", alignItems: "center" }}>
          <img src={a.logos.light} width={LOGO_W} height={LOGO_H} alt="" />
          {ed(t.editionLine, true, C.forest, "#d9480f")}
        </div>
        <div style={col}>
          <div
            style={{
              ...row,
              alignItems: "center",
              gap: 16,
              fontFamily: OSW,
              fontWeight: 600,
              fontSize: 28,
              letterSpacing: 6,
              color: "#d9480f",
              textTransform: "uppercase",
            }}
          >
            <div style={{ width: 56, height: 4, background: "#d9480f" }} />
            <span>MCVV WRAPPED</span>
          </div>
          <NameBlock name={card.name} size={120} color={C.forest} ls={-0.5} mt={12} a={a} />
          <div style={{ ...row, marginTop: 12 }}>
            <div
              style={{
                ...row,
                fontFamily: OSW,
                fontWeight: 600,
                fontSize: 34,
                letterSpacing: 5,
                color: C.forest,
                border: "3px solid " + C.forest,
                padding: "6px 24px 4px",
                borderRadius: 40,
                textTransform: "uppercase",
              }}
            >
              {card.categoryName}
            </div>
          </div>
        </div>
        <div style={col}>
          <div style={{ ...row, justifyContent: "space-between", alignItems: "center" }}>
            <div
              style={{
                ...row,
                fontFamily: OSW,
                fontWeight: 600,
                fontSize: 28,
                letterSpacing: 6,
                color: C.forest,
                opacity: 0.7,
                textTransform: "uppercase",
              }}
            >
              Tvůj čas
            </div>
            <div
              style={{
                ...row,
                alignItems: "baseline",
                transform: "rotate(-2.5deg)",
                padding: "8px 28px 8px",
                borderRadius: 24,
                whiteSpace: "nowrap",
                fontFamily: OSW,
                fontWeight: 700,
                fontSize: 34,
                lineHeight: 1.1,
                letterSpacing: 3,
                textTransform: "uppercase",
                boxShadow: "0 7px 0 rgba(7,33,14,0.2)",
                background: on ? C.accent : C.forest,
                color: on ? C.forest : C.cream,
              }}
            >
              <span>{t.stk[0]}</span>
              <span
                style={{
                  fontSize: 64,
                  letterSpacing: 0,
                  marginLeft: 10,
                  color: on ? C.forest : C.accent,
                }}
              >
                {t.stk[1]}
              </span>
            </div>
          </div>
          <Time
            time={t.time}
            size={380}
            ls={-6}
            ml={-10}
            mt={8}
            color={C.forest}
            accent={C.accent}
            lh={0.9}
          />
        </div>
        <svg width={936} height={90} viewBox="-6 -6 948 102">
          <path
            d={hills}
            fill="none"
            stroke="#07210e"
            strokeWidth="7"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div style={{ ...col, borderTop: "4px solid " + C.forest }}>
          {rows.map(([n, label, small, key]) => (
            <div
              key={key}
              style={{
                ...row,
                alignItems: "center",
                gap: 30,
                borderBottom: "2px solid rgba(7,33,14,0.35)",
                height: 118,
              }}
            >
              <div
                style={{
                  ...row,
                  justifyContent: "flex-end",
                  width: 230,
                  fontFamily: OSW,
                  fontWeight: 700,
                  fontSize: 104,
                  lineHeight: 1,
                  color: C.forest,
                  letterSpacing: -1,
                }}
              >
                {n}
                <Dot />
              </div>
              <div
                style={{
                  ...col,
                  fontFamily: OSW,
                  fontWeight: 600,
                  fontSize: 44,
                  letterSpacing: 3,
                  color: C.forest,
                  textTransform: "uppercase",
                  lineHeight: 1.1,
                }}
              >
                <div style={row}>{label}</div>
                <div
                  style={{
                    ...row,
                    fontFamily: INTER,
                    fontWeight: 600,
                    fontSize: 27,
                    letterSpacing: 0,
                    textTransform: "none",
                    opacity: 0.7,
                    marginTop: 4,
                  }}
                >
                  {small}
                </div>
              </div>
            </div>
          ))}
        </div>
      </Safe>
    </div>
  );
}

/* ============================== D – Oranžová energie ============================== */
function CardD({ card, a }: { card: WrappedCardData; a: WrappedAssets }) {
  const t = wrappedTexts(card);
  return (
    <div
      style={{
        ...col,
        width: 1080,
        height: 1920,
        position: "relative",
        fontFamily: INTER,
        background: C.accent,
      }}
    >
      <div
        style={{
          ...row,
          position: "absolute",
          left: -20,
          top: 170,
          fontFamily: OSW,
          fontWeight: 700,
          fontSize: 840,
          lineHeight: 1,
          letterSpacing: -14,
          color: "rgba(255,255,255,0.36)",
          whiteSpace: "nowrap",
        }}
      >
        {t.n2}
      </div>
      <Safe>
        <div style={{ ...row, justifyContent: "space-between", alignItems: "center" }}>
          <img src={a.logos.forest} width={LOGO_W} height={LOGO_H} alt="" />
          <div
            style={{
              ...row,
              fontFamily: OSW,
              fontWeight: 600,
              fontSize: 30,
              letterSpacing: 3,
              color: C.forest,
              textTransform: "uppercase",
            }}
          >
            {t.editionLine}
          </div>
        </div>
        <div style={col}>
          <Pill text={t.startLabel} bg={C.forest} color="#fff" />
          <NameBlock name={card.name} size={136} color={C.forest} ls={-0.5} mt={22} a={a} />
          <div style={{ ...row, marginTop: 12 }}>
            <div
              style={{
                ...row,
                fontFamily: OSW,
                fontWeight: 700,
                fontSize: 34,
                letterSpacing: 5,
                background: "#fff",
                color: C.forest,
                padding: "6px 26px 4px",
                borderRadius: 40,
                textTransform: "uppercase",
              }}
            >
              {card.categoryName}
            </div>
          </div>
        </div>
        <div
          style={{
            ...col,
            marginTop: 96,
            background: C.forest,
            borderRadius: 48,
            padding: "28px 44px 32px",
            boxShadow: "0 18px 0 rgba(3,17,6,0.35)",
          }}
        >
          <div
            style={{
              ...row,
              fontFamily: OSW,
              fontWeight: 600,
              fontSize: 28,
              letterSpacing: 6,
              color: C.accent,
              textTransform: "uppercase",
            }}
          >
            MCVV WRAPPED · tvůj čas
          </div>
          <Time
            time={t.time}
            size={300}
            ls={-5}
            ml={-8}
            mt={4}
            color="#fff"
            accent={C.accent}
            lh={0.9}
          />
          <div
            style={{
              height: 3,
              background: "rgba(255,255,255,0.2)",
              marginTop: 18,
              marginBottom: 18,
            }}
          />
          <div style={{ ...row, justifyContent: "space-between", alignItems: "center", gap: 20 }}>
            <div
              style={{
                ...row,
                fontFamily: OSW,
                fontWeight: 700,
                fontSize: 120,
                lineHeight: 1,
                color: C.accent,
                letterSpacing: -2,
              }}
            >
              {t.prBig}
            </div>
            <div style={{ ...col, alignItems: "flex-end" }}>
              <div
                style={{
                  ...row,
                  fontFamily: OSW,
                  fontWeight: 700,
                  fontSize: 44,
                  letterSpacing: 3,
                  color: "#fff",
                  textTransform: "uppercase",
                  lineHeight: 1.05,
                }}
              >
                {t.prLabel}
              </div>
              <div
                style={{
                  ...row,
                  fontSize: 27,
                  fontWeight: 600,
                  color: C.soft,
                  marginTop: 8,
                  lineHeight: 1.25,
                }}
              >
                {card.pbKind === "first" ? "první start = první osobák!" : t.prShort}
              </div>
            </div>
          </div>
        </div>
        <div style={{ ...row, gap: 18 }}>
          {[
            { n: String(card.sexPlace), dot: true, l: t.sexLabel, g: 1 },
            { n: String(card.categoryPlace), dot: true, l: "v kategorii", g: 1 },
            { n: t.km, dot: false, l: "km na Verandě", g: 1.1 },
          ].map((w, i) => (
            <div
              key={i}
              style={{
                ...col,
                flexGrow: w.g,
                flexBasis: 0,
                background: "#fff",
                borderRadius: 36,
                padding: "16px 26px 20px",
              }}
            >
              <div
                style={{
                  ...row,
                  fontFamily: OSW,
                  fontWeight: 700,
                  fontSize: 104,
                  lineHeight: 1,
                  color: C.forest,
                }}
              >
                {w.n}
                {w.dot ? <Dot /> : null}
              </div>
              <div style={{ ...row, fontSize: 27, fontWeight: 700, color: C.forest, marginTop: 2 }}>
                {w.l}
              </div>
            </div>
          ))}
        </div>
        <Invite next={t.next} style="D" />
      </Safe>
    </div>
  );
}

export function WrappedCard({
  card,
  variant,
  assets,
}: {
  card: WrappedCardData;
  variant: WrappedVariant;
  assets: WrappedAssets;
}) {
  if (variant === "B") return <CardB card={card} a={assets} />;
  if (variant === "C") return <CardC card={card} a={assets} />;
  if (variant === "D") return <CardD card={card} a={assets} />;
  return <CardA card={card} a={assets} />;
}
