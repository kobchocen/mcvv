import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  defaultLivePrintSettings,
  liveEscPos,
  livePrintBaseline,
  livePrintBibDeleteLine,
  livePrintBibLine,
  livePrintBibRows,
  livePrintBibSignature,
  livePrintBibsPending,
  livePrintHeaderLines,
  livePrintPending,
  parseLivePrintSettings,
  LIVE_PRINT_BIB_GRACE_MS,
  LIVE_PRINT_FIX_LABEL,
  type LivePrintBibRow,
  type LivePrintJob,
  type LivePrintRecord,
} from "./live-print-core";
import { LivePrintError, LivePrintRunner, type LivePrintConnection } from "./live-print-runner";
import {
  connectBluetooth,
  connectSerial,
  connectUsb,
  forgetSerialPort,
  pickSavedSerialPort,
  requestSerialPort,
  serialPortLabel,
} from "./live-printer";

const clock = (ms: number) => `09:00:0${ms}.0`;
const punch = (id: string, at: number, state = "applied"): LivePrintRecord => ({
  id,
  kind: "punch",
  at,
  state,
});
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("live print lines (ESC/POS)", () => {
  it("Stopky print order and time in tenths", () => {
    const jobs = livePrintPending([punch("b", 2), punch("a", 1)], new Set(), clock, 58);
    assert.deepEqual(
      jobs.map((j) => j.lines[0]),
      ["#1    09:00:01.0", "#2    09:00:02.0"],
    );
  });

  it("only what is missing, deletes as a new line, rejected never", () => {
    const records = [punch("a", 1), punch("b", 2, "deleted"), punch("c", 3, "rejected")];
    const jobs = livePrintPending(records, new Set(["rec:a", "rec:b"]), clock, 58);
    assert.deepEqual(
      jobs.map((j) => [j.key, j.lines[0]]),
      [["del:b", "SMAZANO #2 09:00:02.0"]],
    );
  });

  it("switching on does not reprint the history", () => {
    const records = [punch("a", 1), punch("b", 2, "deleted")];
    const printed = new Set(livePrintBaseline(records));
    assert.deepEqual(livePrintPending(records, printed, clock, 58), []);
  });

  it("header: station, operator, year, TEST 9026 during a test, ASCII only", () => {
    const lines = livePrintHeaderLines(
      {
        station: "Cíl – Čísla",
        operator: "Pavel Švadlena",
        year: 9026,
        test: true,
        startedAt: "9:00",
      },
      58,
    );
    assert.ok(lines.includes("TEST 9026 - NEOSTRY"));
    assert.ok(lines.includes("Obsluha: Pavel Svadlena"));
    assert.ok(lines.every((line) => line.length <= 32));
    const live = livePrintHeaderLines(
      { station: "Cíl", operator: "x", year: 2026, test: false, startedAt: "" },
      80,
    );
    assert.ok(live.includes("Rocnik 2026"));
  });

  it("ESC/POS: init + CP852 only on the header, no cut, LF per line, no diacritics", () => {
    const line = liveEscPos(["Smazáno č. 5"]);
    assert.equal(decode(line), "Smazano c. 5\n");
    const head = liveEscPos(["A"], true);
    assert.deepEqual([...head.slice(0, 5)], [0x1b, 0x40, 0x1b, 0x74, 0x12]);
    assert.ok(![...line].includes(0x1d), "no GS V cut");
  });

  it("settings: COM port with 9600 Bd by default, broken storage falls back", () => {
    assert.deepEqual(defaultLivePrintSettings(true), {
      enabled: false,
      transport: "serial",
      baud: 9600,
      width: 58,
    });
    assert.equal(defaultLivePrintSettings(false).transport, "bluetooth");
    assert.equal(parseLivePrintSettings("{nope", true).transport, "serial");
    const saved = parseLivePrintSettings(
      JSON.stringify({ enabled: true, transport: "usb", baud: 115200, width: 80 }),
      true,
    );
    assert.deepEqual(saved, { enabled: true, transport: "usb", baud: 115200, width: 80 });
    assert.equal(parseLivePrintSettings(JSON.stringify({ baud: 1234 }), true).baud, 9600);
  });
});

/** Ruční časovače, ať je test deterministický. */
function timers() {
  const queue: { fn: () => void; ms: number; id: number }[] = [];
  let next = 1;
  return {
    setTimer: (fn: () => void, ms: number) => {
      const id = next++;
      queue.push({ fn, ms, id });
      return id;
    },
    clearTimer: (id: unknown) => {
      const index = queue.findIndex((item) => item.id === id);
      if (index >= 0) queue.splice(index, 1);
    },
    runRetry: () => {
      const index = queue.findIndex((item) => item.ms === 3000);
      if (index < 0) return false;
      const [item] = queue.splice(index, 1);
      item.fn();
      return true;
    },
  };
}

const flush = () => new Promise((resolve) => setTimeout(resolve, 5));

function mockConnection(log: string[], opts: { failAt?: number } = {}) {
  let writes = 0;
  let lost: () => void = () => undefined;
  const connection: LivePrintConnection = {
    label: "mock",
    write: async (bytes) => {
      writes += 1;
      if (opts.failAt === writes) throw new Error("io");
      log.push(decode(bytes).replace(/^\x1b@\x1bt\x12\x1ba\x00/, "[init]"));
    },
    close: async () => undefined,
    onLost: (fn) => {
      lost = fn;
    },
  };
  return { connection, lose: () => lost() };
}

const job = (key: string): LivePrintJob => ({ key, lines: [key] });

const T0 = Date.UTC(2026, 11, 6, 9, 0, 0);
/** HH:MM:SS.d z okamžiku (UTC stačí – test nezávisí na pásmu). */
const tenths = (ms: number) => new Date(ms).toISOString().slice(11, 21);
const row = (patch: Partial<LivePrintBibRow> & { position: number }): LivePrintBibRow => ({
  punchedAt: T0 + 300_000 + patch.position * 4_000,
  bib: 100 + patch.position,
  name: "Jan Novak",
  time: 2712,
  recordId: `r${patch.position}`,
  confirmed: true,
  ...patch,
});
const recordsOf = (...ids: string[]): LivePrintRecord[] =>
  ids.map((id, index) => ({ id, kind: "bib", at: T0 + index * 1000, bib: 1, state: "applied" }));
const NOW = T0 + 3_600_000;

describe("live print lines of the Čísla station", () => {
  it("one row: finish order, finish time of the stopwatch, bib, name, net time", () => {
    const r = row({ position: 1, punchedAt: T0 + 5 * 60_000 + 3400, bib: 123, time: 2712 });
    const line80 = livePrintBibLine(r, tenths, 80);
    assert.equal(line80, "  1 09:05:03.4 123 Jan Novak               45:12");
    assert.equal(line80.length, 48);
    const line58 = livePrintBibLine(r, tenths, 58);
    assert.equal(line58, "  1 09:05:03.4 123 Jan Nov 45:12");
    assert.equal(line58.length, 32);
  });

  it("uses the stopwatch time, never the time the bib was typed", () => {
    const jobs = livePrintBibsPending(
      [{ id: "r1", kind: "bib", at: T0 + 99_000, bib: 5, state: "applied" }],
      [row({ position: 1, punchedAt: T0 + 5000, bib: 5 })],
      new Set(),
      tenths,
      80,
      NOW,
    );
    assert.match(jobs[0]!.lines[0]!, /^ {2}1 09:00:05\.0 {3}5 /);
    assert.doesNotMatch(jobs[0]!.lines[0]!, /09:01:39/);
  });

  it("order comes from the queue (stopwatch), not from the order the bibs were typed", () => {
    // číslo zapsané jako první padlo na 2. klik (přehozené šipkou) → tiskne se podle pořadí ze stopek
    const records = recordsOf("r1", "r2");
    const rows = [row({ position: 2, recordId: "r1" }), row({ position: 1, recordId: "r2" })];
    const jobs = livePrintBibsPending(records, rows, new Set(), tenths, 80, NOW);
    assert.deepEqual(
      jobs.map((j) => [j.key, j.lines[0]!.slice(0, 3)]),
      [
        ["rec:r2", "  1"],
        ["rec:r1", "  2"],
      ],
    );
  });

  it("never wider than the paper and truncates a long name without diacritics", () => {
    const r = row({
      position: 12,
      punchedAt: T0 + 3_600_000 + 61_500,
      bib: 7,
      name: "Přemysl Šťastný-Čermáková Dvořáčková",
      time: 7384,
    });
    for (const width of [58, 80] as const) {
      const line = livePrintBibLine(r, tenths, width);
      assert.equal(line.length, width === 80 ? 48 : 32);
      assert.match(line, /^[\x20-\x7e]+$/);
      assert.ok(line.endsWith("123:04"));
    }
    assert.match(livePrintBibLine(r, tenths, 80), / 7 Premysl Stastny-Cermak 123:04$/);
  });

  it("placeholders: unknown bib, blank bib, no net time", () => {
    const unknown = livePrintBibLine(
      row({ position: 3, bib: 999, name: null, time: null }),
      tenths,
      80,
    );
    assert.equal(unknown.length, 48);
    assert.ok(unknown.endsWith("--:--"));
    assert.match(unknown, / 999 {2,}--:--$/);
    const blank = livePrintBibLine(
      row({ position: 4, bib: null, name: null, time: null }),
      tenths,
      58,
    );
    assert.match(blank, /^ {2}4 \d\d:\d\d:\d\d\.\d {3}\? {2,}--:--$/);
    assert.equal(blank.length, 32);
    const noClock = livePrintBibLine(row({ position: 5, punchedAt: null }), tenths, 80);
    assert.match(noClock, /^ {2}5 --:--:--\.- /);
    assert.equal(noClock.length, 48);
  });

  it("a bib without a stopwatch click waits and does not hold up the others", () => {
    const records = recordsOf("r1", "r2");
    const rows = [row({ position: 1, punchedAt: null }), row({ position: 2 })];
    const jobs = livePrintBibsPending(records, rows, new Set(), tenths, 80, NOW);
    assert.deepEqual(
      jobs.map((j) => j.key),
      ["rec:r2"],
    );
    // klik přišel → vytiskne se se správným pořadím
    const later = [row({ position: 1 }), row({ position: 2 })];
    const after = livePrintBibsPending(records, later, new Set(["rec:r2"]), tenths, 80, NOW);
    assert.deepEqual(
      after.map((j) => j.key),
      ["rec:r1"],
    );
  });

  it("an unconfirmed bib waits for the server, offline it prints after the grace period", () => {
    const rec: LivePrintRecord[] = [{ id: "r1", kind: "bib", at: NOW, bib: 5, state: "pending" }];
    const pending = [row({ position: 1, bib: 5, name: null, time: null, confirmed: false })];
    assert.deepEqual(livePrintBibsPending(rec, pending, new Set(), tenths, 80, NOW + 1000), []);
    const jobs = livePrintBibsPending(
      rec,
      pending,
      new Set(),
      tenths,
      80,
      NOW + LIVE_PRINT_BIB_GRACE_MS,
    );
    assert.equal(jobs.length, 1);
    assert.ok(jobs[0]!.lines[0]!.endsWith("--:--"));
  });

  it("other stations' bibs and rejected records are never printed", () => {
    const records: LivePrintRecord[] = [
      { id: "r1", kind: "bib", at: T0, bib: 1, state: "rejected" },
      { id: "p1", kind: "punch", at: T0, state: "applied" },
    ];
    const rows = [row({ position: 1, recordId: "r1" }), row({ position: 2, recordId: "cizi" })];
    assert.deepEqual(livePrintBibsPending(records, rows, new Set(), tenths, 80, NOW), []);
  });

  it("a changed row (queue shift after a delete) is printed again as OPRAVA, once", () => {
    const records = recordsOf("r1");
    const first = row({ position: 3, bib: 31, time: 2000, recordId: "r1" });
    const j1 = livePrintBibsPending(records, [first], new Set(), tenths, 80, NOW);
    assert.equal(j1[0]!.key, "rec:r1");
    const printed = new Set([j1[0]!.key, ...(j1[0]!.also ?? [])]);
    assert.deepEqual(livePrintBibsPending(records, [first], printed, tenths, 80, NOW), []);
    const moved = row({ position: 2, bib: 31, time: 1990, recordId: "r1" });
    const j2 = livePrintBibsPending(records, [moved], printed, tenths, 80, NOW);
    assert.equal(j2.length, 1);
    assert.equal(j2[0]!.lines[0], LIVE_PRINT_FIX_LABEL);
    assert.match(j2[0]!.lines[1]!, /^ {2}2 /);
    for (const key of [j2[0]!.key, ...(j2[0]!.also ?? [])]) printed.add(key);
    assert.deepEqual(livePrintBibsPending(records, [moved], printed, tenths, 80, NOW), []);
    // návrat na původní řádek se vytiskne znovu (klíč je unikátní)
    const j3 = livePrintBibsPending(records, [first], printed, tenths, 80, NOW);
    assert.equal(j3.length, 1);
    assert.notEqual(j3[0]!.key, j2[0]!.key);
  });

  it("rows printed before this version are not corrected, history is not reprinted", () => {
    const records = recordsOf("r1");
    const printed = new Set(livePrintBaseline(records));
    assert.deepEqual(
      livePrintBibsPending(
        records,
        [row({ position: 1, recordId: "r1" })],
        printed,
        tenths,
        80,
        NOW,
      ),
      [],
    );
  });

  it("delete: only a bib that is already on the paper gets SMAZANO", () => {
    const deleted: LivePrintRecord[] = [
      { id: "r1", kind: "bib", at: T0, bib: 7, state: "deleted" },
      { id: "r2", kind: "bib", at: T0 + 1, bib: 8, state: "deleted" },
    ];
    const jobs = livePrintBibsPending(deleted, [], new Set(["rec:r1"]), tenths, 80, NOW);
    assert.deepEqual(
      jobs.map((j) => [j.key, j.lines[0]]),
      [["del:r1", "SMAZANO c.7"]],
    );
    assert.equal(livePrintBibDeleteLine({ bib: null }, 58), "SMAZANO c.?");
    assert.deepEqual(
      livePrintBibsPending(deleted, [], new Set(["rec:r1", "del:r1"]), tenths, 80, NOW),
      [],
    );
  });

  it("view rows map to print rows (pending bib is unconfirmed, server bib confirmed)", () => {
    const rows = livePrintBibRows([
      {
        position: 1,
        punchedAt: T0,
        bib: 12,
        bibKey: "k1",
        runnerName: "Ada Stara",
        time: 2500,
        pendingBib: null,
      },
      { position: 2, punchedAt: T0 + 1, bib: null, pendingBib: 13, pendingRecordId: "p2" },
      { position: 3, punchedAt: T0 + 2, bib: null, pendingBib: null },
    ]);
    assert.deepEqual(
      rows.map((r) => [r.recordId, r.bib, r.name, r.time, r.confirmed]),
      [
        ["k1", 12, "Ada Stara", 2500, true],
        ["p2", 13, null, null, false],
        [null, null, null, null, false],
      ],
    );
  });

  it("the signature ignores paper width and changes with every printed field", () => {
    const base = row({ position: 1 });
    assert.equal(livePrintBibSignature(base), livePrintBibSignature({ ...base }));
    for (const patch of [
      { position: 2 },
      { bib: 5 },
      { name: "X" },
      { time: 1 },
      { punchedAt: 1 },
    ]) {
      assert.notEqual(livePrintBibSignature({ ...base, ...patch }), livePrintBibSignature(base));
    }
  });
});

describe("live print queue", () => {
  it("prints in order, one at a time, marks printed and keeps the connection", async () => {
    const log: string[] = [];
    const printed: string[] = [];
    let connects = 0;
    const t = timers();
    const runner = new LivePrintRunner({
      connect: async () => {
        connects += 1;
        return mockConnection(log).connection;
      },
      markPrinted: (key) => printed.push(key),
      onStatus: () => undefined,
      ...t,
    });
    await runner.start(true);
    runner.setJobs([job("hdr:1"), job("rec:a"), job("rec:b")]);
    await flush();
    runner.setJobs([job("rec:c")]);
    await flush();
    assert.deepEqual(log, ["[init]hdr:1\n", "rec:a\n", "rec:b\n", "rec:c\n"]);
    assert.deepEqual(printed, ["hdr:1", "rec:a", "rec:b", "rec:c"]);
    assert.equal(connects, 1);
    assert.equal(runner.current.state, "ready");
  });

  it("printer outage: loud error, nothing lost, reconnect without a dialog prints the rest", async () => {
    const log: string[] = [];
    const printed = new Set<string>();
    const prompts: boolean[] = [];
    const statuses: string[] = [];
    const t = timers();
    let attempt = 0;
    const runner = new LivePrintRunner({
      connect: async (prompt) => {
        prompts.push(prompt);
        attempt += 1;
        if (attempt === 2) throw new LivePrintError("serial-open");
        return mockConnection(log, attempt === 1 ? { failAt: 2 } : {}).connection;
      },
      markPrinted: (key) => printed.add(key),
      onStatus: (s) => statuses.push(`${s.state}:${s.error ?? ""}`),
      ...t,
    });
    await runner.start(true);
    runner.setJobs([job("rec:a"), job("rec:b"), job("rec:c")]);
    await flush();
    assert.deepEqual(log, ["rec:a\n"]);
    assert.equal(runner.current.state, "error");
    assert.equal(runner.current.error, "write");
    assert.equal(runner.current.queued, 2);
    // zápisy dál přibývají, zatímco tiskárna nejde
    runner.setJobs([job("rec:b"), job("rec:c"), job("rec:d")]);
    assert.ok(t.runRetry());
    await flush();
    assert.equal(runner.current.error, "serial-open");
    assert.ok(t.runRetry());
    await flush();
    assert.deepEqual(log, ["rec:a\n", "rec:b\n", "rec:c\n", "rec:d\n"]);
    assert.deepEqual(prompts, [true, false, false]);
    assert.ok(statuses.includes("error:write"));
  });

  it("lost device (BT out of range) triggers the warning and a retry", async () => {
    const log: string[] = [];
    const t = timers();
    let handle: ReturnType<typeof mockConnection> | null = null;
    const runner = new LivePrintRunner({
      connect: async () => {
        handle = mockConnection(log);
        return handle.connection;
      },
      markPrinted: () => undefined,
      onStatus: () => undefined,
      ...t,
    });
    await runner.start(true);
    (handle as unknown as ReturnType<typeof mockConnection>).lose();
    await flush();
    assert.equal(runner.current.error, "lost");
    assert.ok(t.runRetry());
    await flush();
    assert.equal(runner.current.state, "ready");
  });

  it("a hanging write times out instead of blocking the queue", async () => {
    const t = timers();
    const runner = new LivePrintRunner({
      connect: async () => ({
        label: "hang",
        write: () => new Promise<void>(() => undefined),
        close: async () => undefined,
        onLost: () => undefined,
      }),
      markPrinted: () => undefined,
      onStatus: () => undefined,
      writeTimeoutMs: 10,
      setTimer: (fn, ms) => (ms === 10 ? setTimeout(fn, ms) : t.setTimer(fn, ms)),
      clearTimer: (id) => (typeof id === "number" ? t.clearTimer(id) : clearTimeout(id as never)),
    });
    await runner.start(true);
    runner.setJobs([job("rec:a")]);
    await new Promise((resolve) => setTimeout(resolve, 40));
    assert.equal(runner.current.error, "timeout");
    await runner.stop();
    assert.equal(runner.current.state, "off");
  });

  it("enqueue returns immediately (the Stopky tap never waits for the printer)", async () => {
    let release: () => void = () => undefined;
    const runner = new LivePrintRunner({
      connect: async () => ({
        label: "slow",
        write: () => new Promise<void>((resolve) => (release = resolve)),
        close: async () => undefined,
        onLost: () => undefined,
      }),
      markPrinted: () => undefined,
      onStatus: () => undefined,
      ...timers(),
    });
    await runner.start(true);
    const started = performance.now();
    runner.setJobs([job("rec:a")]);
    assert.ok(performance.now() - started < 5);
    release();
  });
});

type Listener = (event: { target: unknown }) => void;
function mockSerial(opts: { open?: () => Promise<void>; info?: SerialPortInfo } = {}) {
  const written: Uint8Array[] = [];
  const listeners: Listener[] = [];
  const port = {
    writable: null as WritableStream<Uint8Array> | null,
    getInfo: () => opts.info ?? { bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb" },
    open: async ({ baudRate }: { baudRate: number }) => {
      if (opts.open) await opts.open();
      port.baud = baudRate;
      port.writable = new WritableStream<Uint8Array>({
        write: (chunk) => void written.push(chunk),
      });
    },
    close: async () => {
      port.writable = null;
    },
    forget: async () => {
      port.forgotten = true;
    },
    forgotten: false,
    baud: 0,
  };
  const serial = {
    requests: 0,
    getPorts: async () => [port as unknown as SerialPort],
    requestPort: async () => {
      serial.requests += 1;
      return port as unknown as SerialPort;
    },
    addEventListener: (_: string, fn: Listener) => listeners.push(fn),
    removeEventListener: () => undefined,
  };
  const store = new Map<string, string>();
  const storage = {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => void store.set(key, value),
    removeItem: (key: string) => void store.delete(key),
  };
  return { port, serial, written, listeners, storage };
}

describe("Web Serial (COM port, BT SPP) with a mock", () => {
  it("opens the chosen port at 9600 Bd, writes, remembers it and reconnects without a dialog", async () => {
    const m = mockSerial();
    const nav = { serial: m.serial as unknown as Serial };
    const first = await connectSerial(nav, 9600, true, m.storage);
    assert.equal(m.port.baud, 9600);
    await first.write(liveEscPos(["#1 09:00:00.0"]));
    assert.equal(decode(m.written[0]), "#1 09:00:00.0\n");
    await first.close();
    const again = await connectSerial(nav, 115200, false, m.storage);
    assert.equal(m.serial.requests, 1, "getPorts, no second dialog");
    assert.equal(m.port.baud, 115200);
    await again.close();
  });

  it("specific errors: unsupported, cancelled dialog, busy port, nothing saved", async () => {
    await assert.rejects(connectSerial({}, 9600, true, null), { code: "serial-unsupported" });
    const cancelled = mockSerial();
    cancelled.serial.requestPort = async () => {
      throw Object.assign(new Error("x"), { name: "NotFoundError" });
    };
    await assert.rejects(
      connectSerial({ serial: cancelled.serial as unknown as Serial }, 9600, true, null),
      { code: "serial-cancelled" },
    );
    const blocked = mockSerial();
    blocked.serial.requestPort = async () => {
      throw Object.assign(new Error("policy"), { name: "SecurityError" });
    };
    await assert.rejects(requestSerialPort({ serial: blocked.serial as unknown as Serial }), {
      code: "serial-blocked",
    });
    blocked.serial.requestPort = async () => {
      throw Object.assign(new Error("policy"), { name: "NotAllowedError" });
    };
    await assert.rejects(requestSerialPort({ serial: blocked.serial as unknown as Serial }), {
      code: "serial-blocked",
    });
    const busy = mockSerial({
      open: async () => {
        throw Object.assign(new Error("x"), { name: "NetworkError" });
      },
    });
    await assert.rejects(
      connectSerial({ serial: busy.serial as unknown as Serial }, 9600, true, null),
      { code: "serial-open" },
    );
    const none = mockSerial();
    none.serial.getPorts = async () => [];
    await assert.rejects(
      connectSerial({ serial: none.serial as unknown as Serial }, 9600, false, null),
      { code: "no-saved-device" },
    );
  });

  it("disconnect event of the port reports the outage", async () => {
    const m = mockSerial();
    const connection = await connectSerial(
      { serial: m.serial as unknown as Serial },
      9600,
      true,
      null,
    );
    let lost = 0;
    connection.onLost(() => (lost += 1));
    m.listeners.forEach((fn) => fn({ target: {} }));
    assert.equal(lost, 0, "another port");
    m.listeners.forEach((fn) => fn({ target: m.port }));
    assert.equal(lost, 1);
  });

  it("picks the remembered port among several granted ones (COM5 in, COM6 out)", () => {
    const port = (id: string) =>
      ({ getInfo: () => ({ bluetoothServiceClassId: id }) }) as unknown as SerialPort;
    const a = port("a");
    const b = port("b");
    assert.equal(pickSavedSerialPort([a, b], { bluetoothServiceClassId: "b" }), b);
    assert.equal(pickSavedSerialPort([a], null), a);
    assert.equal(pickSavedSerialPort([a, b], null), null);
  });

  it("labels USB and Bluetooth ports; empty getInfo() has no number (Chrome hides COM)", () => {
    assert.equal(serialPortLabel({ usbVendorId: 0x0483, usbProductId: 0x5740 }), "USB 0483:5740");
    assert.equal(
      serialPortLabel({ bluetoothServiceClassId: "00001101-0000-1000-8000-00805f9b34fb" }),
      "Bluetooth SPP (00001101-0000-1000-8000-00805f9b34fb)",
    );
    assert.equal(serialPortLabel({}), null);
    assert.equal(serialPortLabel(null), null);
  });

  it("requestSerialPort always opens the picker, even when a port is already granted", async () => {
    const m = mockSerial();
    const nav = { serial: m.serial as unknown as Serial };
    await requestSerialPort(nav);
    await requestSerialPort(nav);
    assert.equal(m.serial.requests, 2);
  });

  it("uses a pre-selected port without a second picker or getPorts", async () => {
    const m = mockSerial();
    m.serial.getPorts = async () => {
      throw new Error("getPorts must not run when the port was already chosen");
    };
    const nav = { serial: m.serial as unknown as Serial };
    const chosen = (await m.serial.requestPort()) as unknown as SerialPort;
    const connection = await connectSerial(nav, 9600, false, m.storage, chosen);
    assert.equal(m.port.baud, 9600);
    assert.equal(m.serial.requests, 1);
    await connection.close();
  });

  it("forget closes the port, drops the permission and the saved info", async () => {
    const m = mockSerial();
    const nav = { serial: m.serial as unknown as Serial };
    const connection = await connectSerial(nav, 9600, true, m.storage);
    await connection.close();
    assert.ok(m.storage.getItem("mcvv.finishPrint.serialPort"));
    await forgetSerialPort(m.port as unknown as SerialPort, m.storage);
    assert.equal(m.port.forgotten, true);
    assert.equal(m.storage.getItem("mcvv.finishPrint.serialPort"), null);
  });
});

describe("Web Bluetooth and WebUSB request access", () => {
  it("maps cancelled, SecurityError/NotAllowedError and missing APIs", async () => {
    await assert.rejects(connectBluetooth({}, true), { code: "bluetooth-unsupported" });
    await assert.rejects(connectUsb({}, true), { code: "usb-unsupported" });

    const fail = (name: string) => async () => {
      throw Object.assign(new Error("policy"), { name });
    };
    const bluetooth = { requestDevice: fail("NotFoundError") };
    await assert.rejects(connectBluetooth({ bluetooth: bluetooth as unknown as Bluetooth }, true), {
      code: "bluetooth-cancelled",
    });
    bluetooth.requestDevice = fail("SecurityError");
    await assert.rejects(connectBluetooth({ bluetooth: bluetooth as unknown as Bluetooth }, true), {
      code: "bluetooth-blocked",
    });
    bluetooth.requestDevice = fail("NotAllowedError");
    await assert.rejects(connectBluetooth({ bluetooth: bluetooth as unknown as Bluetooth }, true), {
      code: "bluetooth-blocked",
    });

    const usb = { requestDevice: fail("NotFoundError") };
    await assert.rejects(connectUsb({ usb: usb as unknown as USB }, true), {
      code: "usb-cancelled",
    });
    usb.requestDevice = fail("SecurityError");
    await assert.rejects(connectUsb({ usb: usb as unknown as USB }, true), { code: "usb-blocked" });
    usb.requestDevice = fail("NotAllowedError");
    await assert.rejects(connectUsb({ usb: usb as unknown as USB }, true), { code: "usb-blocked" });
  });
});

describe("live print text is printable ASCII", () => {
  it("station label with a middle dot and dashes never sends UTF-8 bytes", async () => {
    const { livePrintAscii } = await import("./live-print-core");
    assert.equal(livePrintAscii("Cíl 9026 · Čísla – „ok“ 2×"), 'Cil 9026 - Cisla - "ok" 2x');
    assert.equal(livePrintAscii("ł€"), "??");
    const bytes = liveEscPos(["Cíl 9026 · Stopky"], true);
    assert.ok([...bytes.slice(8)].every((b) => b === 0x0a || (b >= 0x20 && b <= 0x7e)));
  });
});
