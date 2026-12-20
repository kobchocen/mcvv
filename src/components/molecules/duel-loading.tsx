"use client";

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ComponentProps,
  type MouseEvent,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { useTranslations } from "next-intl";

import { Spinner } from "@/components/ui/spinner";
import { Link, usePathname } from "@/i18n/routing";

type DuelLoadingContextValue = {
  pending: boolean;
  /** Ukáže překryv „Načítám souboj…“ hned po kliknutí / výběru soupeře. */
  start: () => void;
};

const DuelLoadingContext = createContext<DuelLoadingContextValue | null>(null);

/** Mimo poskytovatele (např. hledání běžce ve statistikách) nic nedělá. */
export function useDuelLoading(): DuelLoadingContextValue {
  return useContext(DuelLoadingContext) ?? NOOP;
}

const NOOP: DuelLoadingContextValue = { pending: false, start: () => {} };

/** Běžný levý klik bez modifikátorů – jen ten spustí navigaci ve stejném okně. */
export function isPlainLeftClick(
  event: Pick<MouseEvent, "button" | "metaKey" | "ctrlKey" | "shiftKey" | "altKey"> & {
    defaultPrevented?: boolean;
  },
): boolean {
  return (
    event.button === 0 &&
    !event.metaKey &&
    !event.ctrlKey &&
    !event.shiftKey &&
    !event.altKey &&
    !event.defaultPrevented
  );
}

/** Překryv se spinnerem; blokuje další kliky, aby nešel dvojklik. */
export function DuelLoadingOverlay({ label }: Readonly<{ label: string }>) {
  return (
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-race-deep/60 px-4 backdrop-blur-[1px]"
      data-testid="duel-loading-overlay"
    >
      <p
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="flex items-center gap-3 border border-race-line/70 bg-race-surface px-5 py-4 text-sm font-semibold text-foreground shadow-lg dark:text-white sm:text-base"
      >
        <Spinner className="size-6 text-race-accent" aria-hidden />
        {label}
      </p>
    </div>
  );
}

/**
 * Okamžitá indikace načítání Souboje. `loading.tsx` routy souboje se při změně soupeře nebo
 * prohození stran na téže routě neukáže a klientská navigace jinak nechá starou stránku stát,
 * dokud nedorazí nová. Poskytovatel proto po kliknutí / výběru hned zobrazí překryv a ztlumí
 * obsah; zmizí, jakmile se změní adresa stránky (profil → souboj, jiný soupeř, prohozené strany).
 */
export function DuelLoadingProvider({ children }: Readonly<{ children: ReactNode }>) {
  const t = useTranslations("Runner.duel");
  const pathname = usePathname();
  const [startedAt, setStartedAt] = useState<string | null>(null);

  // Navigace doběhla: adresa se změnila od okamžiku spuštění.
  const pending = startedAt !== null && startedAt === pathname;

  const start = useCallback(() => setStartedAt(pathname), [pathname]);
  const value = useMemo(() => ({ pending, start }), [pending, start]);

  // Pojistka: kdyby navigace selhala nebo skončila na stejné adrese, překryv se sám schová.
  useEffect(() => {
    if (!pending) return;
    const handle = window.setTimeout(() => setStartedAt(null), 30_000);
    return () => window.clearTimeout(handle);
  }, [pending]);

  return (
    <DuelLoadingContext.Provider value={value}>
      <div
        aria-busy={pending || undefined}
        className={pending ? "pointer-events-none opacity-60 transition-opacity" : undefined}
        data-duel-loading={pending ? "true" : undefined}
      >
        {children}
      </div>
      {pending ? createPortal(<DuelLoadingOverlay label={t("loading")} />, document.body) : null}
    </DuelLoadingContext.Provider>
  );
}

/** Odkaz do Souboje (nejčastější soupeři, prohození stran), který po kliknutí hned ukáže překryv. */
export function DuelLoadingLink({ onClick, children, ...props }: ComponentProps<typeof Link>) {
  const { start } = useDuelLoading();
  return (
    <Link
      {...props}
      onClick={(event) => {
        onClick?.(event);
        if (isPlainLeftClick(event)) start();
      }}
    >
      {children}
    </Link>
  );
}
