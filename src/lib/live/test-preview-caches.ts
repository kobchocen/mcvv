/**
 * Sdílené cache snímků testovacího náhledu (`?test=1`): data testu B+ (ročník 9026), každá
 * zvlášť od veřejných cache, takže se test a ostrá data nikdy nesmíchají. Bez běžícího testu
 * je tělo `null`. Vydávají je jen API a stránky náhledu po ověření přihlášení
 * (`getTestPreviewContext` / `testPreviewApiContext`), veřejné výstupy je nepoužívají.
 */
import { getLiveRaceContext } from "@/lib/testmode/run";

import { encodeOnline } from "./online-results-core";
import { loadTestPreviewSnapshot, ONLINE_RESULTS_CACHE_MS } from "./online-results";
import { loadSpeakerSnapshot, SPEAKER_CACHE_MS } from "./speaker";
import { createBodyCache } from "./speaker-cache";

/** Online výsledky a resultboard v náhledu. */
export const testPreviewOnlineCache = createBodyCache(async () => {
  const snapshot = await loadTestPreviewSnapshot(await getLiveRaceContext());
  return snapshot ? encodeOnline(snapshot) : null;
}, ONLINE_RESULTS_CACHE_MS);

/** Speaker v náhledu. */
export const speakerTestCache = createBodyCache(async () => {
  const ctx = await getLiveRaceContext();
  return ctx.testRunId == null ? null : loadSpeakerSnapshot(new Date(), ctx);
}, SPEAKER_CACHE_MS);
