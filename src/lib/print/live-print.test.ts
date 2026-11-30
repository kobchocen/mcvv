import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  defaultLivePrintSettings,
  liveEscPos,
  livePrintBaseline,
  livePrintHeaderLines,
  livePrintPending,
  parseLivePrintSettings,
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
const bib = (id: string, at: number, n: number, state = "applied"): LivePrintRecord => ({
  id,
  kind: "bib",
  at,
  bib: n,
  state,
});
const decode = (bytes: Uint8Array) => new TextDecoder().decode(bytes);

describe("live print lines (ESC/POS)", () => {
  it("Stopky print order and time in tenths, Čísla the bib and time", () => {
    const jobs = livePrintPending([punch("b", 2), punch("a", 1)], new Set(), clock, 58);
    assert.deepEqual(
      jobs.map((j) => j.lines[0]),
      ["#1    09:00:01.0", "#2    09:00:02.0"],
    );
    const bibs = livePrintPending([bib("x", 3, 123)], new Set(), clock, 58);
    assert.equal(bibs[0].lines[0], "123  09:00:03.0  (#1)");
  });

  it("only what is missing, deletes as a new line, rejected never", () => {
    const records = [punch("a", 1), punch("b", 2, "deleted"), punch("c", 3, "rejected")];
    const jobs = livePrintPending(records, new Set(["rec:a", "rec:b"]), clock, 58);
    assert.deepEqual(
      jobs.map((j) => [j.key, j.lines[0]]),
      [["del:b", "SMAZANO #2 09:00:02.0"]],
    );
    const del = livePrintPending([bib("x", 1, 7, "deleted")], new Set(["rec:x"]), clock, 58);
    assert.equal(del[0].lines[0], "SMAZANO c.7 (#1) 09:00:01.0");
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
