import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  FINISH_BIB_INPUT_ID,
  FINISH_DESKTOP_QUERY,
  FINISH_KEEP_FOCUS_ATTR,
  shouldRefocusBibInput,
  finishBibKeyAction,
  isFinishBlankBibKey,
  formatFinishClock,
  parseFinishBibQr,
  appendFinishBibScan,
  sanitizeFinishBibInput,
  typedFinishBib,
} from "./finish-layout";

const source = readFileSync(
  new URL("../../components/organisms/mcvv-finish-client.tsx", import.meta.url),
  "utf8",
);
const page = readFileSync(new URL("../../app/[locale]/cil/page.tsx", import.meta.url), "utf8");

describe("finish stations on a PC keyboard", () => {
  it("digits, Backspace, Delete and Esc edit the bib from anywhere, Enter records it", () => {
    const body = { tagName: "BODY" };
    assert.equal(finishBibKeyAction({ key: "7", target: body }), "edit");
    assert.equal(finishBibKeyAction({ key: "Backspace", target: body }), "edit");
    assert.equal(finishBibKeyAction({ key: "Delete", target: body }), "edit");
    assert.equal(finishBibKeyAction({ key: "Escape", target: body }), "edit");
    assert.equal(finishBibKeyAction({ key: "Enter", target: body }), "submit");
    assert.equal(finishBibKeyAction({ key: "a", target: body }), "ignore");
  });

  it("leaves the bib field, other fields, shortcuts and focused buttons alone", () => {
    assert.equal(
      finishBibKeyAction({ key: "7", target: { id: FINISH_BIB_INPUT_ID, tagName: "INPUT" } }),
      "ignore",
    );
    assert.equal(finishBibKeyAction({ key: "7", target: { tagName: "INPUT" } }), "ignore");
    assert.equal(finishBibKeyAction({ key: "r", ctrlKey: true, target: null }), "ignore");
    assert.equal(finishBibKeyAction({ key: "1", metaKey: true, target: null }), "ignore");
    assert.equal(finishBibKeyAction({ key: "Enter", target: { tagName: "BUTTON" } }), "ignore");
    assert.equal(finishBibKeyAction({ key: "5", target: { tagName: "BUTTON" } }), "edit");
  });

  it("plus on the main keyboard and numpad records a blank bib, but not while an input is focused", () => {
    const body = { tagName: "BODY" };
    assert.equal(isFinishBlankBibKey({ key: "+" }), true);
    assert.equal(isFinishBlankBibKey({ key: "+", code: "NumpadAdd" }), true);
    assert.equal(isFinishBlankBibKey({ key: "+", code: "Equal" }), true);
    assert.equal(isFinishBlankBibKey({ key: "-" }), false);
    assert.equal(isFinishBlankBibKey({ key: "Subtract", code: "NumpadSubtract" }), false);
    assert.equal(isFinishBlankBibKey({ key: "-", code: "Minus" }), false);
    assert.equal(isFinishBlankBibKey({ key: "0" }), false);
    assert.equal(finishBibKeyAction({ key: "+", target: body }), "blank");
    assert.equal(finishBibKeyAction({ key: "+", code: "NumpadAdd", target: body }), "blank");
    assert.equal(finishBibKeyAction({ key: "-", target: body }), "ignore");
    assert.equal(
      finishBibKeyAction({ key: "+", target: { id: FINISH_BIB_INPUT_ID, tagName: "INPUT" } }),
      "ignore",
    );
    assert.equal(finishBibKeyAction({ key: "+", target: { tagName: "INPUT" } }), "ignore");
    assert.equal(finishBibKeyAction({ key: "Delete", target: { tagName: "INPUT" } }), "ignore");
    assert.equal(
      finishBibKeyAction({ key: "Backspace", target: { tagName: "TEXTAREA" } }),
      "ignore",
    );
  });

  it("shows both new shortcuts and inline queue editing in the Čísla UI", () => {
    assert.match(source, /shortcutBlank/);
    assert.match(source, /<Kbd>\+<\/Kbd> \{t\("shortcutBlank"\)\}/);
    assert.doesNotMatch(source, /<Kbd>–<\/Kbd> \{t\("shortcutBlank"\)\}/);
    assert.match(source, /Delete<\/Kbd> 2× \{t\("shortcutDeleteLast"\)\}/);
    assert.match(source, /EditableFinishBib/);
    assert.match(source, /submitBib\(null\)/);
    assert.match(source, /editFinishBib/);
  });
  it("bib editing stays at 3 digits without leading zeros", () => {
    assert.equal(sanitizeFinishBibInput("12", "3"), "123");
    assert.equal(sanitizeFinishBibInput("123", "4"), "123");
    assert.equal(sanitizeFinishBibInput("", "0"), "");
    assert.equal(sanitizeFinishBibInput("12", "Backspace"), "1");
    assert.equal(sanitizeFinishBibInput("12", "Delete"), "");
    assert.equal(sanitizeFinishBibInput("12", "Escape"), "");
    assert.equal(typedFinishBib("0a1234"), "123");
    assert.equal(typedFinishBib("9876"), "987");
    assert.equal(typedFinishBib("007"), "7");
  });

  it("QR payload MCVV2026-173 yields bib 173 and hyphen does not add a blank bib", () => {
    const body = { tagName: "BODY" };
    assert.equal(parseFinishBibQr("MCVV2026-173"), "173");
    assert.equal(parseFinishBibQr("mcvv2026-1"), "1");
    assert.equal(parseFinishBibQr("MCVV2026-173\n"), "173");
    assert.equal(parseFinishBibQr("MCVV2026-007"), "7");
    assert.equal(parseFinishBibQr("173"), null);
    assert.equal(parseFinishBibQr("MCVV2026-"), null);
    assert.equal(typedFinishBib("MCVV2026-173"), "173");
    assert.equal(typedFinishBib("MCVV2026-007"), "7");
    assert.equal(finishBibKeyAction({ key: "-", target: body }), "ignore");
    assert.equal(finishBibKeyAction({ key: "Enter", target: body }), "submit");
    const scanned = "MCVV2026-173"
      .split("")
      .reduce((buf, key) => appendFinishBibScan(buf, key), "");
    assert.equal(scanned, "MCVV2026-173");
    assert.equal(parseFinishBibQr(scanned), "173");
    assert.equal(appendFinishBibScan("MCVV2026-173", "+"), "MCVV2026-173");
    assert.equal(appendFinishBibScan("MCVV2026-173", "Enter"), "MCVV2026-173");
  });

  it("PC layout: autofocused big bib field next to one reversed queue (no recent list)", () => {
    assert.match(source, /useFinishDesktopLayout\(\)/);
    assert.match(source, /data-layout=\{desktop \? "desktop" : "phone"\}/);
    assert.match(source, /id=\{FINISH_BIB_INPUT_ID\}[\s\S]{0,400}autoFocus/);
    assert.match(source, /grid-cols-\[minmax\(20rem,28rem\)_minmax\(0,1fr\)\]/);
    assert.doesNotMatch(source, /minmax\(0,1fr\)_minmax\(0,1fr\)\]/);
    assert.match(source, /<PairingQueue[\s\S]{0,120}desktop\n/);
    // MD-100: pravý sloupec „Poslední zápisy“ a čas zápisu čísla jsou pryč
    assert.doesNotMatch(source, /recentList/);
    assert.doesNotMatch(source, /finish-recent/);
    assert.doesNotMatch(source, /t\("recent"\)/);
    // Stopky na PC: menší CÍL vlevo, fronta kliků bere zbytek šířky i výšky
    assert.match(source, /grid-cols-\[auto_minmax\(0,1fr\)\]/);
    assert.match(source, /h-40 w-52/);
    assert.doesNotMatch(source, /text-\[10rem\]/);
    assert.doesNotMatch(source, /h-\[62vh\]/);
  });

  it("phone stays the backup: on-screen keypad above the same single queue", () => {
    assert.match(source, /data-testid="finish-keypad"/);
    assert.match(
      source,
      /<PairingQueue\s+view=\{pairingView\}\s+loaded=\{pairing !== null\}\s+desktop=\{false\}[\s\S]{0,260}\/>\s*<\/>/,
    );
    assert.doesNotMatch(source, /compactPairing/);
    assert.match(source, /h-\[42vh\] min-h-56/);
    // kompaktní klávesnice Čísel (Šlajs 3. 12.): víc místa na frontu, desktop beze změny
    assert.match(source, /data-testid="finish-bib-display"[\s\S]{0,220}h-12/);
    assert.match(source, /data-testid="finish-keypad"[\s\S]{0,400}h-11/);
    assert.match(source, /data-testid="finish-bib-blank"[\s\S]{0,220}h-11/);
    assert.match(source, /data-testid="finish-bib-input"[\s\S]{0,1800}h-28/);
    assert.match(source, /data-testid="finish-bib-clear"[\s\S]{0,260}h-16/);
  });

  it("phone stopwatch queue keeps Smazat in the same 4-column row", () => {
    assert.match(
      source,
      /data-testid="watch-queue-row"[\s\S]{0,280}grid-cols-\[2\.2rem_auto_minmax\(0,1fr\)_auto\]/,
    );
    assert.doesNotMatch(source, /grid-cols-\[2\.5rem_minmax\(0,1fr\)_auto\]/);
    assert.match(source, /grid-cols-\[3\.5rem_8\.5rem_minmax\(0,1fr\)_auto\]/);
  });

  it("CÍL records the time on press and commits a touch only on a short tap", () => {
    assert.match(
      source,
      /data-testid="finish-punch"[\s\S]{0,200}onPointerDown=\{onPunchPointerDown\}/,
    );
    assert.match(source, /onPointerMove=\{onPunchPointerMove\}/);
    assert.match(source, /onPointerUp=\{onPunchPointerUp\}/);
    assert.match(source, /onPointerCancel=\{onPunchPointerCancel\}/);
    assert.match(source, /touch-pan-y/);
    assert.match(source, /armFinishPunch\(/);
    assert.match(source, /releaseFinishPunch\(/);
    // myš pořád preventDefault + okamžitý zápis; dotyk preventDefault nemá
    assert.match(
      source,
      /isFinishMousePointer\(event\.pointerType\)[\s\S]{0,120}event\.preventDefault\(\)[\s\S]{0,80}punch\(\)/,
    );
    assert.match(source, /if \(result\.punchAt !== null\) punch\(result\.punchAt\)/);
  });

  it("only the queue scrolls (Stopky and Čísla), the page keeps a fixed viewport height", () => {
    // obal stránky: výška okna, bannery nahoře, klient vyplní zbytek
    assert.match(page, /flex h-\[100dvh\] flex-col overflow-hidden/);
    assert.match(page, /<div className="shrink-0">[\s\S]{0,200}McvvTestRunBanner/);
    // klient už nemá min-h-[100dvh], ale vyplní zbytek a nepřetéká
    assert.doesNotMatch(source, /min-h-\[100dvh\]/);
    assert.match(source, /min-h-0 w-full max-w-\[1800px\] flex-1 flex-col[^"]*overflow-hidden/);
    // fronta Čísel a fronta Stopek mají vlastní posuvník, u Čísel i na telefonu
    assert.match(source, /data-testid="pairing-list"[\s\S]{0,120}overflow-y-auto/);
    assert.match(
      source,
      /<ol className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto pr-1">\s*\{shown\.map/,
    );
    assert.doesNotMatch(source, /max-h-\[68vh\]/);
  });

  it("queue rows carry edit, arrows, duplicate and delete with accessible labels", () => {
    for (const id of [
      "pairing-edit",
      "pairing-up",
      "pairing-down",
      "pairing-duplicate",
      "pairing-delete",
      "pairing-name",
      "pairing-result",
    ]) {
      assert.match(source, new RegExp(`data-testid="${id}"`));
    }
    assert.match(source, /disabled=\{!moves\.later\}/);
    assert.match(source, /disabled=\{!moves\.earlier\}/);
    assert.match(source, /aria-label=\{t\("moveBibLater"\)\}/);
    // klik přímo na číslo dál otevírá inline editaci
    assert.match(source, /data-testid="pairing-bib-edit"/);
  });
});

describe("stable station header (does not jump with the clock)", () => {
  it("clock always has two-digit hours and fixed length", () => {
    const morning = Date.UTC(2026, 11, 6, 8, 5, 3, 400); // 9:05:03.4 v Praze
    const noon = Date.UTC(2026, 11, 6, 11, 0, 0, 0);
    assert.equal(formatFinishClock(morning), "09:05:03");
    assert.equal(formatFinishClock(morning, true), "09:05:03.4");
    assert.equal(formatFinishClock(noon), "12:00:00");
    assert.equal(formatFinishClock(Date.UTC(2026, 11, 6, 23, 0, 0)), "00:00:00");
    for (let h = 0; h < 24; h += 1) {
      assert.equal(formatFinishClock(Date.UTC(2026, 11, 6, h, 7, 9)).length, 8);
    }
  });

  it("header: small title next to the back link, fixed-width tabular clock in a tile, no backup print", () => {
    assert.match(source, /data-testid="finish-header"/);
    assert.match(source, /← mcvv\.org/);
    assert.match(source, /<h1 className="min-w-0 truncate whitespace-nowrap/);
    assert.match(source, /min-w-\[8\.5ch\] whitespace-nowrap[^`]*tabular-nums/);
    assert.match(source, /formatFinishClock\(now \+ \(offset \?\? 0\)\)/);
    assert.doesNotMatch(source, /toLocaleTimeString/);
    assert.doesNotMatch(source, /McvvThermalPrintButton/);
    assert.doesNotMatch(source, /role="radiogroup"/);
  });
});

describe("bib field keeps the focus on a PC (Pavel 20:36, PROD 1.21.0 had no field at all)", () => {
  it("PC vs phone is decided by pointer and width, never by readOnly", () => {
    assert.equal(FINISH_DESKTOP_QUERY, "(min-width: 1024px) and (pointer: fine)");
    assert.doesNotMatch(source, /readOnly/);
    assert.doesNotMatch(source, /inputMode="none"/);
  });

  it("focus returns from body, buttons and closed dialogs, not from other fields or the print menu", () => {
    assert.equal(shouldRefocusBibInput(null), true);
    assert.equal(shouldRefocusBibInput({ tagName: "BODY" }), true);
    assert.equal(shouldRefocusBibInput({ tagName: "BUTTON", closest: () => null }), true);
    assert.equal(shouldRefocusBibInput({ tagName: "INPUT" }), false);
    assert.equal(shouldRefocusBibInput({ tagName: "TEXTAREA" }), false);
    assert.equal(shouldRefocusBibInput({ tagName: "DIV", isContentEditable: true }), false);
    assert.equal(
      shouldRefocusBibInput({
        tagName: "BUTTON",
        closest: (sel: string) => (sel.includes(FINISH_KEEP_FOCUS_ATTR) ? {} : null),
      }),
      false,
    );
  });

  it("client refocuses after load, click elsewhere, window focus and dialog close", () => {
    assert.match(source, /document\.addEventListener\("pointerup", later\)/);
    assert.match(source, /document\.addEventListener\("focusout", later\)/);
    assert.match(source, /window\.addEventListener\("focus", later\)/);
    assert.match(source, /window\.setInterval\(refocus, 500\)/);
    // Enter po kliku na tlačítko (tisk, průběžný tisk) zapisuje číslo, nepřepíná tlačítko
    assert.doesNotMatch(source, /\[FINISH_KEEP_FOCUS_ATTR\]: ""/);
  });

  it("Stopky keyboard stays: Space and Enter punch (Pavel confirmed it works)", () => {
    assert.match(
      source,
      /kind === "watch" && \(event\.code === "Space" \|\| event\.key === "Enter"\)[\s\S]{0,80}punch\(\)/,
    );
  });
});
