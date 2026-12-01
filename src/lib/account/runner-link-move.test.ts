import assert from "node:assert/strict";
import { test } from "node:test";

import { moveUserRunnerLinks } from "./runner-link-move";

type Row = {
  id: number;
  runnerId: string | null;
  requestedRunnerId: string | null;
  runnerClaimRequestedAt: Date | null;
  runnerClaimNote: string | null;
};

function fakeDb(rows: Row[]) {
  const db = {
    user: {
      findMany: async ({ where }: { where: { runnerId?: string; requestedRunnerId?: string } }) =>
        rows.filter((row) => {
          if (where.runnerId !== undefined) return row.runnerId === where.runnerId;
          if (where.requestedRunnerId !== undefined) {
            return row.requestedRunnerId === where.requestedRunnerId;
          }
          return false;
        }),
      update: async ({ where, data }: { where: { id: number }; data: Partial<Row> }) => {
        const row = rows.find((item) => item.id === where.id);
        if (!row) throw new Error("missing");
        Object.assign(row, data);
        return row;
      },
    },
  };
  return db as unknown as Parameters<typeof moveUserRunnerLinks>[0];
}

test("merge / rekey moves unique links and frees a colliding source owner", async () => {
  const at = new Date("2026-11-01T10:00:00Z");
  const rows: Row[] = [
    {
      id: 1,
      runnerId: "20060012",
      requestedRunnerId: null,
      runnerClaimRequestedAt: null,
      runnerClaimNote: null,
    },
    {
      id: 2,
      runnerId: "20065005",
      requestedRunnerId: "20060012",
      runnerClaimRequestedAt: at,
      runnerClaimNote: "já to jsem",
    },
    {
      id: 3,
      runnerId: null,
      requestedRunnerId: "20060012",
      runnerClaimRequestedAt: at,
      runnerClaimNote: "prosím",
    },
  ];
  const moved = await moveUserRunnerLinks(fakeDb(rows), "20060012", "20065005");
  assert.equal(moved, 3);
  assert.equal(rows[0]?.runnerId, null);
  assert.equal(rows[1]?.runnerId, "20065005");
  assert.equal(rows[1]?.requestedRunnerId, null);
  assert.equal(rows[1]?.runnerClaimNote, null);
  assert.equal(rows[2]?.requestedRunnerId, "20065005");
  assert.equal(rows[2]?.runnerClaimNote, "prosím");
});
