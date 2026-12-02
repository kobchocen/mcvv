/**
 * Fronta průběžného tisku: drží otevřené spojení s tiskárnou, tiskne úlohy jednu po druhé
 * (nic se neztratí ani nepřehodí) a při výpadku se sama zkouší znovu připojit bez dialogu
 * a dotiskne, co chybí. Bez DOM – spojení a časovače se předávají (testy s mockem).
 */
import { liveEscPos, type LivePrintJob } from "@/lib/print/live-print-core";

export interface LivePrintConnection {
  /** Popis zařízení pro obsluhu (např. „COM port 9600 Bd“). */
  label: string;
  write(bytes: Uint8Array): Promise<void>;
  close(): Promise<void>;
  /** Zavolá se, když zařízení zmizí (vypnutá tiskárna, odpojený kabel, BT mimo dosah). */
  onLost(callback: () => void): void;
}

export type LivePrintErrorCode =
  | "serial-unsupported"
  | "serial-cancelled"
  | "serial-blocked"
  | "serial-open"
  | "serial-closed"
  | "bluetooth-unsupported"
  | "bluetooth-cancelled"
  | "bluetooth-blocked"
  | "bluetooth-connect"
  | "bluetooth-characteristic"
  | "usb-unsupported"
  | "usb-cancelled"
  | "usb-blocked"
  | "usb-open"
  | "usb-interface"
  | "usb-endpoint"
  | "no-saved-device"
  | "timeout"
  | "write"
  | "lost";

export class LivePrintError extends Error {
  constructor(readonly code: LivePrintErrorCode) {
    super(code);
    this.name = "LivePrintError";
  }
}

export function livePrintErrorCode(cause: unknown): LivePrintErrorCode {
  if (cause instanceof LivePrintError) return cause.code;
  return "write";
}

export type LivePrintStatus = {
  state: "off" | "connecting" | "ready" | "printing" | "error";
  error: LivePrintErrorCode | null;
  /** Kolik řádků čeká na tisk. */
  queued: number;
  label: string | null;
};

export type LivePrintRunnerOptions = {
  /** `prompt` = smí ukázat výběr zařízení (jen po kliku obsluhy). */
  connect: (prompt: boolean) => Promise<LivePrintConnection>;
  markPrinted: (key: string) => void;
  onStatus: (status: LivePrintStatus) => void;
  /** Odstup automatického opětovného připojení po výpadku. */
  retryMs?: number;
  /** Strop jednoho zápisu – BT SPP při vypnuté tiskárně jinak visí. */
  writeTimeoutMs?: number;
  setTimer?: (fn: () => void, ms: number) => unknown;
  clearTimer?: (id: unknown) => void;
};

export class LivePrintRunner {
  private connection: LivePrintConnection | null = null;
  private jobs: LivePrintJob[] = [];
  private pumping = false;
  private enabled = false;
  private retryTimer: unknown = null;
  private status: LivePrintStatus = { state: "off", error: null, queued: 0, label: null };
  private readonly opts: Required<LivePrintRunnerOptions>;

  constructor(options: LivePrintRunnerOptions) {
    this.opts = {
      retryMs: 3000,
      writeTimeoutMs: 5000,
      setTimer: (fn, ms) => setTimeout(fn, ms),
      clearTimer: (id) => clearTimeout(id as ReturnType<typeof setTimeout>),
      ...options,
    };
  }

  get current(): LivePrintStatus {
    return this.status;
  }

  private emit(patch: Partial<LivePrintStatus>) {
    this.status = { ...this.status, ...patch, queued: this.jobs.length };
    this.opts.onStatus(this.status);
  }

  /** Úlohy, které ještě nejsou vytištěné (odvozené z fronty stanice), v pořadí tisku. */
  setJobs(jobs: LivePrintJob[]) {
    this.jobs = jobs.slice();
    this.emit({});
    this.schedulePump();
  }

  /** Zapnout průběžný tisk; `prompt` = obsluha klikla na Připojit (smí se otevřít dialog). */
  async start(prompt: boolean): Promise<void> {
    this.enabled = true;
    await this.ensureConnection(prompt);
  }

  /**
   * Chyba z click handleru (requestPort zakázaný / zrušený). Bez automatického
   * znovupřipojení – na to musí kliknout obsluha.
   */
  reportError(code: LivePrintErrorCode) {
    this.enabled = true;
    if (this.retryTimer !== null) this.opts.clearTimer(this.retryTimer);
    this.retryTimer = null;
    this.emit({ state: "error", error: code, label: null });
  }

  async stop(): Promise<void> {
    this.enabled = false;
    if (this.retryTimer !== null) this.opts.clearTimer(this.retryTimer);
    this.retryTimer = null;
    const connection = this.connection;
    this.connection = null;
    this.emit({ state: "off", error: null, label: null });
    if (connection) await connection.close().catch(() => undefined);
  }

  private async ensureConnection(prompt: boolean): Promise<boolean> {
    if (this.connection) return true;
    this.emit({ state: "connecting", error: null });
    try {
      const connection = await this.opts.connect(prompt);
      if (!this.enabled) {
        await connection.close().catch(() => undefined);
        return false;
      }
      this.connection = connection;
      connection.onLost(() => {
        if (this.connection === connection) void this.fail(new LivePrintError("lost"));
      });
      this.emit({ state: "ready", error: null, label: connection.label });
      this.schedulePump();
      return true;
    } catch (cause) {
      this.emit({ state: "error", error: livePrintErrorCode(cause) });
      // zrušený dialog / nepodporovaný prohlížeč: čekat na obsluhu, neopakovat do kola
      const code = livePrintErrorCode(cause);
      if (!code.endsWith("-cancelled") && !code.endsWith("-unsupported")) this.scheduleRetry();
      return false;
    }
  }

  private scheduleRetry() {
    if (!this.enabled || this.retryTimer !== null) return;
    this.retryTimer = this.opts.setTimer(() => {
      this.retryTimer = null;
      if (this.enabled && !this.connection) void this.ensureConnection(false);
    }, this.opts.retryMs);
  }

  private async fail(cause: unknown) {
    const connection = this.connection;
    this.connection = null;
    if (connection) await connection.close().catch(() => undefined);
    this.emit({ state: "error", error: livePrintErrorCode(cause), label: null });
    this.scheduleRetry();
  }

  private schedulePump() {
    // asynchronně – klik na Stopkách nečeká na tiskárnu
    void Promise.resolve().then(() => this.pump());
  }

  private async pump() {
    if (this.pumping || !this.enabled) return;
    this.pumping = true;
    try {
      while (this.enabled && this.connection && this.jobs.length > 0) {
        const job = this.jobs[0];
        const connection = this.connection;
        this.emit({ state: "printing" });
        try {
          await this.withTimeout(
            connection.write(liveEscPos(job.lines, job.key.startsWith("hdr:"))),
          );
        } catch (cause) {
          await this.fail(cause);
          return;
        }
        // úloha mohla mezitím ze seznamu zmizet (setJobs) – mazat jen tu vytištěnou
        this.opts.markPrinted(job.key);
        for (const key of job.also ?? []) this.opts.markPrinted(key);
        this.jobs = this.jobs.filter((item) => item.key !== job.key);
      }
      if (this.connection) this.emit({ state: "ready", error: null });
    } finally {
      this.pumping = false;
    }
  }

  private withTimeout(work: Promise<void>): Promise<void> {
    return new Promise((resolve, reject) => {
      const id = this.opts.setTimer(
        () => reject(new LivePrintError("timeout")),
        this.opts.writeTimeoutMs,
      );
      work.then(
        () => {
          this.opts.clearTimer(id);
          resolve();
        },
        (cause) => {
          this.opts.clearTimer(id);
          reject(cause instanceof LivePrintError ? cause : new LivePrintError("write"));
        },
      );
    });
  }
}
