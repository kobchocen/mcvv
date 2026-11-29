/**
 * Počty v historii testů (MD-49): po likvidaci relace `_count` spadne na 0/0,
 * v reportu uloženém při ukončení ale zůstane startovka a dohlášky.
 */
export type TestRunCountView = {
  starts: number;
  onsites: number;
  started: number | null;
  finished: number | null;
  fromReport: boolean;
};

type StoredReport = {
  roster: number;
  onsite: number;
  started: number;
  finished: number;
};

export function parseTestReportCounts(raw: string | null | undefined): StoredReport | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as Partial<StoredReport>;
    if (
      typeof value.roster !== "number" ||
      typeof value.onsite !== "number" ||
      typeof value.started !== "number" ||
      typeof value.finished !== "number"
    ) {
      return null;
    }
    return {
      roster: value.roster,
      onsite: value.onsite,
      started: value.started,
      finished: value.finished,
    };
  } catch {
    return null;
  }
}

export function testRunCountView(run: {
  report: string | null;
  _count: { starts: number; onsites: number };
}): TestRunCountView {
  const report = parseTestReportCounts(run.report);
  if (report) {
    return {
      starts: report.roster,
      onsites: report.onsite,
      started: report.started,
      finished: report.finished,
      fromReport: true,
    };
  }
  return {
    starts: run._count.starts,
    onsites: run._count.onsites,
    started: null,
    finished: null,
    fromReport: false,
  };
}
