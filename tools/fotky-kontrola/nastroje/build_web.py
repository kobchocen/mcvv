#!/usr/bin/env python3
import json,os,time,csv,shutil,collections,statistics as st
from PIL import Image
os.environ['TZ']='Europe/Prague'; time.tzset()
HOME=os.path.expanduser('~'); W=f'{HOME}/Pictures/MCVV/2026-web'; PIMG=f'{W}/prehled/img'
for d in ('crop','orig'): os.makedirs(f'{PIMG}/{d}',exist_ok=True)
ROS={r['bib']:r for r in json.load(open('roster2026.json'))}
M=json.load(open('manifest_full.json')); ROWS=M['rows']
POD=json.load(open('podium.json')); BLK={b['n']:b for b in POD['blocks']}
META=json.load(open('reid_meta.json'))
RU=json.load(open('reid_unread.json')); PROP={(p['author'],p['file']):p for p in RU['proposals']}
TEAMS=json.load(open('teams_2026.json'))
AL={'MARTIN':'M','ONDRA':'O','PAVEL':'P','VOJTA':'V'}
day0=time.mktime(time.strptime('2026-12-06','%Y-%m-%d'))
def hms(s): a=s.split(':'); return int(a[0])*3600+int(a[1])*60+int(a[2])
def net(n):
    if not n or not n[0].isdigit(): return None
    p=n.split(':'); return int(p[0])*60+int(p[1]) if len(p)==2 else int(p[0])*3600+int(p[1])*60+int(p[2])
for r in ROS.values(): r['s']=day0+hms(r['start']); r['n']=net(r['net'])
first_start=min(r['s'] for r in ROS.values()); last_fin=max(r['s']+(r['n'] or 0) for r in ROS.values())
# podium: frame -> block, pozice
frame_blk={}
for b in POD['blocks']:
    for f in b['frames']: frame_blk[(f['author'],f['file'])]=b['n']
podpos=collections.defaultdict(dict)
for m in META:
    if m['kind']=='pod': podpos[(m['author'],m['file'])][m['pos']]=m['N']
def name(b): return ROS[b]['name']
def conf_label(sc): return round(min(1.0,max(0.0,sc/4.5)),2)
photos=[]
# f (podíl trati) pro kde_id
def frac(r):
    for t in r['tags']:
        if t['level']=='auto':
            b=ROS[t['bib']]
            if b['n']: return ((r['t']+M['calibration'][r['author']]['center'])-b['s'])/b['n']
    return None
byauthor=collections.defaultdict(list)
for r in ROWS:
    f=frac(r); r['_f']=f; r['_tt']=r['t']+M['calibration'][r['author']]['center']
    byauthor[r['author']].append(r)
for au,l in byauthor.items(): l.sort(key=lambda r:r['_tt'])
def near_f(r):
    if r['_f'] is not None: return r['_f']
    c=[x['_f'] for x in byauthor[r['author']] if x['_f'] is not None and abs(x['_tt']-r['_tt'])<=150]
    return st.median(c) if c else None
for r in ROWS:
    a=r['author']; key=(a,r['file']); stem=r['file'].rsplit('.',1)[0]; fn=f"{a}_{stem}.jpg"
    selected=r['status']=='vybráno'; blk=frame_blk.get(key)
    tags=[]; note=''; src_state='auto'
    tt=r['_tt']; iso=time.strftime('%Y-%m-%dT%H:%M:%S+01:00',time.localtime(tt))
    if blk:
        b=BLK[blk]
        if blk==12:
            note='Soutěž týmů (bez štítků běžců): '+'; '.join(f"{t['place']}. {t['name']} ({t['points']} b)" for t in TEAMS[:3])
        elif key in podpos:
            N=max(podpos[key].values()); L=b['left_to_right']
            if len(podpos[key])==N==len(L):
                for i,x in enumerate(L):
                    tags.append(dict(cislo=x['bib'],rid=ROS[x['bib']]['rid'],jmeno=x['name'],kat=b['category'],poradi_zleva=i+1,zdroj='podium',jistota=0.7,stav='ke kontrole'))
        if not tags and blk!=12: note=f"Vyhlášení blok {blk} ({b['category']}); jména nepřiřazena (nečelní záběr)"
        section='podium'; state='ke kontrole'; detail=f'podium-návrh, blok {blk} {b["category"]}'
    else:
        ts=sorted(r['tags'],key=lambda t:t['x'])
        for i,t in enumerate(ts):
            tags.append(dict(cislo=t['bib'],rid=ROS[t['bib']]['rid'],jmeno=t['name'],kat=t['cat'],poradi_zleva=i+1,zdroj='auto',jistota=conf_label(t['score']),stav='auto' if t['level']=='auto' else 'ke kontrole',duvody=t['why']))
        p=PROP.get(key)
        if p and selected:
            top=p['top'][0]
            if not any(x['cislo']==top['bib'] for x in tags):
                tags.append(dict(cislo=top['bib'],rid=ROS[top['bib']]['rid'],jmeno=top['name'],kat=top['cat'],poradi_zleva=1,zdroj='reid',jistota={'vysoká':0.8,'střední':0.6,'nízká':0.4}[p['level']],stav='ke kontrole',reid_uroven=p['level']))
        if not selected: section='vyřazené'; state=''; detail=r['why']
        elif p: section='reid'; state='ke kontrole'; detail=f"re-id návrh ({p['level']})"
        elif r['assign_state']=='auto': section='auto'; state='auto'; detail='auto'
        else: section='kontrola'; state='ke kontrole'; detail=r['assign_state']
    if not selected: section='vyřazené'; state=''; detail=(detail+' | ' if blk else '')+r['why']
    # kde_id
    if blk: kde='V'
    elif tt<first_start-120: kde='R'
    elif r['persons']==0: kde='A'
    else:
        f=near_f(r)
        if tt>last_fin+90: kde='P'
        elif f is None: kde='N'
        elif f<0.05: kde='S'
        elif f>0.93: kde='C'
        else: kde='T'
    im=None; w=h=None
    if selected:
        pth=f'{W}/final/{fn}'
        with Image.open(pth) as I: w,h=I.size
    # thumbs
    for kind,srcdir in (('crop','thumb_crop'),('orig','thumb_orig')):
        s=f"{W}/{srcdir}/{fn}" if selected else f"{HOME}/Pictures/MCVV/2026-poc/_nonsel/{srcdir}/{fn}"
        if os.path.exists(s): shutil.copy(s,f'{PIMG}/{kind}/{fn}')
    cand=[dict(cislo=x['bib'],jmeno=x['name'],kat=x['cat'],d=x['d']) for x in PROP[key]['top']] if key in PROP and selected and not blk else []
    photos.append(dict(soubor=fn,original=f"source/{a}/{r['file']}" if selected else None,orig_nazev=r['file'],autor=AL[a],autor_jmeno=a,cas_opraveny=iso,cas_exif=r['clock'],
        serie=r['series'],status=r['status'],sekce=section,stav=state,stav_detail=detail,kde_id=kde,width=w,height=h,stitky=tags,reid_kandidati=cand,
        poznamka=note,podium_blok=blk,duvod=r['why'],crop=r['cropwhy']))
# stats a výstupy
sel=[p for p in photos if p['status']=='vybráno']
json.dump(dict(rok=2026,vytvoreno=time.strftime('%Y-%m-%d %H:%M:%S %Z'),poznamka='Návrh ke kontrole; nic není nahráno do DB. kde_id: A atmosféra, C cíl, N nerozpoznáno, P po závodě, R před startem, S start, T trať, V stupně vítězů.',
    kalibrace_hodin={k:round(v['center']) for k,v in M['calibration'].items()},podium_poradi=POD['order'],tymy=TEAMS[:3],fotky=photos),open(f'{W}/manifest.json','w'),ensure_ascii=False,indent=1)
def ser(t): return f"{t['cislo']}:{t['rid']}:{t['poradi_zleva']}:{t['zdroj']}:{t['jistota']}:{t['stav']}"
with open(f'{W}/manifest.csv','w',newline='',encoding='utf-8-sig') as f:
    w_=csv.writer(f,delimiter=';'); w_.writerow(['soubor','autor','cas_opraveny','kde_id','width','height','status','sekce','stav','stitky(cislo:rid:poradi_zleva:zdroj:jistota:stav)','poznamka'])
    for p in photos: w_.writerow([p['soubor'],p['autor'],p['cas_opraveny'],p['kde_id'],p['width'] or '',p['height'] or '',p['status'],p['sekce'],p['stav'],' | '.join(ser(t) for t in p['stitky']),p['poznamka']])
with open(f'{W}/manifest_stitky.csv','w',newline='',encoding='utf-8-sig') as f:
    w_=csv.writer(f,delimiter=';'); w_.writerow(['soubor','autor','cislo','id_bezce','jmeno','poradi_zleva','zdroj','jistota','stav','kde_id'])
    for p in sel:
        for t in p['stitky']: w_.writerow([p['soubor'],p['autor'],t['cislo'],t['rid'],t['jmeno'],t['poradi_zleva'],t['zdroj'],t['jistota'],t['stav'],p['kde_id']])
# data.js pro review
rost=[dict(c=r['bib'],n=r['name'],k=r['cat'],r=r['rid'],o=r['club']) for r in sorted(ROS.values(),key=lambda r:r['bib'])]
slim=[]
for p in photos:
    slim.append({k:p[k] for k in ('soubor','autor','autor_jmeno','cas_opraveny','cas_exif','serie','status','sekce','stav','stav_detail','kde_id','width','height','stitky','reid_kandidati','poznamka','podium_blok','duvod','orig_nazev')})
# filtr přehledu podle čísla (prehled-v2): jen běžci ve výsledcích 2026 (cílový čas nebo DNF).
# Seznam je v prehled-v2/vysledky-2026.json (read-only z PROD DB); tady se z něj obnoví vysledky-2026.js, který načítá index.html.
# roster v data.js zůstává úplný (našeptávač štítků, kontrola běžců při importu).
_vj=f'{W}/prehled-v2/vysledky-2026.json'
if os.path.exists(_vj):
    _v=json.load(open(_vj,encoding='utf-8'))
    open(f'{W}/prehled-v2/vysledky-2026.js','w',encoding='utf-8').write('// Běžci ve výsledcích 2026 (cílový čas nebo DNF), read-only z PROD DB. Filtr přehledu podle čísla.\nwindow.MCVV_VYSLEDKY_2026='+json.dumps(_v,ensure_ascii=False)+';\n')
    print('vysledky-2026.js obnoven,',len(_v['cisla']),'čísel ve výsledcích')
else:
    print('POZOR: chybí',_vj,'– přehled podle čísla ukáže všechny přihlášené')
open(f'{W}/prehled/data.js','w',encoding='utf-8').write('window.MCVV_DATA='+json.dumps(dict(roster=rost,photos=slim,generated=time.strftime('%Y-%m-%d %H:%M'),podium_poradi=POD['order'],tymy=TEAMS[:3]),ensure_ascii=False)+';')
c=collections.Counter((p['sekce'],p['stav']) for p in photos); print(c)
print(collections.Counter(p['kde_id'] for p in sel)); print(len(photos),len(sel))
