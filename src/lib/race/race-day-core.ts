/**
 * Den závodu (A1/A2): ostré zápisy dne závodu (Pokladna, terénní obrazovky Start / předstart /
 * mezičasy / cíl) jsou povolené jen v pražský kalendářní den závodu ročníku. Mimo něj jen
 * během testovacího režimu (do stínového ročníku). Čistá logika, bez DB.
 */

/** Kalendářní den okamžiku v Europe/Prague jako „YYYY-MM-DD“. */
export function pragueDateKey(at: Date): string {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Prague",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(at);
}

/** Datum závodu (`mcvv_info.datum`, @db.Date = UTC půlnoc) jako „YYYY-MM-DD“. */
export function raceDateKey(raceDate: Date): string {
  return raceDate.toISOString().slice(0, 10);
}

/** Je `now` (Europe/Prague) den závodu? Ročník bez data závodu = nikdy. */
export function isRaceDay(raceDate: Date | null | undefined, now: Date): boolean {
  if (!raceDate || Number.isNaN(raceDate.getTime())) return false;
  return pragueDateKey(now) === raceDateKey(raceDate);
}

/**
 * Zámek terénních zápisů dne závodu (A2): mimo testovací kontext a mimo den závodu zamčeno.
 * Během testu rozhoduje testovací brána (zápis jen do stínového ročníku, po konci testu nic).
 */
export function liveWritesLocked(input: {
  testRunId?: number | null;
  raceDate: Date | null | undefined;
  now: Date;
}): boolean {
  if (input.testRunId != null) return false;
  return !isRaceDay(input.raceDate, input.now);
}
