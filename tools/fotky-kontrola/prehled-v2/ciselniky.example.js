// UKÁZKA ciselniky.js (fiktivní fotografové). Skutečný soubor je v .gitignore. Místa a bloky podia odpovídají číselníkům v DB webu
// (cis_fotka_kde, cis_fotka_autor; zdroj: prisma/seed.ts repa kobchocen/mcvv). id fotografa = klíč v cis_fotka_autor.
window.MCVV_CISELNIKY={"verze":1,"zdroj":"prisma/seed.ts (seedPhotoLocations, seedPhotoAuthors)",
 "kde":[{"id":"A","desc":"Atmosféra","sort":10},{"id":"R","desc":"před startem","sort":20},{"id":"S","desc":"na startu","sort":30},{"id":"T","desc":"na trati","sort":40},
        {"id":"C","desc":"v cíli","sort":50},{"id":"P","desc":"po závodě","sort":60},{"id":"V","desc":"na stupních vítězů","sort":70},{"id":"N","desc":"nerozpoznáno","sort":999}],
 "autori":[{"id":"A","desc":"Fotograf Jedna"},{"id":"B","desc":"Fotograf Dva"}],
 "podium_bloky":[{"n":1,"kategorie":"žáci"},{"n":2,"kategorie":"žákyně"},{"n":3,"kategorie":"dorostenci"},{"n":4,"kategorie":"dorostenky"},{"n":5,"kategorie":"muži nad 70 let"},
   {"n":6,"kategorie":"muži nad 60 let"},{"n":7,"kategorie":"ženy nad 60 let"},{"n":8,"kategorie":"muži nad 50 let"},{"n":9,"kategorie":"ženy nad 50 let"},
   {"n":10,"kategorie":"muži nad 40 let"},{"n":11,"kategorie":"ženy nad 40 let"},{"n":12,"kategorie":"soutěž týmů"},{"n":13,"kategorie":"ženy"},{"n":14,"kategorie":"muži"}]};
