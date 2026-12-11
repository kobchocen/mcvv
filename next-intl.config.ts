import { defineRouting } from "next-intl/routing";

export default defineRouting({
  locales: ["cs", "en", "de", "pl", "uk"],
  defaultLocale: "cs",
  localePrefix: "always",
  pathnames: {
    "/": "/",
    "/program": "/program",
    "/prihlasky": "/prihlasky",
    // osobní stránka přihlášeného uživatele: profil běžce, účet a e-maily
    "/ucet": "/ucet",
    "/navod": "/navod",
    "/pokyny": "/pokyny",
    "/startovka": "/startovka",
    "/startovka/klub/[slug]": "/startovka/klub/[slug]",
    "/prihlaseni-zavodnici": "/prihlaseni-zavodnici",
    "/prihlaseni-zavodnici/klub/[slug]": "/prihlaseni-zavodnici/klub/[slug]",
    "/kontakt": "/kontakt",
    "/zpravy": "/zpravy",
    "/zpravy/[id]": "/zpravy/[id]",
    "/results": "/results",
    "/vysledky": "/vysledky",
    // veřejné online výsledky v den závodu (náhrada OFeed, Q116)
    "/vysledky/online": "/vysledky/online",
    "/vysledky/online/[kategorie]": "/vysledky/online/[kategorie]",
    "/souteze-tymu": "/souteze-tymu",
    "/statistiky": "/statistiky",
    "/statistiky/historie": "/statistiky/historie",
    "/statistiky/[slug]": "/statistiky/[slug]",
    "/bezec/[id]": "/bezec/[id]",
    // souboj dvou běžců (noindex)
    "/bezec/[id]/souboj/[id2]": "/bezec/[id]/souboj/[id2]",
    // seznam a profily klubů (#105) a jejich sloučení v adminu (#104)
    "/kluby": "/kluby",
    "/kluby/seznam": "/kluby/seznam",
    "/kluby/[slug]": "/kluby/[slug]",
    "/fotogalerie": "/fotogalerie",
    // trvalý odkaz na fotku pro sdílení (Q426)
    "/fotogalerie/foto/[id]": "/fotogalerie/foto/[id]",
    "/prihlaseni": "/prihlaseni",
    "/registrace": "/registrace",
    "/overeni": "/overeni",
    "/zapomenute-heslo": "/zapomenute-heslo",
    "/obnova-hesla": "/obnova-hesla",
    "/zalozeni-uctu": "/zalozeni-uctu",
    "/admin": "/admin",
    "/admin/nastaveni": "/admin/nastaveni",
    "/admin/partneri": "/admin/partneri",
    "/admin/partneri/novy": "/admin/partneri/novy",
    "/admin/partneri/[id]": "/admin/partneri/[id]",
    "/admin/rocniky": "/admin/rocniky",
    "/admin/rocniky/novy": "/admin/rocniky/novy",
    "/admin/rocniky/[id]": "/admin/rocniky/[id]",
    "/admin/ciselniky": "/admin/ciselniky",
    "/admin/ciselniky/bezci": "/admin/ciselniky/bezci",
    "/admin/ciselniky/bezci/[id]": "/admin/ciselniky/bezci/[id]",
    "/admin/ciselniky/kategorie": "/admin/ciselniky/kategorie",
    "/admin/ciselniky/kluby": "/admin/ciselniky/kluby",
    "/admin/ciselniky/kluby/slouceni": "/admin/ciselniky/kluby/slouceni",
    "/admin/ciselniky/kluby/sirotci": "/admin/ciselniky/kluby/sirotci",
    "/admin/ciselniky/bezci/slouceni": "/admin/ciselniky/bezci/slouceni",
    "/admin/ciselniky/bezci/sirotci": "/admin/ciselniky/bezci/sirotci",
    "/admin/prihlasky": "/admin/prihlasky",
    "/admin/startovka": "/admin/startovka",
    "/admin/startovka/emaily": "/admin/startovka/emaily",
    "/admin/newsletter": "/admin/newsletter",
    "/admin/newsletter/novy": "/admin/newsletter/novy",
    "/admin/newsletter/[id]": "/admin/newsletter/[id]",
    "/admin/platby": "/admin/platby",
    "/admin/tisk": "/admin/tisk",
    "/admin/tisky": "/admin/tisky",
    "/admin/zpravy": "/admin/zpravy",
    "/admin/zpravy/[id]": "/admin/zpravy/[id]",
    "/admin/zpravy/dotazy": "/admin/zpravy/dotazy",
    "/admin/zpravy/dotazy/[id]": "/admin/zpravy/dotazy/[id]",
    "/admin/uzivatele": "/admin/uzivatele",
    "/admin/uzivatele/propojeni": "/admin/uzivatele/propojeni",
    "/admin/audit": "/admin/audit",
    "/admin/maily": "/admin/maily",
    // editor oprávnění rolí (P8, jen při zapnutém permissions.v2)
    "/admin/opravneni": "/admin/opravneni",
    "/admin/den-zavodu": "/admin/den-zavodu",
    // rozcestníky obrazovek dne závodu a závodní kanceláře
    "/admin/obrazovky": "/admin/obrazovky",
    "/admin/kancelar": "/admin/kancelar",
    // po závodě: tombola (#128)
    "/admin/po-zavode": "/admin/po-zavode",
    // e-maily po dokončení fotogalerie (pod Po závodě)
    "/admin/po-zavode/emaily": "/admin/po-zavode/emaily",
    // závodní kancelář: pokladna a prodejky (#207)
    "/kancelar": "/kancelar",
    "/kancelar/prodejky": "/kancelar/prodejky",
    "/kancelar/prodejky/[id]": "/kancelar/prodejky/[id]",
    "/kancelar/polozky": "/kancelar/polozky",
    "/newsletter/odhlasit": "/newsletter/odhlasit",
    "/admin/prihlasky/[rok]/[id]": "/admin/prihlasky/[rok]/[id]",
    "/admin/prihlasky/spec-starty": "/admin/prihlasky/spec-starty",
    // den závodu: živé mezičasy (#120, #121)
    "/admin/den-zavodu/zive": "/admin/den-zavodu/zive",
    "/admin/den-zavodu/test-rezim": "/admin/den-zavodu/test-rezim",
    "/admin/den-zavodu/zive/casy": "/admin/den-zavodu/zive/casy",
    // cíl: párování stopek a čísel (#252)
    "/admin/den-zavodu/zive/cil": "/admin/den-zavodu/zive/cil",
    // oficiální výsledky: kontrola rozhodčím a zveřejnění (#337)
    "/admin/den-zavodu/vysledky": "/admin/den-zavodu/vysledky",
    "/admin/den-zavodu/vysledky/emaily": "/admin/den-zavodu/vysledky/emaily",
    "/admin/den-zavodu/vysledky/email-po-dobehu": "/admin/den-zavodu/vysledky/email-po-dobehu",
    // přehled trati pro šéfa trati (#316)
    "/admin/den-zavodu/trat": "/admin/den-zavodu/trat",
    // evidence startu (#203)
    "/admin/den-zavodu/start": "/admin/den-zavodu/start",
    // startovka jen pro čtení pro Mezičasy a Cíl – čísla (za testu startovka testu)
    "/admin/den-zavodu/startovka": "/admin/den-zavodu/startovka",
    "/mezicasy": "/mezicasy",
    // cíl: stanice Stopky a Čísla (#252)
    "/cil": "/cil",
    "/mezicasy/speaker": "/mezicasy/speaker",
    "/start": "/start",
    // předstartér: fronta koridoru na mobilu (#379)
    "/predstarter": "/predstarter",
    // Předstart (#376, tablet) a Doběh (#377, monitor za cílem) – jen přihlášení
    "/predstart": "/predstart",
    "/dobeh": "/dobeh",
    // velké obrazovky v cíli – náhrada OFB (jen přihlášení s screens.resultboard)
    "/resultboard": "/resultboard",
    "/resultboard/[tv]": "/resultboard/[tv]",
  },
});
