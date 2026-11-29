/**
 * Události speakerboardu pro zvukové upozornění: čistá logika bez prohlížeče.
 * První snímek a mezera ve spojení (reconnect) nic nespustí – stejně jako lídr a rekord.
 * Když se v jednom kroku sejde víc událostí, volající přehraje jen jednu, rekord má přednost.
 */
export const SPEAKER_SOUND_GAP_MS = 60_000;

export type SpeakerEventKind =
  "courseRecord" | "personalRecord" | "categoryLeader" | "teamLeader" | "final";

export const SPEAKER_EVENT_PRIORITY: readonly SpeakerEventKind[] = [
  "courseRecord",
  "personalRecord",
  "categoryLeader",
  "teamLeader",
  "final",
];

/** Jeden tón v programové sekvenci (časy v sekundách od začátku). */
export type SpeakerTone = {
  freq: number;
  start: number;
  dur: number;
  gain: number;
  type?: "sine" | "square" | "triangle" | "sawtooth";
};

/**
 * Krátké tóny přes Web Audio (bez souborů). Traťový rekord je výraznější
 * (tři tóny, vyšší hlasitost, delší doznění) než ostatní události.
 */
export const SPEAKER_SOUND_TONES: Record<SpeakerEventKind, readonly SpeakerTone[]> = {
  courseRecord: [
    { freq: 523.25, start: 0, dur: 0.18, gain: 0.22, type: "triangle" },
    { freq: 659.25, start: 0.16, dur: 0.18, gain: 0.24, type: "triangle" },
    { freq: 783.99, start: 0.32, dur: 0.42, gain: 0.3, type: "triangle" },
  ],
  personalRecord: [
    { freq: 659.25, start: 0, dur: 0.14, gain: 0.18, type: "sine" },
    { freq: 880, start: 0.15, dur: 0.22, gain: 0.2, type: "sine" },
  ],
  categoryLeader: [
    { freq: 880, start: 0, dur: 0.11, gain: 0.16, type: "sine" },
    { freq: 1174.66, start: 0.14, dur: 0.14, gain: 0.16, type: "sine" },
  ],
  teamLeader: [
    { freq: 392, start: 0, dur: 0.12, gain: 0.16, type: "sine" },
    { freq: 523.25, start: 0.14, dur: 0.2, gain: 0.16, type: "sine" },
  ],
  final: [{ freq: 349.23, start: 0, dur: 0.28, gain: 0.18, type: "sine" }],
};

export type SpeakerSoundFrame = {
  /** Aktivní vizuální upozornění „nový lídr“ (`kategorie:číslo`). */
  leaders: readonly string[];
  /** Aktuálně platné značky traťového rekordu (`číslo:kategorie`). */
  courseRecords: readonly string[];
  /** Zvýrazněné osobní rekordy (čísla). Bez zvýraznění je pole prázdné. */
  personalRecords: readonly string[];
  /** Klub na čele klasifikace, nebo null. */
  teamLeader: string | null;
  /** Konečná pořadí (`kategorie:číslo`) a hotové kategorie (`kategorie:done`). */
  finals: readonly string[];
};

export function emptySpeakerSoundFrame(): SpeakerSoundFrame {
  return {
    leaders: [],
    courseRecords: [],
    personalRecords: [],
    teamLeader: null,
    finals: [],
  };
}

function appeared(prev: readonly string[], next: readonly string[]): boolean {
  const known = new Set(prev);
  return next.some((item) => !known.has(item));
}

/**
 * Nové události mezi dvěma snímky. `prev == null` = první načtení (bez zvuku).
 * `gapMs` nad `SPEAKER_SOUND_GAP_MS` = reconnect (bez zvuku, jen nový výchozí stav).
 */
export function detectSpeakerSoundEvents(
  prev: SpeakerSoundFrame | null,
  next: SpeakerSoundFrame,
  gapMs: number,
  maxGapMs = SPEAKER_SOUND_GAP_MS,
): SpeakerEventKind[] {
  if (prev == null || gapMs > maxGapMs) return [];
  const kinds: SpeakerEventKind[] = [];
  if (appeared(prev.courseRecords, next.courseRecords)) kinds.push("courseRecord");
  if (appeared(prev.personalRecords, next.personalRecords)) kinds.push("personalRecord");
  if (appeared(prev.leaders, next.leaders)) kinds.push("categoryLeader");
  if (next.teamLeader != null && next.teamLeader !== prev.teamLeader) kinds.push("teamLeader");
  if (appeared(prev.finals, next.finals)) kinds.push("final");
  return kinds;
}

/** Z událostí v jednom kroku vybere jednu k přehrání; traťový rekord má přednost. */
export function pickSpeakerSound(kinds: readonly SpeakerEventKind[]): SpeakerEventKind | null {
  for (const kind of SPEAKER_EVENT_PRIORITY) {
    if (kinds.includes(kind)) return kind;
  }
  return null;
}

export function speakerSoundDuration(kind: SpeakerEventKind): number {
  const tones = SPEAKER_SOUND_TONES[kind];
  return tones.reduce((max, tone) => Math.max(max, tone.start + tone.dur), 0);
}
