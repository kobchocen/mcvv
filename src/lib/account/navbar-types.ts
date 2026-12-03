export type McvvNavbarRunner = {
  runnerId: string;
  pb: number | null;
  startsCount: number;
  lastStart: { year: number; time: number } | null;
  currentYearStart: { year: number; bib: number; startTime: string } | null;
};

export type McvvNavbarAccount = {
  name: string;
  email: string;
  /** Zobrazit odkaz do administrace (plný staff i omezená role Časomíra). */
  staff?: boolean;
  /** Cíl odkazu do administrace (výchozí /admin; Časomíra → /admin/den-zavodu). */
  adminHref?: string;
  /** Odkaz na obrazovku startu: startér `/start`, předstartér `/predstarter` (#379). */
  starter?: { href: "/start" | "/predstarter"; label: string } | null;
  /** Odznak zpráv (null = funkce vypnutá / bez dat). */
  messages?: { count: number; href: "/zpravy" | "/admin/zpravy" } | null;
  /** Profilová fotka z Google účtu; null u Apple / e-mail+heslo. */
  avatarUrl?: string | null;
  /** Mini-souhrn spárovaného běžce; chybí, když účet nemá `runnerId`. */
  runner?: McvvNavbarRunner | null;
  /** Účet nemá `runnerId`, ale čeká na schválení žádosti o spárování. */
  pendingRunnerClaim?: boolean;
};
