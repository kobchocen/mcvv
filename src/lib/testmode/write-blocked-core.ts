/**
 * Chyba zablokovaného zápisu v testovacím režimu (typicky skončený test, T+3h).
 * Čistá logika bez Node API – sdílí ji server i klienti terénních obrazovek.
 */

export const TEST_ENDED_ERROR = "test_ended" as const;

export const TEST_ENDED_MESSAGE =
  "Testovací režim skončil, zápis se neuložil. V administraci test prodloužte nebo znovu spusťte.";

export type TestEndedPayload = { error: typeof TEST_ENDED_ERROR; message: string };

export function testEndedPayload(): TestEndedPayload {
  return { error: TEST_ENDED_ERROR, message: TEST_ENDED_MESSAGE };
}

/** Tělo odpovědi 422, když test skončil (ne výpadek sítě). */
export function isTestEndedError(body: unknown): boolean {
  return (
    typeof body === "object" &&
    body !== null &&
    "error" in body &&
    (body as { error: unknown }).error === TEST_ENDED_ERROR
  );
}
