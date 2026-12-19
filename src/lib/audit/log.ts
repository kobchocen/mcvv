import type { Prisma, PrismaClient } from "@prisma/client";

import type { SessionUser } from "@/lib/auth/session";
import { prisma } from "@/lib/db/client";
import { auditMetaRow, type AuditMetaInput } from "@/lib/audit/meta-core";

/** Akce zapisované do auditu (mcvv_audit_log). */
export type AuditAction =
  | "category.records_recalculated"
  | "user.role_change"
  // Přiřazení splitmakera ke stanovišti (mcvv_user.split_stations).
  | "user.split_stations_change"
  // Přiřazení startéra ke startovnímu koridoru (mcvv_user.start_corridor).
  | "user.start_corridor_change"
  // Úklid prázdných neověřených účtů (cron po 48 h / ruční smazání v administraci).
  | "user.unverified_cleanup"
  | "user.unverified_deleted"
  | "raceday.obd_export"
  | "raceday.import_presentation"
  | "raceday.import_results"
  // Den závodu: hromadné vyčištění mezičasů ročníku (Q31, Q32), detail se snímkem smazaných řádků.
  | "raceday.splits_cleared"
  // Ruční zápis / oprava / smazání jednoho mezičasu adminem a rozhodnutí konfliktu z OBD.
  | "raceday.split_set"
  | "raceday.split_deleted"
  | "raceday.split_conflict_resolved"
  | "raceday.split_conflict_dismissed"
  | "raceday.split_duplicate_dropped"
  | "raceday.split_duplicate_accepted"
  // Cíl (#252): zápis cílových časů z párování stopek a čísel a ruční opravy párování.
  | "raceday.finish_sync"
  | "raceday.finish_correction"
  // Okno veřejných živých výsledků (#337): ruční otevření / nouzové zavření.
  | "raceday.live_window"
  // Oficiální výsledky (#337): kontrola hlavním rozhodčím a zveřejnění.
  | "results.official_checked"
  | "results.official_published"
  | "results.official_republished"
  | "raceday.dnf_set"
  | "raceday.dnf_cleared"
  | "raceday.onsite_after_race"
  // Evidence startu (#203): ruční zápis / smazání adminem a hromadné vyčištění ročníku.
  | "raceday.start_set"
  | "raceday.start_deleted"
  | "raceday.starts_cleared"
  // Přepnutí OFeed mezi testovací a ostrou akcí (Q33).
  | "raceday.ofeed_profile"
  // Testovací běh nad produkcí (#186): spuštění a ukončení s automatickým úklidem (snímek dat).
  | "raceday.test_started"
  | "raceday.test_ended"
  // Změny přihlášek od přihlašujících (#130) – podklad pro denní souhrn pořadateli.
  | "entry.created"
  | "entry.runner_added"
  | "entry.runner_removed"
  | "entry.runner_created"
  | "entry.club_created"
  | "entry.header_changed"
  | "entry.line_club_changed"
  | "entry.cancelled"
  | "entry.late_submitted"
  // Admin u odeslané nezaplacené pozdní přihlášky: lhůta +60 min (detail před / po).
  | "entry.late_extended"
  // Rychlá nabídka na /prihlasky (MD-31): přihlašující skryl / vrátil běžce, cíl `user:<id>`,
  // detail = id a jméno běžce. Jen preference účtu, mimo denní souhrn změn přihlášek.
  | "account.quick_hidden"
  | "account.quick_restored"
  // Propojení účtu s ID běžce (žádost, schválení, ruční správa, auto-spárování).
  | "user.runner_claimed"
  | "user.runner_claim_cancelled"
  | "user.runner_link_approved"
  | "user.runner_link_rejected"
  | "user.runner_link_set"
  | "user.runner_link_cleared"
  | "user.runner_auto_paired"
  // Závodní kancelář (#207): prodejky a ceník. Spárování z Fio je v mcvv_bank_tx (bez auditu).
  | "sale.created"
  | "sale.paid_cash"
  | "sale.paid_bank_manual"
  | "sale.paid_qr_manual"
  | "sale.cancelled"
  // E-mailová účtenka k prodejce (#223).
  | "sale.receipt_sent"
  // Otevřený košík (#378): přidání / úprava / odebrání řádku, „K platbě“ a návrat do košíku.
  | "sale.line_added"
  | "sale.line_changed"
  | "sale.line_removed"
  | "sale.checkout"
  | "sale.reopened"
  // Dotazy z kontaktního formuláře (#205).
  | "contact_question.replied"
  | "contact_question.status"
  | "sale_item.created"
  | "sale_item.updated"
  // Ruční sloučení id klubů (#104). `club.merge` přepisuje data (Q45), detail = stav před
  // sloučením (ClubMergeAuditDetail). `club.unmerged` jen ve starých záznamech (sloučení 1.4.0).
  | "club.merge"
  | "club.merge_rejected"
  | "club.merge_restored"
  // Úklid sirotků v číselníku klubů (#193), detail = smazané řádky cis_klub
  // (OrphanCleanupAuditDetail) pro ruční obnovení.
  | "club.orphan_cleanup"
  // Sloučení duplicitních běžců (#261), detail = úplný stav před sloučením (smazaný běžec
  // a všechny jeho přepsané řádky) pro ruční obnovu; akce „vrátit“ není (jako u klubů).
  | "runner.merge"
  // Smazání běžce bez navázaných dat: jednotlivě z detailu (`runner.deleted`, cíl
  // `runner:<id>`) a hromadný úklid sirotků (`runner.orphan_cleanup`); detail = smazané
  // řádky cis_bezec (RunnerDeleteAuditDetail) pro ruční obnovení.
  | "runner.deleted"
  | "runner.orphan_cleanup"
  // Profilové fotky běžců: hromadné přegenerování, ruční/auto nastavení, zámek, smazání.
  | "runner.portrait_batch"
  | "runner.portrait_set"
  | "runner.portrait_lock"
  | "runner.portrait_deleted"
  // Denní limit e-mailů v Nastavení (#190), detail = před / po.
  | "settings.mail_limit"
  // Citlivé ruční zásahy v administraci (#107), detail = stav před / po (`diffFields`).
  // Změna pohlaví běžce = změna id v cis_bezec (#103), detail = staré / nové id a dotčené řádky.
  | "runner.sex_changed"
  // Státní příslušnost běžce (#200) změněná pořadatelem, detail = `diffFields` (nationality).
  | "runner.nationality_changed"
  // Změna jména běžce (#198), detail = staré / nové jméno, režim a přepsané řádky ročníků
  // (rok, tabulka, původní bezec_name) pro ruční vrácení.
  | "runner.name_changed"
  | "registration.updated"
  | "registration.confirmed"
  | "payment.created"
  | "payment.updated"
  | "payment.deleted"
  // Bankovní pohyby (Fio) vyřízené ručně: označení bez platby a vrácení přeplatku.
  | "bank_tx.ignored"
  | "bank_tx.refunded"
  // Platby na zrušenou přihlášku vráceny (auto-zrušení po lhůtě doplatku).
  | "entry.refunded"
  | "edition.created"
  | "edition.updated"
  // Termíny a startovné ročníku (mcvv_prihl_slot + nastavení doplatku a závodní kanceláře).
  | "edition.slots_updated"
  // Kategorie včetně startovného a rekordu; klub = název v číselníku pro (id, rok).
  | "category.updated"
  | "club.updated"
  // Uložení Nastavení: změněné klíče mcvv_setting (zveřejnění startovky, URL výsledků…).
  | "settings.changed"
  // P7: nastavení mimo stránku Nastavení (diff klíčů jako settings.changed).
  | "raceday.setup_changed"
  | "raceday.starter_settings_changed"
  | "raceday.testmode_config_changed"
  | "raceday.testmode_started"
  | "raceday.testmode_ended"
  | "raceday.testmode_cleaned"
  | "raceday.testmode_onsite"
  | "raceday.resultboard_changed"
  // P7: newsletter – rozeslání, opakování selhaných, smazání konceptu.
  | "newsletter.started"
  | "newsletter.retried"
  | "newsletter.deleted"
  // P8: editor oprávnění rolí (platná úroveň před / po pro každou buňku).
  | "permissions.changed"
  | "permissions.reset"
  // Náhled administrace očima jiné role (jen admin): zapnutí a ukončení, detail = role.
  | "permissions.view_as_started"
  | "permissions.view_as_ended"
  // Startovka (#107): ruční číslo, prohození, zámek, uložení návrhu. Cíl
  // `startlist:<rok>/<bezec>` nebo `startlist:<rok>`; detail `changes` (u více řádků klíče
  // `<bezec>.bib` / `.locked`). Skupiny startu nahradil spec. start „spolu s“ (Q225) – starší
  // záznamy `startlist.group_created` / `group_deleted` v logu zůstávají jen pro historii.
  | "startlist.bib_set"
  // Rezervní čísla pro dohlášky na místě (vygenerování / změna počtu), cíl `startlist:<rok>`.
  | "startlist.reserve_set"
  | "startlist.bibs_swapped"
  | "startlist.lock_changed"
  | "startlist.proposal_applied"
  // Potvrzení / uložení nalosování (zatím neveřejně), cíl `startlist:<rok>`.
  | "startlist.draw_confirmed"
  // Samostatné zveřejnění startovky na webu, cíl `startlist:<rok>`.
  | "startlist.published"
  // Spec. start běžce (pořadatel / brzy / pozdě / spolu s), cíl `startlist:<rok>/<bezec>`.
  | "startlist.special_set"
  | "startlist.special_cleared"
  // E-maily ze startovní listiny: ostrá fronta a testovací náhled adminovi.
  | "startlist.emails_queued"
  | "startlist.email_previewed"
  // Oficiální výsledkové e-maily a e-maily fotogalerie: ostrá fronta a náhled adminovi.
  | "results.emails_queued"
  | "results.email_previewed"
  // Zkušební e-maily s ukázkovými daty (výsledky, doběh), vždy jen na adresu admina.
  | "results.email_sample_previewed"
  | "finish.email_previewed"
  | "photos.emails_queued"
  | "photos.email_previewed"
  | "christmas.emails_queued"
  | "christmas.email_previewed"
  | "silvestr.emails_queued"
  | "silvestr.email_previewed"
  // Partneři (#107), cíl `partner:<id>`. Smazání = deaktivace (řádek zůstává).
  | "partner.created"
  | "partner.updated"
  | "partner.deactivated";

/** Kdo akci provedl. Účet nemusí existovat (např. automatický job: id null). */
export type AuditActor = Pick<SessionUser, "email" | "role"> & { id: number | null };

type Db =
  | (Pick<PrismaClient, "auditLog"> & Partial<Pick<PrismaClient, "auditMeta" | "userRoleGrant">>)
  | Prisma.TransactionClient;

/** Role aktéra pro `actor_roles`: z `mcvv_user_role`, jinak jeho jediná role. */
async function actorRoles(db: Db, actor: AuditActor): Promise<string[]> {
  if (actor.id !== null && db.userRoleGrant) {
    const rows = await db.userRoleGrant.findMany({
      where: { userId: actor.id },
      select: { role: true },
    });
    if (rows.length) return rows.map((row) => row.role).sort();
  }
  return [actor.role];
}

/**
 * Metadata do `mcvv_audit_meta` (P7). Selhání nesmí shodit vlastní změnu ani audit:
 * chyba se jen zaloguje (MySQL transakce po chybě jednoho příkazu pokračuje).
 */
async function writeAuditMeta(
  db: Db,
  auditId: number,
  entry: { actor: AuditActor; action: string; target?: string; meta?: AuditMetaInput },
): Promise<void> {
  if (!db.auditMeta) return;
  try {
    const row = auditMetaRow({
      action: entry.action,
      target: entry.target,
      meta: entry.meta,
      actorRoles: await actorRoles(db, entry.actor),
    });
    await db.auditMeta.create({ data: { auditId, ...row } });
  } catch (error) {
    console.error("[audit] meta write failed", error);
  }
}

/**
 * Zapíše auditní záznam (kdo, kdy, co, na čem, detail). V transakci předejte `tx`,
 * ať se záznam uloží právě tehdy, když se uloží i změna.
 */
export async function writeAudit(
  entry: {
    actor: AuditActor;
    action: AuditAction;
    target?: string;
    detail?: Prisma.InputJsonValue;
    /** Ročník / číslo / entita / zdroj, pokud nejdou odvodit z `target` (P7). */
    meta?: AuditMetaInput;
  },
  db: Db = prisma,
): Promise<void> {
  const created = await db.auditLog.create({
    data: {
      actorUserId: entry.actor.id,
      actorEmail: entry.actor.email,
      actorRole: entry.actor.role,
      action: entry.action,
      target: entry.target ?? null,
      detail: entry.detail,
    },
    select: { id: true },
  });
  await writeAuditMeta(db, created.id, entry);
}

/**
 * Metadata pro přímý zápis automatického jobu (`tx.auditLog.create({ data: { …, meta } })`):
 * pojmenovaný systémový aktér `system:<job>` v `actor_roles`, zdroj `system`.
 */
export function systemAuditMeta(job: string, action: string, target?: string) {
  return { create: auditMetaRow({ action, target, systemJob: job }) };
}
