import type { CSSProperties, ReactNode } from "react";

import {
  formatKm,
  formatTime,
  wrappedLabels,
  type WrappedCardData,
  type WrappedVariant,
} from "@/lib/wrapped/core";

/**
 * Karta MCVV Wrapped 1080 × 1920 (styly A–D podle návrhu MCVV media). Jen flexbox a inline styly,
 * aby stejné JSX vykreslil next/og (PNG ke stažení, sdílení a do e-mailu) i web.
 */
export const WRAPPED_SIZE = { width: 1080, height: 1920 } as const;

type Theme = {
  bg: string;
  fg: string;
  muted: string;
  accent: string;
  panel: string;
  panelFg: string;
  pbBg: string;
  pbFg: string;
  footerBg: string;
  footerFg: string;
  pill: string;
};

const THEMES: Record<WrappedVariant, Theme> = {
  A: {
    bg: "linear-gradient(180deg, #0d3a1d 0%, #07210e 100%)",
    fg: "#ffffff",
    muted: "#9fb8a3",
    accent: "#fb5d1e",
    panel: "rgba(255,255,255,0.08)",
    panelFg: "#ffffff",
    pbBg: "#fb5d1e",
    pbFg: "#ffffff",
    footerBg: "rgba(0,0,0,0.25)",
    footerFg: "#ffffff",
    pill: "rgba(255,255,255,0.14)",
  },
  B: {
    bg: "linear-gradient(180deg, #102a17 0%, #0a1a10 100%)",
    fg: "#ffffff",
    muted: "#91a591",
    accent: "#fb5d1e",
    panel: "#16331d",
    panelFg: "#ffffff",
    pbBg: "#16331d",
    pbFg: "#fb5d1e",
    footerBg: "#16331d",
    footerFg: "#ffffff",
    pill: "#21452a",
  },
  C: {
    bg: "#f6f3ee",
    fg: "#07210e",
    muted: "#5d6f60",
    accent: "#fb5d1e",
    panel: "#ffffff",
    panelFg: "#07210e",
    pbBg: "#fb5d1e",
    pbFg: "#ffffff",
    footerBg: "#07210e",
    footerFg: "#ffffff",
    pill: "#ffffff",
  },
  D: {
    bg: "#fb5d1e",
    fg: "#07210e",
    muted: "#4a1a05",
    accent: "#ffffff",
    panel: "#ffffff",
    panelFg: "#07210e",
    pbBg: "#07210e",
    pbFg: "#ffffff",
    footerBg: "#07210e",
    footerFg: "#ffffff",
    pill: "#07210e",
  },
};

const row: CSSProperties = { display: "flex", flexDirection: "row" };
const col: CSSProperties = { display: "flex", flexDirection: "column" };

function Stat({ n, label, theme }: { n: string; label: ReactNode; theme: Theme }) {
  return (
    <div
      style={{
        ...col,
        flex: 1,
        padding: "28px 30px",
        borderRadius: 28,
        background: theme.panel,
        color: theme.panelFg,
      }}
    >
      <div style={{ ...row, fontFamily: "Oswald", fontSize: 92, lineHeight: 1 }}>
        {n}
        <span style={{ color: "#fb5d1e" }}>.</span>
      </div>
      <div style={{ ...col, fontSize: 30, marginTop: 10, lineHeight: 1.25 }}>{label}</div>
    </div>
  );
}

/** Jednoduchý profil čtyř kopců (dekorace). */
function Hills({ color }: { color: string }) {
  return (
    <svg width="960" height="120" viewBox="0 0 960 120">
      <path
        d="M0 100 C 60 100 90 20 140 20 S 220 100 280 90 S 360 30 420 30 S 500 100 560 95 S 640 10 700 10 S 780 100 840 90 S 920 60 960 60"
        fill="none"
        stroke={color}
        strokeWidth="8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function WrappedCard({ card, variant }: { card: WrappedCardData; variant: WrappedVariant }) {
  const theme = THEMES[variant];
  const labels = wrappedLabels(card);
  const [minutes, seconds] = formatTime(card.time).split(":").slice(-2);
  const big = card.time >= 3600 ? formatTime(card.time) : null;
  const nameSize = card.name.length > 22 ? 88 : card.name.length > 16 ? 104 : 124;

  return (
    <div
      style={{
        ...col,
        width: WRAPPED_SIZE.width,
        height: WRAPPED_SIZE.height,
        padding: "90px 72px 72px",
        background: theme.bg,
        color: theme.fg,
        fontFamily: "DejaVu",
        justifyContent: "space-between",
      }}
    >
      <div style={col}>
        <div style={{ ...row, justifyContent: "space-between", alignItems: "center" }}>
          <div style={{ ...row, fontFamily: "Oswald", fontSize: 64, fontStyle: "italic" }}>
            MCVV
          </div>
          <div
            style={{
              ...row,
              fontFamily: "Oswald",
              fontSize: 32,
              color: variant === "D" ? theme.fg : theme.accent,
            }}
          >
            {card.edition}. ROČNÍK · {card.year === 2026 ? "6. 12. 2026" : String(card.year)}
          </div>
        </div>
        <div
          style={{
            ...row,
            marginTop: 70,
            alignSelf: "flex-start",
            padding: "10px 24px",
            borderRadius: 40,
            background: variant === "D" ? theme.pill : theme.accent,
            color: "#ffffff",
            fontFamily: "Oswald",
            fontSize: 30,
          }}
        >
          {variant === "D" ? `${card.starts}. START NA VERANDĚ` : "MCVV WRAPPED"}
        </div>
        <div
          style={{
            ...row,
            marginTop: 26,
            fontFamily: "Oswald",
            fontSize: nameSize,
            lineHeight: 1.02,
            textTransform: "uppercase",
          }}
        >
          {card.name}
        </div>
        <div
          style={{
            ...row,
            marginTop: 22,
            alignSelf: "flex-start",
            padding: "8px 26px",
            borderRadius: 40,
            border: `3px solid ${theme.fg}`,
            fontFamily: "Oswald",
            fontSize: 34,
            textTransform: "uppercase",
          }}
        >
          {card.categoryName}
        </div>
      </div>

      <div style={col}>
        <div style={{ ...row, fontFamily: "Oswald", fontSize: 34, color: theme.muted }}>
          TVŮJ ČAS
        </div>
        <div
          style={{
            ...row,
            fontFamily: "Oswald",
            fontSize: 330,
            lineHeight: 1,
            alignItems: "center",
          }}
        >
          {big ?? (
            <>
              {minutes}
              <span style={{ color: variant === "D" ? theme.accent : "#fb5d1e" }}>:</span>
              {seconds}
            </>
          )}
        </div>
        <div style={{ ...row, marginTop: 10 }}>
          <Hills color={variant === "D" ? "#07210e" : "#fb5d1e"} />
        </div>
        <div
          style={{
            ...row,
            marginTop: 30,
            padding: "30px 36px",
            borderRadius: 30,
            background: theme.pbBg,
            color: theme.pbFg,
            justifyContent: "space-between",
            alignItems: "center",
          }}
        >
          <div style={{ ...col, flex: 1 }}>
            <div style={{ ...row, fontFamily: "Oswald", fontSize: 48, textTransform: "uppercase" }}>
              {labels.pbTitle}
            </div>
            <div style={{ ...row, fontSize: 28, marginTop: 6 }}>{labels.pbSub}</div>
          </div>
          <div style={{ ...row, fontFamily: "Oswald", fontSize: 96 }}>{labels.pbValue}</div>
        </div>
      </div>

      <div style={col}>
        <div style={{ ...row, gap: 22 }}>
          <Stat n={String(card.sexPlace)} label={labels.sexLabel} theme={theme} />
          <Stat n={String(card.categoryPlace)} label="v kategorii" theme={theme} />
          <Stat
            n={String(card.starts)}
            label={
              <div style={col}>
                <div style={row}>start na Verandě</div>
                <div style={{ ...row, color: "#fb5d1e" }}>{formatKm(card.km)} km naběháno</div>
              </div>
            }
            theme={theme}
          />
        </div>
        <div
          style={{
            ...col,
            marginTop: 34,
            padding: "34px 40px",
            borderRadius: 30,
            background: theme.footerBg,
            color: theme.footerFg,
            alignItems: "center",
          }}
        >
          <div style={{ ...row, fontFamily: "Oswald", fontSize: 56 }}>VIDÍME SE ZA ROK</div>
          <div
            style={{ ...row, fontFamily: "Oswald", fontSize: 30, color: "#fb5d1e", marginTop: 6 }}
          >
            {card.nextEdition.edition}. ROČNÍK · NEDĚLE {card.nextEdition.date} · MCVV.ORG
          </div>
        </div>
      </div>
    </div>
  );
}
