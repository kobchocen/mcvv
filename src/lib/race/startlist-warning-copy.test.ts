import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createTranslator } from "next-intl";

import cs from "@/i18n/locales/cs/common.json";
import en from "@/i18n/locales/en/common.json";

import { startListWarningCopy } from "./startlist-warning-copy";

const names = {
  categoryName: (id: string) => (id === "D" ? "D muži nad 60 let" : id),
  runnerName: (id: string | undefined) => (id === "R1" ? "Jan Novák" : (id ?? "")),
  specialKind: () => "pořadatel",
  specialRange: () => "1–40",
};

describe("startListWarningCopy", () => {
  it("maps shortage/noRange to {category}, not categoryId", () => {
    assert.deepEqual(
      startListWarningCopy({ code: "shortage", categoryId: "D", runners: 21, slots: 20 }, names),
      {
        key: "warnShortage",
        values: { category: "D muži nad 60 let", runners: 21, slots: 20 },
      },
    );
    assert.deepEqual(
      startListWarningCopy({ code: "noRange", categoryId: "D", runners: 3 }, names),
      { key: "warnNoRange", values: { category: "D muži nad 60 let", runners: 3 } },
    );
  });

  it("interpolates warnShortage and warnNoRange in cs and en", () => {
    for (const [locale, messages] of [
      ["cs", cs],
      ["en", en],
    ] as const) {
      const t = createTranslator({ locale, messages, namespace: "StartAdmin" });
      const shortage = startListWarningCopy(
        { code: "shortage", categoryId: "D", runners: 21, slots: 20 },
        names,
      );
      const noRange = startListWarningCopy({ code: "noRange", categoryId: "D", runners: 3 }, names);
      const shortageText = t(shortage.key, shortage.values);
      const noRangeText = t(noRange.key, noRange.values);
      assert.equal(shortageText.includes("StartAdmin.warnShortage"), false, locale);
      assert.equal(noRangeText.includes("StartAdmin.warnNoRange"), false, locale);
      assert.match(shortageText, /D muži nad 60 let/);
      assert.match(shortageText, /21/);
      assert.match(shortageText, /20/);
      assert.match(noRangeText, /D muži nad 60 let/);
      assert.match(noRangeText, /3/);
    }
  });

  it("does not interpolate when the raw warning object (categoryId) is passed", () => {
    const t = createTranslator({ locale: "cs", messages: cs, namespace: "StartAdmin" });
    const warning = { code: "shortage" as const, categoryId: "D", runners: 21, slots: 20 };
    let thrown: unknown;
    let text: string | undefined;
    const error = console.error;
    console.error = () => {};
    try {
      text = t("warnShortage", warning);
    } catch (err) {
      thrown = err;
    } finally {
      console.error = error;
    }
    if (thrown) {
      assert.match(String(thrown), /category|FORMATTING_ERROR|MISSING_VALUE|warnShortage/i);
    } else {
      assert.equal(typeof text, "string");
      assert.equal((text ?? "").includes("D muži nad 60 let"), false);
      assert.match(text ?? "", /StartAdmin\.warnShortage|\{category\}/);
    }
  });
});
