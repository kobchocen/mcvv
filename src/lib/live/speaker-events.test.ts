import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  SPEAKER_EVENT_PRIORITY,
  SPEAKER_SOUND_GAP_MS,
  SPEAKER_SOUND_TONES,
  detectSpeakerSoundEvents,
  emptySpeakerSoundFrame,
  pickSpeakerSound,
  speakerSoundDuration,
  type SpeakerSoundFrame,
} from "./speaker-events";

const base = (): SpeakerSoundFrame => ({
  ...emptySpeakerSoundFrame(),
  teamLeader: "club-a",
});

describe("detectSpeakerSoundEvents", () => {
  it("po prvním načtení neřinčí, i když už je lídr, rekord i KONEČNÉ", () => {
    const next: SpeakerSoundFrame = {
      leaders: ["M:1"],
      courseRecords: ["1:M"],
      personalRecords: ["2"],
      teamLeader: "club-a",
      finals: ["M:1", "M:done"],
    };
    assert.deepEqual(detectSpeakerSoundEvents(null, next, 0), []);
  });

  it("při reconnectu (mezera delší než minuta) neřinčí", () => {
    const prev = base();
    const next: SpeakerSoundFrame = {
      ...base(),
      leaders: ["M:7"],
      courseRecords: ["7:M"],
      finals: ["M:7"],
    };
    assert.deepEqual(detectSpeakerSoundEvents(prev, next, SPEAKER_SOUND_GAP_MS + 1), []);
  });

  it("mezera delší než minuta platí jako reconnect", () => {
    const prev = base();
    const next: SpeakerSoundFrame = { ...base(), leaders: ["M:7"] };
    assert.deepEqual(detectSpeakerSoundEvents(prev, next, SPEAKER_SOUND_GAP_MS + 0.001), []);
  });

  it("po krátké mezeře pozná nového lídra kategorie", () => {
    assert.deepEqual(detectSpeakerSoundEvents(base(), { ...base(), leaders: ["M:3"] }, 5_000), [
      "categoryLeader",
    ]);
  });

  it("stejný lídr znovu nehoukne", () => {
    const frame: SpeakerSoundFrame = { ...base(), leaders: ["M:3"] };
    assert.deepEqual(detectSpeakerSoundEvents(frame, frame, 5_000), []);
  });

  it("pozná traťový rekord, osobní rekord, změnu týmu na čele i označení KONEČNÉ", () => {
    const prev: SpeakerSoundFrame = {
      leaders: [],
      courseRecords: ["1:M"],
      personalRecords: [],
      teamLeader: "club-a",
      finals: ["M:1"],
    };
    const next: SpeakerSoundFrame = {
      leaders: [],
      courseRecords: ["1:M", "8:F"],
      personalRecords: ["9"],
      teamLeader: "club-b",
      finals: ["M:1", "F:done"],
    };
    assert.deepEqual(detectSpeakerSoundEvents(prev, next, 1_000), [
      "courseRecord",
      "personalRecord",
      "teamLeader",
      "final",
    ]);
  });

  it("osobní rekord hraje jen když je nově zvýrazněný", () => {
    const withPb: SpeakerSoundFrame = { ...base(), personalRecords: ["4"] };
    assert.deepEqual(detectSpeakerSoundEvents(base(), withPb, 1_000), ["personalRecord"]);
    assert.deepEqual(detectSpeakerSoundEvents(withPb, withPb, 1_000), []);
  });

  it("zmizení týmu z čela není událost; nový tým na čele ano", () => {
    const none = { ...base(), teamLeader: null };
    assert.deepEqual(detectSpeakerSoundEvents(base(), none, 1_000), []);
    assert.deepEqual(detectSpeakerSoundEvents(none, base(), 1_000), ["teamLeader"]);
  });
});

describe("pickSpeakerSound", () => {
  it("z více událostí v jednom kroku vybere jednu, rekord má přednost", () => {
    assert.equal(
      pickSpeakerSound(["final", "categoryLeader", "courseRecord", "teamLeader"]),
      "courseRecord",
    );
    assert.equal(pickSpeakerSound(["final", "personalRecord", "categoryLeader"]), "personalRecord");
    assert.equal(pickSpeakerSound(["final", "teamLeader", "categoryLeader"]), "categoryLeader");
    assert.equal(pickSpeakerSound(["final", "teamLeader"]), "teamLeader");
    assert.equal(pickSpeakerSound(["final"]), "final");
    assert.equal(pickSpeakerSound([]), null);
  });

  it("pořadí priority začíná traťovým rekordem", () => {
    assert.equal(SPEAKER_EVENT_PRIORITY[0], "courseRecord");
  });
});

describe("SPEAKER_SOUND_TONES", () => {
  it("každá událost má jiný program tónů", () => {
    const signatures = SPEAKER_EVENT_PRIORITY.map((kind) =>
      SPEAKER_SOUND_TONES[kind].map((t) => `${t.freq}:${t.start}:${t.dur}`).join("|"),
    );
    assert.equal(new Set(signatures).size, signatures.length);
  });

  it("traťový rekord je výraznější (delší a hlasitější) než ostatní", () => {
    const recordGain = Math.max(...SPEAKER_SOUND_TONES.courseRecord.map((t) => t.gain));
    const recordDur = speakerSoundDuration("courseRecord");
    for (const kind of SPEAKER_EVENT_PRIORITY) {
      if (kind === "courseRecord") continue;
      assert.ok(recordDur > speakerSoundDuration(kind), `${kind} nesmí být delší než rekord`);
      assert.ok(
        recordGain > Math.max(...SPEAKER_SOUND_TONES[kind].map((t) => t.gain)),
        `${kind} nesmí být hlasitější než rekord`,
      );
    }
  });
});
