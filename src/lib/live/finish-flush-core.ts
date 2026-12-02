import { isTestEndedError } from "@/lib/testmode/write-blocked-core";

/**
 * Vyhodnocení neúspěšné odpovědi `/api/live/finish` při odesílání fronty.
 * 422 `test_ended` = test skončil (frontu nechat, zastavit auto-retry).
 * ostatní 422 (včetně `race_day_only`) = dávku odmítnout, ať se v den závodu neodešle.
 */
export type FinishFlushFailure =
  | { action: "reject"; note: "race_day_only" }
  | { action: "pause"; problem: "test_ended" }
  | { action: "retry"; problem: "login" | "forbidden" | null; online: boolean };

export function decideFinishFlushFailure(status: number, body: unknown): FinishFlushFailure {
  if (status === 422) {
    return isTestEndedError(body)
      ? { action: "pause", problem: "test_ended" }
      : { action: "reject", note: "race_day_only" };
  }
  return {
    action: "retry",
    problem: status === 401 ? "login" : status === 403 ? "forbidden" : null,
    online: status < 500 && status !== 429,
  };
}
