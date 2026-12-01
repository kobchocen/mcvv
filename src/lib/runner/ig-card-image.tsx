/* eslint-disable @next/next/no-img-element -- ImageResponse/Satori supports only img */
import { ImageResponse } from "next/og";

import { sexRankLabel } from "@/lib/runner/ranks";
import { formatRaceTime } from "@/lib/utils";

import {
  IG_CARD_FORMATS,
  igCardFileName,
  type IgCardData,
  type IgCardFormat,
} from "./ig-card-core";
import type { IgCardFonts } from "./ig-card";

const FOREST = "#0f2a1c";
const ACCENT = "#e2531c";
const CREAM = "#f7f9f6";
const MUTED = "#b9cbbf";

export function renderIgCardImage(
  data: IgCardData,
  format: IgCardFormat,
  fonts: IgCardFonts,
): ImageResponse {
  const size = IG_CARD_FORMATS[format];
  const isStory = format === "story";
  const timeSize = isStory ? 132 : 108;
  const nameSize = isStory ? 64 : 52;
  const photoSize = isStory ? 520 : 360;
  const filename = igCardFileName(data, format);

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        backgroundColor: FOREST,
        color: CREAM,
        fontFamily: "DejaVu Sans",
        padding: isStory ? "72px 72px 80px" : "56px 64px 64px",
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: "column",
          borderTop: `8px solid ${ACCENT}`,
          paddingTop: 28,
        }}
      >
        <div
          style={{
            display: "flex",
            fontSize: 22,
            letterSpacing: 4,
            textTransform: "uppercase",
            color: MUTED,
            fontWeight: 700,
          }}
        >
          Malá cena Velké Verandy
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 8,
            fontSize: 36,
            fontWeight: 700,
            color: ACCENT,
          }}
        >
          {`MCVV ${data.year}`}
        </div>
      </div>

      <div
        style={{
          display: "flex",
          flex: 1,
          flexDirection: "column",
          justifyContent: "center",
          alignItems: "flex-start",
        }}
      >
        {data.photoDataUrl ? (
          <img
            src={data.photoDataUrl}
            width={photoSize}
            height={Math.round(photoSize * 1.15)}
            alt=""
            style={{
              objectFit: "cover",
              marginBottom: isStory ? 40 : 24,
              border: `4px solid ${ACCENT}`,
            }}
          />
        ) : null}
        <div style={{ display: "flex", fontSize: nameSize, fontWeight: 700, lineHeight: 1.15 }}>
          {data.name}
        </div>
        <div
          style={{
            display: "flex",
            marginTop: 16,
            fontSize: timeSize,
            fontWeight: 700,
            color: ACCENT,
            lineHeight: 1,
          }}
        >
          {formatRaceTime(data.time)}
        </div>
        <div
          style={{
            display: "flex",
            flexDirection: "column",
            marginTop: 28,
            fontSize: 32,
            color: CREAM,
            lineHeight: 1.4,
          }}
        >
          <div style={{ display: "flex" }}>
            {`${data.ranks.sexRank}. ${sexRankLabel(data.ranks.sex)} (${data.ranks.sexCount})`}
          </div>
          <div style={{ display: "flex" }}>
            {`${data.ranks.categoryRank}. v kategorii ${data.categoryName} (${data.ranks.categoryCount})`}
          </div>
        </div>
        {data.isNewPersonalBest ? (
          <div
            style={{
              display: "flex",
              marginTop: 32,
              backgroundColor: ACCENT,
              color: CREAM,
              fontSize: 28,
              fontWeight: 700,
              letterSpacing: 2,
              padding: "12px 22px",
            }}
          >
            NOVÝ OSOBNÍ REKORD
          </div>
        ) : null}
      </div>
    </div>,
    {
      width: size.width,
      height: size.height,
      fonts: [
        { name: "DejaVu Sans", data: fonts.regular, weight: 400, style: "normal" },
        { name: "DejaVu Sans", data: fonts.bold, weight: 700, style: "normal" },
      ],
      headers: {
        "Content-Disposition": `attachment; filename="${filename}"`,
        "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400",
      },
    },
  );
}
