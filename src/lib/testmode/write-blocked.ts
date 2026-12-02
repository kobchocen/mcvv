import { TestWriteBlockedError } from "./context";
import { testEndedPayload, type TestEndedPayload } from "./write-blocked-core";

/**
 * Mapuje zablokovaný zápis v testovacím režimu na payload 422 (`test_ended`).
 * Ostatní chyby vrací `null` – volající je může nechat jako 500.
 */
export function testWriteBlockedPayload(error: unknown): TestEndedPayload | null {
  return error instanceof TestWriteBlockedError ? testEndedPayload() : null;
}
