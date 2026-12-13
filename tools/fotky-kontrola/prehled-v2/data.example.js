// UKÁZKA formátu data.js s FIKTIVNÍMI daty (nejsou to skuteční lidé). Skutečný soubor se jmenuje data.js a je v .gitignore.
// Vzniká generátorem (nastroje/build_web.py) z výstupů analýzy fotek a startovky/výsledků ročníku.
window.MCVV_DATA={
 "generated":"2027-12-05 10:00",
 "podium_poradi":["žáci","žákyně","soutěž týmů"],
 "tymy":[{"place":"1","name":"Fiktivní tým","points":"10","finishers":"3","note":""}],
 // roster = všichni přihlášení: c = startovní číslo, n = „Příjmení Jméno“, k = kategorie, r = trvalé ID běžce (první 4 číslice = rok narození), o = klub
 "roster":[
  {"c":1,"n":"Vzorový Alfa","k":"muži","r":"19900001","o":"OK Příklad"},
  {"c":2,"n":"Příkladová Beta","k":"ženy","r":"19950002","o":"OK Příklad"},
  {"c":3,"n":"Testovací Gama","k":"muži nad 40 let","r":"19800003","o":"SK Vzor"}
 ],
 // photos = jedna položka na fotku. soubor = <SLOŽKA FOTOGRAFA>__<název>.jpg (pro složku se odvozuje výchozí fotograf)
 // sekce: auto | kontrola | reid | podium | vyřazené;  stav: auto | ke kontrole | "" (vyřazené)
 // stitky[]: cislo, rid, jmeno, kat, poradi_zleva, zdroj (auto|reid|podium|ručně), jistota 0–1, stav
 "photos":[
  {"soubor":"FOTOGRAF1__IMG_0001.jpg","autor":"A","autor_jmeno":"FOTOGRAF1","cas_opraveny":"2027-12-05T10:41:31+01:00","cas_exif":"10:41:31","serie":1,
   "status":"vybráno","sekce":"auto","stav":"auto","stav_detail":"auto","kde_id":"T","width":800,"height":534,
   "stitky":[{"cislo":1,"rid":"19900001","jmeno":"Vzorový Alfa","kat":"muži","poradi_zleva":1,"zdroj":"auto","jistota":0.9,"stav":"auto"}],
   "reid_kandidati":[],"poznamka":"","podium_blok":null,"duvod":"","orig_nazev":"IMG_0001.JPG"},
  {"soubor":"FOTOGRAF1__IMG_0002.jpg","autor":"A","autor_jmeno":"FOTOGRAF1","cas_opraveny":"2027-12-05T10:42:10+01:00","cas_exif":"10:42:10","serie":2,
   "status":"vybráno","sekce":"reid","stav":"ke kontrole","stav_detail":"re-id návrh (nízká)","kde_id":"T","width":534,"height":800,
   "stitky":[{"cislo":2,"rid":"19950002","jmeno":"Příkladová Beta","kat":"ženy","poradi_zleva":1,"zdroj":"reid","jistota":0.4,"stav":"ke kontrole","reid_uroven":"nízká"}],
   "reid_kandidati":[{"cislo":3,"jmeno":"Testovací Gama","kat":"muži nad 40 let","d":0.61}],"poznamka":"","podium_blok":null,"duvod":"","orig_nazev":"IMG_0002.JPG"},
  {"soubor":"FOTOGRAF2__IMG_0100.jpg","autor":"B","autor_jmeno":"FOTOGRAF2","cas_opraveny":"2027-12-05T13:05:00+01:00","cas_exif":"13:05:00","serie":1,
   "status":"vybráno","sekce":"podium","stav":"ke kontrole","stav_detail":"podium-návrh, blok 1 žáci","kde_id":"V","width":800,"height":534,
   "stitky":[],"reid_kandidati":[],"poznamka":"Vyhlášení blok 1 (žáci); jména nepřiřazena","podium_blok":1,"duvod":"","orig_nazev":"IMG_0100.JPG"},
  {"soubor":"FOTOGRAF2__IMG_0101.jpg","autor":"B","autor_jmeno":"FOTOGRAF2","cas_opraveny":"2027-12-05T10:50:00+01:00","cas_exif":"10:50:00","serie":2,
   "status":"vyřazeno","sekce":"vyřazené","stav":"","stav_detail":"rozmazané","kde_id":"N","width":null,"height":null,
   "stitky":[],"reid_kandidati":[],"poznamka":"","podium_blok":null,"duvod":"rozmazané","orig_nazev":"IMG_0101.JPG"}
 ]
};
