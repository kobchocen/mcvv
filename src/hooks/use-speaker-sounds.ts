"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

import {
  detectSpeakerSoundEvents,
  pickSpeakerSound,
  speakerSoundDuration,
  SPEAKER_SOUND_TONES,
  type SpeakerEventKind,
  type SpeakerSoundFrame,
} from "@/lib/live/speaker-events";

export const SPEAKER_SOUND_STORAGE_KEY = "mcvv.speaker.sound";

type AudioCtx = AudioContext;

function readStored(): boolean {
  try {
    return window.localStorage.getItem(SPEAKER_SOUND_STORAGE_KEY) === "on";
  } catch {
    return false;
  }
}

function writeStored(on: boolean) {
  try {
    window.localStorage.setItem(SPEAKER_SOUND_STORAGE_KEY, on ? "on" : "off");
  } catch {
    // soukromý režim – stav zůstane jen v paměti relace
  }
}

function subscribe(onStoreChange: () => void) {
  window.addEventListener("storage", onStoreChange);
  return () => window.removeEventListener("storage", onStoreChange);
}

function playTones(ctx: AudioCtx, kind: SpeakerEventKind) {
  const now = ctx.currentTime + 0.02;
  for (const tone of SPEAKER_SOUND_TONES[kind]) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = tone.type ?? "sine";
    osc.frequency.value = tone.freq;
    const at = now + tone.start;
    const end = at + tone.dur;
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(Math.max(tone.gain, 0.001), at + 0.012);
    gain.gain.setValueAtTime(Math.max(tone.gain, 0.001), Math.max(at + 0.012, end - 0.04));
    gain.gain.exponentialRampToValueAtTime(0.0001, end);
    osc.connect(gain).connect(ctx.destination);
    osc.start(at);
    osc.stop(end + 0.02);
  }
}

/**
 * Zvuky speakerboardu: zapínají se klikem (autoplay), stav je v localStorage.
 * V jednom kroku přehraje nejvýš jednu sekvenci (rekord má přednost), během přehrávání
 * další nespustí. První snímek a reconnect řeší `detectSpeakerSoundEvents`.
 */
export function useSpeakerSounds(frame: SpeakerSoundFrame, nowMs: number) {
  const stored = useSyncExternalStore(subscribe, readStored, () => false);
  const [override, setOverride] = useState<boolean | null>(null);
  const enabled = override ?? stored;
  const ctxRef = useRef<AudioCtx | null>(null);
  const prevRef = useRef<{ frame: SpeakerSoundFrame; at: number } | null>(null);
  const playingUntilRef = useRef(0);

  const ensureCtx = useCallback(() => {
    if (typeof window === "undefined") return null;
    if (!ctxRef.current) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctxRef.current = new Ctor();
    }
    if (ctxRef.current.state === "suspended") void ctxRef.current.resume();
    return ctxRef.current;
  }, []);

  const setSoundEnabled = useCallback(
    (on: boolean) => {
      writeStored(on);
      setOverride(on);
      if (on) ensureCtx();
    },
    [ensureCtx],
  );

  useEffect(() => {
    const prev = prevRef.current;
    const kinds = detectSpeakerSoundEvents(prev?.frame ?? null, frame, prev ? nowMs - prev.at : 0);
    prevRef.current = { frame, at: nowMs };
    if (!enabled) return;
    const kind = pickSpeakerSound(kinds);
    if (!kind) return;
    if (nowMs < playingUntilRef.current) return;
    const ctx = ensureCtx();
    if (!ctx) return;
    playTones(ctx, kind);
    playingUntilRef.current = nowMs + speakerSoundDuration(kind) * 1000 + 40;
  }, [enabled, ensureCtx, frame, nowMs]);

  return { soundEnabled: enabled, setSoundEnabled };
}
