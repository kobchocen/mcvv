import { readFile } from "node:fs/promises";
import path from "node:path";

import { ImageResponse } from "next/og";
import { getTranslations } from "next-intl/server";

import { computeDuel, isDuelRunnerId } from "@/lib/duel/core";
import { getDuelRankIndex, loadDuelSide } from "@/lib/duel/queries";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";
export const alt = "MCVV";

const FONT_DIR = path.join(process.cwd(), "src/assets/fonts");

/** Z10 – karta souboje ke sdílení (OG obrázek) se skóre ve společných ročnících. */
export default async function DuelOgImage({
  params,
}: Readonly<{ params: Promise<{ locale: string; id: string; id2: string }> }>) {
  const { locale, id, id2 } = await params;
  const t = await getTranslations({ locale, namespace: "Runner.duel" });
  const [oswald, dejavu] = await Promise.all([
    readFile(path.join(FONT_DIR, "Oswald-Bold.ttf")),
    readFile(path.join(FONT_DIR, "DejaVuSans.ttf")),
  ]);
  const valid = isDuelRunnerId(id) && isDuelRunnerId(id2) && id !== id2;
  const [a, b] = valid ? await Promise.all([loadDuelSide(id), loadDuelSide(id2)]) : [null, null];
  const duel = a && b ? computeDuel(a, b, await getDuelRankIndex()) : null;

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        padding: "56px 64px",
        background: "#0a1a10",
        color: "#ffffff",
        fontFamily: "DejaVu",
      }}
    >
      <div style={{ display: "flex", fontFamily: "Oswald", fontSize: 30, color: "#ef6a3c" }}>
        {t("eyebrow").toUpperCase()} · MCVV
      </div>
      {duel ? (
        <div style={{ display: "flex", flexDirection: "column" }}>
          <div style={{ display: "flex", fontFamily: "Oswald", fontSize: 64, lineHeight: 1.1 }}>
            {duel.a.name}
          </div>
          <div style={{ display: "flex", fontSize: 32, color: "#9ca3af", margin: "6px 0" }}>
            {t("vs")}
          </div>
          <div style={{ display: "flex", fontFamily: "Oswald", fontSize: 64, lineHeight: 1.1 }}>
            {duel.b.name}
          </div>
        </div>
      ) : (
        <div style={{ display: "flex", fontFamily: "Oswald", fontSize: 72 }}>MCVV</div>
      )}
      {duel ? (
        duel.common.length > 0 ? (
          <div style={{ display: "flex", alignItems: "flex-end", gap: 28 }}>
            <div style={{ display: "flex", fontFamily: "Oswald", fontSize: 120, color: "#ef6a3c" }}>
              {duel.score.a}
            </div>
            <div style={{ display: "flex", fontFamily: "Oswald", fontSize: 96, color: "#9ca3af" }}>
              :
            </div>
            <div style={{ display: "flex", fontFamily: "Oswald", fontSize: 120, color: "#60a5fa" }}>
              {duel.score.b}
            </div>
            <div style={{ display: "flex", fontSize: 28, color: "#d1d5db", marginBottom: 24 }}>
              {t("commonYears")}: {duel.common.length}
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", fontSize: 40, color: "#d1d5db" }}>{t("neverHeading")}</div>
        )
      ) : (
        <div style={{ display: "flex" }} />
      )}
    </div>,
    {
      ...size,
      fonts: [
        { name: "Oswald", data: oswald, weight: 700, style: "normal" },
        { name: "DejaVu", data: dejavu, weight: 400, style: "normal" },
      ],
    },
  );
}
