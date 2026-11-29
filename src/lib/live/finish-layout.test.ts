import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";

import {
  FINISH_BIB_INPUT_ID,
  finishBibKeyAction,
  sanitizeFinishBibInput,
  typedFinishBib,
} from "./finish-layout";

const source = readFileSync(
  new URL("../../components/organisms/mcvv-finish-client.tsx", import.meta.url),
  "utf8",
);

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

  it("PC layout: autofocused big bib field, stopwatch queue and recent list side by side", () => {
    assert.match(source, /useDesktopSplitsLayout\(\)/);
    assert.match(source, /data-layout=\{desktop \? "desktop" : "phone"\}/);
    assert.match(source, /id=\{FINISH_BIB_INPUT_ID\}[\s\S]{0,400}autoFocus/);
    assert.match(source, /grid-cols-\[minmax\(20rem,28rem\)_minmax\(0,1fr\)_minmax\(0,1fr\)\]/);
    assert.match(
      source,
      /<PairingQueue view=\{pairingView\} loaded=\{pairing !== null\} desktop \/>/,
    );
    // Stopky na PC: velké tlačítko CÍL vedle počtu a posledních zápisů
    assert.match(source, /grid-cols-\[minmax\(0,1fr\)_minmax\(22rem,34rem\)\]/);
    assert.match(source, /text-\[10rem\]/);
  });

  it("phone stays the backup: on-screen keypad, compact queue above the list", () => {
    assert.match(source, /data-testid="finish-keypad"/);
    assert.match(
      source,
      /<PairingQueue view=\{pairingView\} loaded=\{pairing !== null\} desktop=\{false\} \/>\s*\{recentList\}/,
    );
    assert.match(source, /h-\[42vh\] min-h-56/);
  });
});
