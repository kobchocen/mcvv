"use client";

import { useTranslations } from "next-intl";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";

import {
  NationalitySelect,
  type NationalityField,
} from "@/components/molecules/nationality-select";
import { useRouter } from "@/i18n/routing";
import { defaultCategory, eligibleCategoriesFor } from "@/lib/entries/category";
import { formatClock } from "@/lib/race/start-time";
import { HOME_COUNTRY } from "@/lib/runner/nationality";
import {
  addOnsiteRunnerAction,
  onsiteBibContextAction,
  onsiteRunnerMatchAction,
  onsiteRunnerSuggestAction,
} from "@/lib/sales/actions";
import {
  ONSITE_MIN_LEAD_MINUTES,
  assessOnsiteBib,
  type OnsiteBibWarning,
} from "@/lib/sales/onsite-bib-core";
import { isOnsiteEmail } from "@/lib/sales/onsite-core";
import type { OnsiteBibContext } from "@/lib/sales/onsite-lookup";
import type {
  OnsiteRegistered,
  OnsiteRunnerHit,
  OnsiteRunnerMatch,
} from "@/lib/sales/onsite-runner-core";

type OnsiteCategory = { id: string; name: string; sex: string; age: number; fee: number };

const czk = (value: number) => `${value.toLocaleString("cs-CZ")} Kč`;
const input = "h-12 w-full border border-race-line/60 bg-race-deep px-3 text-base";
const label = "grid gap-1 text-sm";
const chip =
  "h-10 min-w-12 border border-race-line/60 bg-race-deep px-2 font-display text-lg font-semibold tabular-nums hover:border-race-accent";
const linkButton = "text-left text-sm font-semibold text-race-accent underline underline-offset-2";
/** Obnova obsazených čísel (souběžné pokladny) – server stejně kontroluje pod zámkem. */
const CONTEXT_REFRESH_MS = 20_000;

/**
 * Pokladna – dohláška na místě (#222, A5, A6): údaje běžce, kategorie a startovní číslo.
 *
 * - Příjmení našeptává lidi z evidence (i letos nepřihlášené); vybraný člověk doplní údaje,
 *   letos přihlášený vybrat nejde. Bez výběru se běžec páruje jako u běžné přihlášky (přesná
 *   shoda příjmení + jméno + rok) – formulář předem ukáže s kým; vždy jde založit nového.
 * - Kategorie se určí z roku narození a pohlaví (jde změnit mezi vhodnými).
 * - Číslo systém navrhne (nejbližší volné ve startovní řadě kategorie) a nabídne další volná;
 *   ručně zadané se hned kontroluje stejnou funkcí jako na serveru: obsazené / obhájce /
 *   neplatné uložit nejde, varování (mimo okno, rezerva spec. startu…) je nutné potvrdit.
 * - Formulář zůstává rozbalený; po přidání se vyprázdní pro dalšího běžce stejné prodejky.
 */
export function McvvOnsiteEntryForm({
  year,
  categories,
  nationality,
  saleId,
  clubListId,
}: {
  year: number;
  categories: OnsiteCategory[];
  nationality: NationalityField;
  /** Otevřená prodejka (košík); null = první přidání založí novou. */
  saleId: number | null;
  /** Id společné nabídky klubů (`McvvClubDatalist`). */
  clubListId?: string;
}) {
  const t = useTranslations("CashDesk");
  const router = useRouter();
  const [open, setOpen] = useState(true);
  const [lastName, setLastName] = useState("");
  const [firstName, setFirstName] = useState("");
  const [birthYear, setBirthYear] = useState("");
  const [sex, setSex] = useState<"" | "M" | "F">("");
  const [categoryId, setCategoryId] = useState("");
  const [club, setClub] = useState("");
  const [country, setCountry] = useState<string>(HOME_COUNTRY);
  const [email, setEmail] = useState("");
  const [emailTouched, setEmailTouched] = useState(false);
  const [runnerId, setRunnerId] = useState("");
  /** Jméno vybraného běžce z evidence (našeptávač nebo volba mezi jmenovci). */
  const [pickedName, setPickedName] = useState("");
  const [newRunner, setNewRunner] = useState(false);
  const [hits, setHits] = useState<OnsiteRunnerHit[]>([]);
  const [hitsOpen, setHitsOpen] = useState(false);
  const [match, setMatch] = useState<OnsiteRunnerMatch | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [serverWarnings, setServerWarnings] = useState<OnsiteBibWarning[] | null>(null);
  const [added, setAdded] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  const eligible = useMemo(() => {
    const born = Number(birthYear);
    if (!sex || !/^\d{4}$/.test(birthYear)) return [];
    return eligibleCategoriesFor(born, sex, year, categories);
  }, [birthYear, sex, year, categories]);
  const selected =
    eligible.find((category) => category.id === categoryId) ?? defaultCategory(eligible);
  const selectedId = selected?.id ?? "";

  // --- Startovní číslo (A5) ---
  const [bib, setBib] = useState("");
  const [bibConfirm, setBibConfirm] = useState(false);
  /** Podklady k číslu pro kategorii `forCategory` (po změně kategorie se načtou znovu). */
  const [bibContext, setBibContext] = useState<(OnsiteBibContext & { forCategory: string }) | null>(
    null,
  );
  const [contextTick, setContextTick] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const lastSuggested = useRef("");
  useEffect(() => {
    if (!selectedId) return;
    let active = true;
    void onsiteBibContextAction(selectedId).then((next) => {
      if (!active) return;
      const previous = lastSuggested.current;
      const value = next?.free[0] ? String(next.free[0].bib) : "";
      // Ručně přepsané číslo se nepřepisuje, jen nechaný návrh.
      setBib((current) => (current === "" || current === previous ? value : current));
      lastSuggested.current = value;
      setBibContext(next ? { ...next, forCategory: selectedId } : null);
      setNow(Date.now());
    });
    return () => {
      active = false;
    };
  }, [selectedId, contextTick]);
  useEffect(() => {
    if (!selectedId) return;
    const timer = setInterval(() => setContextTick((tick) => tick + 1), CONTEXT_REFRESH_MS);
    return () => clearInterval(timer);
  }, [selectedId]);
  const context = selectedId && bibContext?.forCategory === selectedId ? bibContext : null;
  const leadMinutes = context?.minLeadMinutes ?? ONSITE_MIN_LEAD_MINUTES;
  const suggestion = context?.free[0] ?? null;
  const bibAuto = suggestion !== null && bib === String(suggestion.bib);
  const assessment =
    context && /^\d{1,4}$/.test(bib)
      ? assessOnsiteBib(Number(bib), {
          model: context.model,
          categoryId: selectedId,
          ranges: context.ranges,
          taken: new Set(context.taken),
          champions: context.champions,
          raceDate: context.raceDate ? new Date(context.raceDate) : null,
          now: new Date(now),
          minLeadSeconds: leadMinutes * 60,
          reserve: context.reserve ? new Set(context.reserve) : null,
        })
      : null;
  const bibFormatOk = /^\d{1,4}$/.test(bib) && Number(bib) >= 1;
  const bibBlock = !bibFormatOk
    ? "bib_invalid"
    : assessment && !assessment.ok
      ? assessment.error
      : null;
  const warnings: OnsiteBibWarning[] =
    assessment && assessment.ok && !bibAuto ? assessment.warnings : (serverWarnings ?? []);
  const needsConfirm = warnings.length > 0 && !bibAuto;
  // Číslo mimo rezervu se potvrzuje dvěma po sobě jdoucími dialogy při odeslání (ne zaškrtnutím).
  const outsideReserve = warnings.includes("not_reserved") && !bibAuto;
  const needsCheckbox = needsConfirm && warnings.some((warning) => warning !== "not_reserved");

  // --- Lidé z evidence (A6) ---
  const changeIdentity = () => {
    setRunnerId("");
    setPickedName("");
    setNewRunner(false);
    setMatch(null);
  };
  useEffect(() => {
    if (!hitsOpen || lastName.trim().length < 2 || runnerId) return;
    let active = true;
    const timer = setTimeout(() => {
      void onsiteRunnerSuggestAction({ lastName, firstName, birthYear }).then((rows) => {
        if (active) setHits(rows);
      });
    }, 250);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [hitsOpen, lastName, firstName, birthYear, runnerId]);
  const identityReady =
    firstName.trim() !== "" && lastName.trim() !== "" && /^\d{4}$/.test(birthYear) && sex !== "";
  useEffect(() => {
    if (!identityReady || runnerId) return;
    let active = true;
    const timer = setTimeout(() => {
      void onsiteRunnerMatchAction({ firstName, lastName, birthYear, sex }).then((next) => {
        if (active) setMatch(next);
      });
    }, 350);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [identityReady, firstName, lastName, birthYear, sex, runnerId]);
  const pick = (hit: OnsiteRunnerHit) => {
    setLastName(hit.lastName);
    setFirstName(hit.firstName);
    setBirthYear(String(hit.birthYear));
    setSex(hit.sex);
    setCategoryId("");
    if (hit.club) setClub(hit.club);
    if (hit.nationality) setCountry(hit.nationality);
    setRunnerId(hit.id);
    setPickedName(hit.name);
    setNewRunner(false);
    setHitsOpen(false);
    setMatch(null);
  };
  const pickCandidate = (candidate: { id: string; name: string }) => {
    setRunnerId(candidate.id);
    setPickedName(candidate.name);
    setNewRunner(false);
  };
  const liveMatch = identityReady && !runnerId ? match : null;
  const registered: OnsiteRegistered | null = newRunner ? null : (liveMatch?.registered ?? null);
  const runnerBlocked =
    !newRunner && !runnerId && (registered != null || liveMatch?.kind === "ambiguous");

  const emailValid = isOnsiteEmail(email);
  const canSubmit =
    !pending &&
    !!selected &&
    !bibBlock &&
    (!needsCheckbox || bibConfirm) &&
    !runnerBlocked &&
    emailValid;

  const reset = () => {
    setLastName("");
    setFirstName("");
    setBirthYear("");
    setSex("");
    setCategoryId("");
    setClub("");
    setCountry(HOME_COUNTRY);
    setEmail("");
    setEmailTouched(false);
    changeIdentity();
    setHits([]);
    setBib("");
    setBibConfirm(false);
    setServerWarnings(null);
    lastSuggested.current = "";
    setContextTick((tick) => tick + 1);
  };

  const submit = () => {
    setError(null);
    setAdded(null);
    setEmailTouched(true);
    if (!canSubmit) return;
    if (outsideReserve) {
      // Zadní vrátka: číslo mimo rezervu – dvě výslovná potvrzení za sebou.
      // eslint-disable-next-line no-alert -- výslovně požadované potvrzovací dialogy
      if (!window.confirm(t("onsiteReserveConfirm1", { bib }))) return;
      // eslint-disable-next-line no-alert -- výslovně požadované potvrzovací dialogy
      if (!window.confirm(t("onsiteReserveConfirm2", { bib }))) return;
    }
    startTransition(async () => {
      const result = await addOnsiteRunnerAction(
        {
          firstName,
          lastName,
          birthYear,
          sex,
          categoryId: selected?.id ?? "",
          clubName: club,
          nationality: country || HOME_COUNTRY,
          bib,
          bibAuto: bibAuto ? "1" : "0",
          bibConfirm: bibConfirm || outsideReserve ? "1" : "0",
          bibReserveConfirm: outsideReserve ? "1" : "0",
          runnerId,
          newRunner: newRunner ? "1" : "0",
          email,
        },
        saleId,
      );
      if (result.ok) {
        // Další běžec do stejné prodejky: formulář vyprázdnit, košík nahoře se obnoví.
        setAdded(t("cartAddedRunner", { name: result.runnerName, bib: result.bib }));
        reset();
        router.refresh();
        document.getElementById("kosik")?.scrollIntoView({ behavior: "smooth", block: "start" });
        return;
      }
      if (result.error === "bib_warning") {
        setServerWarnings(result.warnings);
        setBibConfirm(false);
        setError(t("onsite_bib_warning"));
        return;
      }
      if (result.error === "bib_taken" || result.error === "runner_taken") {
        setContextTick((tick) => tick + 1);
        if (result.error === "runner_taken") setMatch(null);
      }
      setError(
        result.error === "invalid"
          ? t(`onsiteInvalid_${result.field}`)
          : result.error === "no_bib"
            ? t("onsite_no_bib", { minutes: leadMinutes })
            : t(`onsite_${result.error}`),
      );
    });
  };

  const sexLabel = (value: "M" | "F") => t(value === "M" ? "onsiteSexM" : "onsiteSexF");
  const range = context?.ranges.find((row) => row.categoryId === selectedId) ?? null;
  const categoryName = (id: string | null) =>
    categories.find((category) => category.id === id)?.name ?? id ?? "";
  const warningText = (warning: OnsiteBibWarning) => {
    switch (warning) {
      case "outside_category":
        return t("onsiteBibWarn_outside_category", {
          category: selected?.name ?? "",
          range: range ? `${range.bibFrom}–${range.bibTo}` : "–",
        });
      case "other_category":
        return t("onsiteBibWarn_other_category", {
          category: categoryName(assessment && assessment.ok ? assessment.otherCategoryId : null),
        });
      case "too_soon":
        return t("onsiteBibWarn_too_soon", { minutes: leadMinutes });
      default:
        return t(`onsiteBibWarn_${warning}`);
    }
  };
  const registeredText = (name: string, value: OnsiteRegistered) =>
    value.bib != null
      ? t("onsiteMatchRegisteredBib", { name, bib: value.bib })
      : t("onsiteMatchRegistered", { name });

  return (
    <details
      className="border border-race-line/60 bg-race-surface"
      data-testid="onsite-entry"
      open={open}
      onToggle={(event) => setOpen(event.currentTarget.open)}
    >
      <summary className="cursor-pointer select-none px-4 py-3 font-display text-lg font-semibold">
        {t("onsiteTitle")}
      </summary>
      <form
        className="grid gap-3 border-t border-race-line/60 p-4"
        noValidate
        onSubmit={(event) => {
          event.preventDefault();
          submit();
        }}
      >
        <p className="text-xs text-race-muted">{t("onsiteIntro")}</p>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className={`${label} relative`}>
            <label htmlFor="onsite-last-name">{t("onsiteLastName")}</label>
            <input
              id="onsite-last-name"
              name="lastName"
              required
              maxLength={50}
              className={input}
              autoComplete="off"
              value={lastName}
              role="combobox"
              aria-autocomplete="list"
              aria-expanded={hitsOpen && hits.length > 0}
              aria-controls="onsite-runner-hits"
              data-testid="onsite-last-name"
              onChange={(event) => {
                setLastName(event.target.value);
                setHitsOpen(true);
                changeIdentity();
              }}
              onFocus={() => setHitsOpen(true)}
              // Zavřít až po kliknutí na návrh (blur přijde dřív než click).
              onBlur={() => setTimeout(() => setHitsOpen(false), 200)}
              onKeyDown={(event) => {
                if (event.key === "Escape") setHitsOpen(false);
              }}
            />
            <span className="text-xs text-race-muted">{t("onsiteRunnerSearchHint")}</span>
            {hitsOpen && !runnerId && lastName.trim().length >= 2 && hits.length > 0 ? (
              <ul
                id="onsite-runner-hits"
                className="absolute left-0 right-0 top-[4.75rem] z-20 grid max-h-80 overflow-y-auto border border-race-line bg-race-deep shadow-lg"
                data-testid="onsite-runner-hits"
              >
                {hits.map((hit) => (
                  <li key={hit.id}>
                    <button
                      type="button"
                      disabled={hit.registered != null}
                      onClick={() => pick(hit)}
                      className="grid w-full gap-0.5 border-b border-race-line/40 px-3 py-2 text-left hover:bg-race-surface disabled:cursor-not-allowed disabled:opacity-70"
                      data-testid="onsite-runner-hit"
                    >
                      <span className="font-semibold">{hit.name}</span>
                      <span className="text-xs text-race-muted">
                        {[
                          hit.birthYear,
                          sexLabel(hit.sex),
                          hit.club,
                          hit.lastYear ? t("onsiteRunnerLast", { year: hit.lastYear }) : null,
                        ]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                      {hit.registered ? (
                        <span className="text-xs font-semibold text-red-600 dark:text-red-400">
                          {hit.registered.bib != null
                            ? t("onsiteRunnerRegisteredBib", { bib: hit.registered.bib })
                            : t("onsiteRunnerRegistered")}
                        </span>
                      ) : null}
                    </button>
                  </li>
                ))}
                <li>
                  <button
                    type="button"
                    onClick={() => setHitsOpen(false)}
                    className="w-full px-3 py-2 text-left text-sm font-semibold text-race-accent hover:bg-race-surface"
                  >
                    {t("onsiteRunnerNewManual")}
                  </button>
                </li>
              </ul>
            ) : null}
          </div>
          <label className={label}>
            {t("onsiteFirstName")}
            <input
              name="firstName"
              required
              maxLength={50}
              className={input}
              autoComplete="off"
              value={firstName}
              data-testid="onsite-first-name"
              onChange={(event) => {
                setFirstName(event.target.value);
                changeIdentity();
              }}
              onFocus={() => setHitsOpen(false)}
            />
          </label>
          <label className={label}>
            {t("onsiteBirthYear")}
            <input
              name="birthYear"
              required
              inputMode="numeric"
              pattern="\d{4}"
              maxLength={4}
              value={birthYear}
              onChange={(event) => {
                setBirthYear(event.target.value.trim());
                setCategoryId("");
                changeIdentity();
              }}
              onFocus={() => setHitsOpen(false)}
              className={input}
              data-testid="onsite-birth-year"
            />
          </label>
          <fieldset className={label}>
            <legend className="mb-1">{t("onsiteSex")}</legend>
            <div className="flex gap-4">
              {(["M", "F"] as const).map((value) => (
                <label key={value} className="flex h-12 items-center gap-2">
                  <input
                    type="radio"
                    name="sex"
                    value={value}
                    required
                    checked={sex === value}
                    onChange={() => {
                      setSex(value);
                      setCategoryId("");
                      changeIdentity();
                    }}
                    className="h-5 w-5"
                  />
                  {sexLabel(value)}
                </label>
              ))}
            </div>
          </fieldset>
        </div>

        <RunnerMatchNote
          pickedName={pickedName}
          typedName={`${lastName} ${firstName}`.replace(/\s+/g, " ").trim()}
          runnerId={runnerId}
          newRunner={newRunner}
          match={liveMatch}
          registered={registered}
          registeredText={registeredText}
          onNew={() => {
            setRunnerId("");
            setPickedName("");
            setNewRunner(true);
          }}
          onBack={() => setNewRunner(false)}
          onPickCandidate={pickCandidate}
        />

        <div className="grid gap-3 sm:grid-cols-2">
          <label className={label}>
            {t("onsiteCategory")}
            <select
              name="categoryId"
              required
              value={selected?.id ?? ""}
              onChange={(event) => setCategoryId(event.target.value)}
              disabled={eligible.length === 0}
              className={input}
              data-testid="onsite-category"
            >
              {eligible.length === 0 ? <option value="">{t("onsiteCategoryHint")}</option> : null}
              {eligible.map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name} – {czk(category.fee)}
                </option>
              ))}
            </select>
            {selected ? (
              <span className="text-xs text-race-muted">{t("onsiteCategoryAuto")}</span>
            ) : null}
          </label>
          <label className={label}>
            {nationality.label}
            <NationalitySelect
              id="onsite-nationality"
              field={nationality}
              value={country}
              onChange={setCountry}
              className={input}
            />
          </label>
          <label className={label}>
            {t("onsiteClub")}
            <input
              name="clubName"
              maxLength={50}
              className={input}
              autoComplete="off"
              list={clubListId}
              value={club}
              onChange={(event) => setClub(event.target.value)}
              data-testid="onsite-club"
            />
          </label>
          <label className={label}>
            {t("onsiteEmail")}
            <input
              name="email"
              type="email"
              maxLength={128}
              className={input}
              autoComplete="off"
              value={email}
              aria-invalid={!emailValid}
              onChange={(event) => setEmail(event.target.value)}
              onBlur={() => setEmailTouched(true)}
              data-testid="onsite-email"
            />
            {!emailValid && (emailTouched || email.includes("@")) ? (
              <span
                className="text-xs font-semibold text-red-600 dark:text-red-400"
                data-testid="onsite-email-error"
              >
                {t("onsiteInvalid_email")}
              </span>
            ) : (
              <span className="text-xs text-race-muted">{t("onsiteEmailHint")}</span>
            )}
          </label>
        </div>

        <div className="grid gap-2">
          <label className={`${label} sm:max-w-xs`}>
            <span className="font-semibold">{t("onsiteBib")}</span>
            <input
              name="bib"
              inputMode="numeric"
              value={bib}
              onChange={(event) => {
                setBib(event.target.value.trim());
                setBibConfirm(false);
                setServerWarnings(null);
              }}
              pattern="\d{1,4}"
              maxLength={4}
              aria-invalid={bibBlock != null && bib !== ""}
              className={`${input} font-display text-2xl font-bold tabular-nums`}
              autoComplete="off"
              data-testid="onsite-bib"
            />
          </label>
          {context && context.free.length > 0 ? (
            <div className="flex flex-wrap items-center gap-2" data-testid="onsite-bib-free">
              <span className="text-xs text-race-muted">{t("onsiteBibFree")}</span>
              {context.free.map((option) => (
                <button
                  key={option.bib}
                  type="button"
                  className={`${chip} ${String(option.bib) === bib ? "border-race-accent" : ""}`}
                  onClick={() => {
                    setBib(String(option.bib));
                    setBibConfirm(false);
                    setServerWarnings(null);
                  }}
                >
                  {option.bib}
                </button>
              ))}
            </div>
          ) : null}
          <div className="text-xs" data-testid="onsite-bib-hint">
            {!selected ? (
              <span className="text-race-muted">{t("onsiteBibHint")}</span>
            ) : bib === "" ? (
              <span className="font-semibold text-red-600 dark:text-red-400">
                {context && context.free.length === 0
                  ? context.reserve
                    ? t("onsiteBibNoneReserve")
                    : t("onsiteBibNoneLead", { minutes: leadMinutes })
                  : t("onsiteBibEmpty")}
              </span>
            ) : bibBlock ? (
              <span
                role="alert"
                className="font-semibold text-red-600 dark:text-red-400"
                data-testid="onsite-bib-block"
              >
                {t(`onsite_${bibBlock}`)}
              </span>
            ) : (
              <span className="text-race-muted">
                {bibAuto
                  ? t(
                      suggestion?.outsideCategory
                        ? "onsiteBibSuggestedOutside"
                        : "onsiteBibSuggested",
                    )
                  : suggestion
                    ? t("onsiteBibOverride", { bib: suggestion.bib })
                    : null}
                {assessment && assessment.ok && assessment.startSeconds != null
                  ? ` ${t("onsiteBibStart", { time: formatClock(assessment.startSeconds) })}`
                  : null}
              </span>
            )}
          </div>
          {!bibBlock && needsConfirm ? (
            <div
              className="grid gap-2 border border-amber-500/70 bg-amber-500/10 p-3 text-sm"
              data-testid="onsite-bib-warnings"
            >
              <ul className="grid list-disc gap-1 pl-5">
                {warnings.map((warning) => (
                  <li key={warning}>{warningText(warning)}</li>
                ))}
              </ul>
              {needsCheckbox ? (
                <label className="flex items-center gap-2 font-semibold">
                  <input
                    type="checkbox"
                    checked={bibConfirm}
                    onChange={(event) => setBibConfirm(event.target.checked)}
                    className="h-5 w-5"
                    data-testid="onsite-bib-confirm"
                  />
                  {t("onsiteBibConfirm")}
                </label>
              ) : null}
            </div>
          ) : null}
        </div>
        {error ? (
          <p role="alert" className="text-sm font-semibold text-red-600 dark:text-red-400">
            {error}
          </p>
        ) : null}
        {added ? (
          <p
            role="status"
            className="border border-emerald-500/60 bg-emerald-500/10 p-2 text-sm font-semibold"
            data-testid="onsite-added"
          >
            {added}
          </p>
        ) : null}
        <button
          type="submit"
          disabled={!canSubmit}
          className="h-14 bg-race-accent-solid font-display text-xl font-bold text-white hover:bg-race-accent-solid-hover disabled:opacity-40"
          data-testid="onsite-create"
        >
          {pending
            ? t("creating")
            : selected
              ? t("onsiteCreate", { price: czk(selected.fee) })
              : t("onsiteCreateNoPrice")}
        </button>
      </form>
    </details>
  );
}

/** Stav párování na běžce z evidence (A6) – s kým se dohláška spáruje, nebo že vznikne nový. */
function RunnerMatchNote({
  pickedName,
  typedName,
  runnerId,
  newRunner,
  match,
  registered,
  registeredText,
  onNew,
  onBack,
  onPickCandidate,
}: {
  pickedName: string;
  typedName: string;
  runnerId: string;
  newRunner: boolean;
  match: OnsiteRunnerMatch | null;
  registered: OnsiteRegistered | null;
  registeredText: (name: string, value: OnsiteRegistered) => string;
  onNew: () => void;
  onBack: () => void;
  onPickCandidate: (candidate: { id: string; name: string }) => void;
}) {
  const t = useTranslations("CashDesk");
  const box = "grid gap-1 border p-3 text-sm";
  const newButton = (
    <button type="button" className={linkButton} onClick={onNew} data-testid="onsite-runner-new">
      {t("onsiteMatchOther")}
    </button>
  );
  if (newRunner) {
    return (
      <div className={`${box} border-race-line/60`} data-testid="onsite-match">
        <span>{t("onsiteMatchForcedNew")}</span>
        <button type="button" className={linkButton} onClick={onBack}>
          {t("onsiteMatchBack")}
        </button>
      </div>
    );
  }
  if (runnerId) {
    return (
      <div className={`${box} border-emerald-500/60 bg-emerald-500/10`} data-testid="onsite-match">
        <span>{t("onsiteMatchPicked", { name: pickedName, id: runnerId })}</span>
        {newButton}
      </div>
    );
  }
  if (!match) return null;
  if (registered) {
    const name = match.kind === "existing" ? match.name : typedName;
    return (
      <div
        role="alert"
        className={`${box} border-red-500/70 bg-red-500/10 font-semibold text-red-700 dark:text-red-300`}
        data-testid="onsite-match"
      >
        <span>{registeredText(name, registered)}</span>
        {newButton}
      </div>
    );
  }
  if (match.kind === "existing") {
    return (
      <div className={`${box} border-emerald-500/60 bg-emerald-500/10`} data-testid="onsite-match">
        <span>{t("onsiteMatchExisting", { name: match.name, id: match.id })}</span>
        {newButton}
      </div>
    );
  }
  if (match.kind === "ambiguous") {
    return (
      <div className={`${box} border-amber-500/70 bg-amber-500/10`} data-testid="onsite-match">
        <span className="font-semibold">{t("onsiteMatchAmbiguous")}</span>
        <ul className="grid gap-1">
          {match.candidates.map((candidate) => (
            <li key={candidate.id}>
              <button
                type="button"
                className={linkButton}
                disabled={candidate.registered != null}
                onClick={() => onPickCandidate(candidate)}
              >
                {candidate.name} ({candidate.id})
                {candidate.registered
                  ? ` – ${
                      candidate.registered.bib != null
                        ? t("onsiteRunnerRegisteredBib", { bib: candidate.registered.bib })
                        : t("onsiteRunnerRegistered")
                    }`
                  : null}
              </button>
            </li>
          ))}
        </ul>
        {newButton}
      </div>
    );
  }
  return (
    <div className={`${box} border-race-line/60`} data-testid="onsite-match">
      <span>{t("onsiteMatchNew")}</span>
    </div>
  );
}
