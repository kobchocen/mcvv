import assert from "node:assert/strict";
import { test } from "node:test";

import type { BuildInfo } from "@/lib/build-info";

import {
  canAutoReload,
  decideLiveReload,
  isEditingDraftInput,
  isLiveBuildGuardEnabled,
  isNewDeploy,
  isUsableBuildIdentity,
  parseBuildInfo,
  readReloadMemory,
  serverIdentityFromResponse,
  reloadTargetKey,
  writeReloadMemory,
  type ReloadMemory,
} from "./build-guard";

const client: BuildInfo = { version: "1.23.0", buildNumber: "41", revision: "abc1234" };
const newer: BuildInfo = { version: "1.23.0", buildNumber: "42", revision: "def5678" };

function memory(overrides: Partial<ReloadMemory> = {}): ReloadMemory {
  return { revision: newer.revision, buildNumber: newer.buildNumber, at: 1_000, ...overrides };
}

test("parseBuildInfo reads version, buildNumber and revision and rejects junk", () => {
  assert.deepEqual(
    parseBuildInfo({ version: "1.23.0", buildNumber: "42", revision: "def5678" }),
    newer,
  );
  assert.deepEqual(parseBuildInfo({ version: "1.23.0", buildNumber: 42, revision: "x" }), {
    version: "1.23.0",
    buildNumber: "",
    revision: "x",
  });
  assert.equal(parseBuildInfo(null), null);
  assert.equal(parseBuildInfo("1.23.0"), null);
  assert.equal(parseBuildInfo({}), null);
});

test("isUsableBuildIdentity rejects empty, dev and local revisions", () => {
  assert.equal(isUsableBuildIdentity(client), true);
  assert.equal(
    isUsableBuildIdentity({ version: "1.0.0", buildNumber: "0", revision: "local" }),
    false,
  );
  assert.equal(
    isUsableBuildIdentity({ version: "1.0.0", buildNumber: "0", revision: "dev" }),
    false,
  );
  assert.equal(
    isUsableBuildIdentity({ version: "1.0.0", buildNumber: "0", revision: "DEV" }),
    false,
  );
  assert.equal(isUsableBuildIdentity({ version: "1.0.0", buildNumber: "0", revision: "" }), false);
  assert.equal(
    isUsableBuildIdentity({ version: "1.0.0", buildNumber: "0", revision: "  " }),
    false,
  );
});

test("isLiveBuildGuardEnabled is off in development and for unstamped builds", () => {
  assert.equal(isLiveBuildGuardEnabled(client, "production"), true);
  assert.equal(isLiveBuildGuardEnabled(client, "development"), false);
  assert.equal(isLiveBuildGuardEnabled(client, "test"), false);
  assert.equal(
    isLiveBuildGuardEnabled(
      { version: "1.22.1", buildNumber: "0", revision: "local" },
      "production",
    ),
    false,
  );
});

test("isNewDeploy detects a different revision or build and ignores a dev server payload", () => {
  assert.equal(isNewDeploy(client, newer), true);
  assert.equal(isNewDeploy(client, { ...client, buildNumber: "42" }), true);
  assert.equal(isNewDeploy(client, { ...client, revision: "ffffaaa" }), true);
  assert.equal(isNewDeploy(client, client), false);
  assert.equal(
    isNewDeploy(client, { version: "1.99.0", buildNumber: "99", revision: "local" }),
    false,
  );
  assert.equal(isNewDeploy(client, { version: "", buildNumber: "", revision: "" }), false);
});

test("decideLiveReload reloads when the queue is empty and the user is not typing", () => {
  assert.equal(
    decideLiveReload({
      nodeEnv: "production",
      client,
      server: newer,
      hasPendingQueue: false,
      isTyping: false,
      memory: null,
      now: 10_000,
    }),
    "reload",
  );
});

test("decideLiveReload shows a banner while the offline queue has pending items", () => {
  assert.equal(
    decideLiveReload({
      nodeEnv: "production",
      client,
      server: newer,
      hasPendingQueue: true,
      isTyping: false,
      memory: null,
      now: 10_000,
    }),
    "banner",
  );
});

test("decideLiveReload shows a banner while a draft is being typed in an input", () => {
  assert.equal(
    decideLiveReload({
      nodeEnv: "production",
      client,
      server: newer,
      hasPendingQueue: false,
      isTyping: true,
      memory: null,
      now: 10_000,
    }),
    "banner",
  );
});

test("decideLiveReload reloads once the queue is empty and typing has stopped", () => {
  const pending = decideLiveReload({
    nodeEnv: "production",
    client,
    server: newer,
    hasPendingQueue: true,
    isTyping: false,
    memory: null,
    now: 10_000,
  });
  assert.equal(pending, "banner");
  assert.equal(
    decideLiveReload({
      nodeEnv: "production",
      client,
      server: newer,
      hasPendingQueue: false,
      isTyping: false,
      memory: null,
      now: 11_000,
    }),
    "reload",
  );
});

test("decideLiveReload blocks a reload loop for the same target in sessionStorage", () => {
  assert.equal(canAutoReload(memory(), newer, 200_000), false);
  assert.equal(
    decideLiveReload({
      nodeEnv: "production",
      client,
      server: newer,
      hasPendingQueue: false,
      isTyping: false,
      memory: memory({ at: 1_000 }),
      now: 200_000,
    }),
    "bannerStuck",
  );
});

test("canAutoReload also enforces a two-minute cooldown between different targets", () => {
  const previous = memory({ revision: "oldold", buildNumber: "40", at: 10_000 });
  assert.equal(canAutoReload(previous, newer, 10_000 + 119_999), false);
  assert.equal(canAutoReload(previous, newer, 10_000 + 120_000), true);
});

test("sessionStorage memory survives a round-trip and rejects garbage", () => {
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
  writeReloadMemory(storage, memory({ at: 55 }));
  assert.deepEqual(readReloadMemory(storage), memory({ at: 55 }));
  assert.equal(reloadTargetKey(newer), "def5678:42");
  store.set("mcvv:live-build-reload", "{not-json");
  assert.equal(readReloadMemory(storage), null);
  store.set("mcvv:live-build-reload", JSON.stringify({ revision: "x" }));
  assert.equal(readReloadMemory(storage), null);
});

test("decideLiveReload stays idle when the version matches or the environment is dev", () => {
  assert.equal(
    decideLiveReload({
      nodeEnv: "production",
      client,
      server: client,
      hasPendingQueue: false,
      isTyping: false,
      memory: null,
      now: 10_000,
    }),
    "none",
  );
  assert.equal(
    decideLiveReload({
      nodeEnv: "development",
      client,
      server: newer,
      hasPendingQueue: false,
      isTyping: false,
      memory: null,
      now: 10_000,
    }),
    "none",
  );
});

test("isEditingDraftInput is true only for a text field with unsent text", () => {
  assert.equal(isEditingDraftInput({ tagName: "INPUT", type: "text", value: "41" }), true);
  assert.equal(isEditingDraftInput({ tagName: "TEXTAREA", value: "poznámka" }), true);
  assert.equal(isEditingDraftInput({ tagName: "INPUT", type: "text", value: "  " }), false);
  assert.equal(isEditingDraftInput({ tagName: "INPUT", type: "checkbox", value: "on" }), false);
  assert.equal(isEditingDraftInput({ tagName: "BUTTON", value: "ok" }), false);
  assert.equal(isEditingDraftInput(null), false);
});

test("a failed or unreadable /api/version response is ignored (no deploy detection)", () => {
  assert.equal(
    serverIdentityFromResponse(false, { version: "9", buildNumber: "9", revision: "zzz" }),
    null,
  );
  assert.equal(serverIdentityFromResponse(true, null), null);
  assert.equal(serverIdentityFromResponse(true, "<html>offline</html>"), null);
  assert.deepEqual(
    serverIdentityFromResponse(true, { version: "1.23.0", buildNumber: "42", revision: "def5678" }),
    newer,
  );
});
