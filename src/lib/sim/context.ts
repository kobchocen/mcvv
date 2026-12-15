import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Kontext zpětné simulace: všechno, co v něm běží (načtení dat ročníku, sestavení snímků),
 * smí z databáze jen číst. Zápisová brána v `db/client.ts` v něm odmítne každý zápis do
 * jakékoli tabulky včetně auditu a fronty pošty; blok pošty (`mail/test-block.ts`) nepustí
 * ani přímé odeslání.
 */
export type SimContext = { year: number };

declare global {
  var mcvvSimContext: AsyncLocalStorage<SimContext> | undefined;
}

// Jedna instance pro všechny kopie modulu (Next.js může modul načíst víckrát).
const storage = (globalThis.mcvvSimContext ??= new AsyncLocalStorage<SimContext>());

export function currentSimContext(): SimContext | null {
  return storage.getStore() ?? null;
}

export function runInSimContext<T>(ctx: SimContext, fn: () => T): T {
  return storage.run(ctx, fn);
}

/** Zbytek aktuálního požadavku poběží v kontextu simulace (volat až po ověření přístupu). */
export function enterSimContext(ctx: SimContext): void {
  storage.enterWith(ctx);
}

export class SimWriteBlockedError extends Error {
  constructor(
    readonly model: string | null,
    readonly operation: string,
  ) {
    super("Simulace: zápis zablokován (" + (model ?? "raw") + "." + operation + ")");
    this.name = "SimWriteBlockedError";
  }
}
