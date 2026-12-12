(function(){
'use strict';
var D=window.MCVV_DATA, P=D.photos, KEY='mcvv2026-review-v1';
var SECS=[
 {id:'kontrola',title:'Ke kontrole',desc:'Číslo nepřečteno, slabá shoda, neúplné nebo celky. Potvrď, změň nebo smaž štítek.'},
 {id:'reid',title:'Re-id návrhy',desc:'Osoba bez přečteného čísla, návrh podle vzhledu a času. Jen návrh – klikni na kandidáta, pokud sedí.'},
 {id:'podium',title:'Podium',desc:'Vyhlášení: pořadí kategorií potvrzeno, jména zleva podle umístění (2–1–3, ženy/muži 4–2–1–3–5). Zkontroluj osoby.'},
 {id:'auto',title:'Auto (rychlý průchod)',desc:'Číslo + zdroje + čas/start sedí. Projdi rychle; kdyby něco nesedělo, oprav.'},
 {id:'vyr',title:'Vyřazené / duplikáty',desc:'Nezvolené snímky série a vyřazené (rozmazané/expozice). Tlačítkem „Vrátit“ je zařadíš zpět.'}
];
function secOf(p){return p.sekce==='vyřazené'?'vyr':p.sekce;}
var ROS={}; D.roster.forEach(function(r){ROS[r.c]=r;});
// ---------- filtr přehledu podle čísla: jen běžci ve výsledcích 2026 (cílový čas nebo DNF), viz vysledky-2026.js/.json ----------
// D.roster zůstává úplný (našeptávač štítků, ROS, kontrola běžců při importu); filtruje se jen seznam v pohledu „podle čísla“.
var VYSLEDKY=(function(){var v=window.MCVV_VYSLEDKY_2026;if(!v||!Array.isArray(v.cisla)||!v.cisla.length)return null;var s={};v.cisla.forEach(function(c){s[c]=1;});return s;})();
var ROSTER_BIB=VYSLEDKY?D.roster.filter(function(r){return VYSLEDKY[r.c];}):D.roster;
var S={}; try{S=JSON.parse(localStorage.getItem(KEY)||'{}')||{};}catch(e){S={};}
var BYFILE={}; P.forEach(function(p,i){p._i=i;BYFILE[p.soubor]=p;});
// ---------- ID fotky na webu mcvv.org (PROD), mapa soubor → id z prod_ids.js (obnova: ~/tmp-wt/_blok2/obnov-prod-ids.sh) ----------
var PROD_IDS=(window.MCVV_PROD_IDS&&typeof window.MCVV_PROD_IDS==='object')?window.MCVV_PROD_IDS:{};
function webId(p){var v=PROD_IDS[p.soubor];return (v==null||v==='')?null:v;}
function webIdHTML(p){var id=webId(p);return id==null?'':'<span class="webid" title="ID fotky na webu mcvv.org">web #'+esc(id)+'</span>';}
var EDIT=null, F={stav:'all',aut:{M:1,O:1,P:1,V:1,S:1,T:1},q:'',origAuto:false};
function esc(s){return String(s==null?'':s).replace(/[&<>"']/g,function(c){return {'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c];});}
function norm(s){return String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();}
function clone(o){return JSON.parse(JSON.stringify(o));}
function save(){try{localStorage.setItem(KEY,JSON.stringify(S));var n=Object.keys(S).length;var el=document.getElementById('saved');if(el)el.textContent='uloženo lokálně ('+n+' fotek) '+new Date().toLocaleTimeString('cs-CZ');}catch(e){var el2=document.getElementById('saved');if(el2)el2.textContent='POZOR: localStorage nelze zapsat – stáhni opravy';}}
function entry(p){if(!S[p.soubor])S[p.soubor]={tags:clone(p.stitky),inc:null,rev:false};return S[p.soubor];}
function tagsOf(p){return S[p.soubor]?S[p.soubor].tags:p.stitky;}
function included(p){var e=S[p.soubor];if(e&&e.inc!==null&&e.inc!==undefined)return !!e.inc;return p.status==='vybráno';}
function changed(p){var e=S[p.soubor];if(!e)return false;return JSON.stringify(e.tags)!==JSON.stringify(p.stitky);}
function parseBib(str){
  str=String(str||'').trim(); if(!str)return null;
  var m=str.match(/^(\d{1,4})\b/); if(m){var r=ROS[parseInt(m[1],10)];return r||null;}
  var q=norm(str.replace(/\s*[–-].*$/,'')); var hit=D.roster.filter(function(r){return norm(r.n).indexOf(q)>=0;});
  return hit.length===1?hit[0]:null;
}
function mkTag(r,zdroj,stav,pos){return {cislo:r.c,rid:r.r,jmeno:r.n,kat:r.k,poradi_zleva:pos,zdroj:zdroj,jistota:1,stav:stav};}
function lab(r){return r.c+' – '+r.n+' ('+r.k+')';}
// ---------- render
function tagHTML(p,t,i){
  var cls='tag z-'+esc(t.zdroj)+(t.smazano?' del':'')+((t.stav==='potvrzeno'||t.stav==='změněno'||t.stav==='přidáno')&&!t.smazano?' ok':'');
  var h='<li class="'+cls+'" data-t="'+i+'">';
  if(EDIT&&EDIT.f===p.soubor&&EDIT.i===i){
    h+='<input class="edit" placeholder="číslo nebo jméno" value="'+esc(t.cislo)+'" data-edit="1"><button data-act="applyedit" data-t="'+i+'">OK</button><button data-act="canceledit">zrušit</button>';
  } else {
    h+='<b>č.'+esc(t.cislo)+'</b> <span>'+esc(t.jmeno)+'</span> <small>'+esc(t.kat||'')+' · '+esc(t.zdroj)+(t.jistota!=null&&t.zdroj!=='ručně'?' '+Math.round(t.jistota*100)+' %':'')+' · '+esc(t.stav)+'</small>';
    h+=' <label>zleva <input class="pos" type="number" min="1" max="9" value="'+esc(t.poradi_zleva==null?'':t.poradi_zleva)+'" data-act="pos" data-t="'+i+'"></label>';
    h+=' <button data-act="ok" data-t="'+i+'" title="potvrdit">✓</button><button data-act="chg" data-t="'+i+'" title="změnit číslo">✎</button><button data-act="del" data-t="'+i+'" title="'+(t.smazano?'vrátit štítek':'smazat štítek')+'">'+(t.smazano?'↺':'✕')+'</button>';
  }
  return h+'</li>';
}
function cardHTML(p){
  var e=S[p.soubor],inc=included(p),tags=tagsOf(p),f=encodeURIComponent(p.soubor);
  var cls='card sec-'+secOf(p)+(inc?'':' excl')+(e&&e.rev?' rev':'')+(F.origAuto?' showorig':'');
  var stBadge=p.status!=='vybráno'?'<span class="badge b-vyr">'+esc(p.status)+'</span>':'<span class="badge b-'+(p.stav==='auto'?'auto':'kontrola')+'">'+esc(p.stav_detail||p.stav)+'</span>';
  var h='<article class="'+cls+'" id="c'+p._i+'" data-i="'+p._i+'">';
  h+='<div class="imgs">'+cropThumbHTML(p,f)+'<img class="orig" loading="lazy" decoding="async" src="img/orig/'+f+'" data-full="img/orig/'+f+'" alt="originál"></div>';
  h+='<div class="meta"><span><b>'+esc(p.orig_nazev)+'</b></span><span title="složka '+esc(p.autor_jmeno)+'">'+esc(AUT_DESC[autOf(p)]||autOf(p))+'</span><span>'+esc(p.cas_opraveny.slice(11,19))+'</span><span>kde: <b>'+esc(p.kde_id)+'</b></span><span>série '+esc(p.serie)+'</span>'+webIdHTML(p)+stBadge+(p.width?'<span>'+p.width+'×'+p.height+'</span>':'')+(inc?'':'<span class="badge b-vyr">vyřazeno</span>')+'</div>';
  if(p.poznamka)h+='<div class="note">'+esc(p.poznamka)+'</div>';
  if(p.status!=='vybráno'&&p.duvod)h+='<div class="meta">'+esc(p.duvod)+'</div>';
  h+='<ul class="tags">'+(tags.length?tags.map(function(t,i){return tagHTML(p,t,i);}).join(''):'<li class="none">žádný štítek</li>')+'</ul>';
  if(p.reid_kandidati&&p.reid_kandidati.length){h+='<div class="cand">kandidáti re-id: '+p.reid_kandidati.map(function(c){return '<button data-act="cand" data-c="'+c.cislo+'" title="'+esc(c.kat)+' d='+c.d+'">č.'+c.cislo+' '+esc(c.jmeno)+'</button>';}).join('')+'</div>';}
  h+='<div class="add"><input placeholder="přidat štítek: číslo nebo jméno" data-add="1"><button data-act="add">+ štítek</button></div>';
  h+='<div class="acts"><button data-act="allok">✓ všechny štítky OK</button>'+(inc?'<button data-act="excl" class="warn">Vyřadit fotku</button>':'<button data-act="incl">Vrátit fotku</button>')+(e?'<button data-act="undo">zrušit moje změny</button>':'')+'</div>';
  h=v2Decorate(p,h);
  return h+'</article>';
}
function cardEl(p){return document.getElementById('c'+p._i);}
function hostOf(btn){return btn.closest('article.card')||btn.closest('.rpi');}
var BIB_T=null;   // čekající odložené překreslení pohledu podle čísla (max. jedno)
function rerenderBibKeepScroll(){if(V.view!=='cislo')return;if(BIB_T){clearTimeout(BIB_T);BIB_T=null;}var y=window.scrollY,ae=document.activeElement,foc=null;
  if(EDIT){var h=ae&&ae.closest?ae.closest('.rpi'):null;
    if(h&&ae.matches('input.edit'))foc={i:h.dataset.i,v:ae.value,s:ae.selectionStart};
    else if(!h){var pe=BYFILE[EDIT.f];if(pe)foc={i:String(pe._i),v:null,s:null};}}
  renderBib();applyAll();window.scrollTo(window.scrollX,y);
  if(foc){var n=document.querySelector('.rpi[data-i="'+foc.i+'"] input.edit');if(n){if(foc.v!=null)n.value=foc.v;n.focus();try{n.setSelectionRange(foc.s,foc.s);}catch(e){}}}}
function refreshBibLater(){if(V.view!=='cislo'||BIB_T)return;BIB_T=setTimeout(function(){BIB_T=null;rerenderBibKeepScroll();},0);}
function rerender(p){refreshBibLater();var el=cardEl(p);if(!el)return;var t=document.createElement('div');t.innerHTML=cardHTML(p);var n=t.firstChild;n.className=n.className+(el.classList.contains('hide')?' hide':'');el.replaceWith(n);var cp=document.getElementById('v'+p._i);if(cp){var m2=document.createElement('div');m2.innerHTML=cardInView(p);cp.replaceWith(m2.firstChild);}applyOne(p);stats();}
// ---------- filtry
// dotaz = čisté číslo s 5+ číslicemi (volitelně „#“ nebo „web #“), které je ID fotky na webu → jen tato fotka, bez ohledu na filtry
var WEBIDX=null, IDQ={q:null,r:null};
function webIdIndex(){   // první fotka v pořadí P pro dané ID z webu (PROD_IDS se za běhu nemění)
  if(WEBIDX)return WEBIDX;WEBIDX={};
  P.forEach(function(p){var w=webId(p);if(w==null)return;var k=+w;if(isNaN(k))return;if(!Object.prototype.hasOwnProperty.call(WEBIDX,k))WEBIDX[k]=p;});
  return WEBIDX;
}
function idQueryPhoto(){
  if(IDQ.q===F.q)return IDQ.r;
  var q=String(F.q||'').trim().replace(/^web\s*/i,'').replace(/^#\s*/,'').trim(), hit=null;
  if(/^\d{5,}$/.test(q)){var n=+q;hit=webIdIndex()[n]||null;}
  IDQ.q=F.q;IDQ.r=hit;
  return hit;
}
// přesný název souboru (soubor nebo orig_nazev) nebo jméno ve štítku → obejít „skrýt už nahrané“ a filtr fotografů
function exactFind(p){
  var q=norm(String(F.q||'').trim()); if(!q)return false;
  if(norm(p.soubor)===q||norm(p.orig_nazev)===q)return true;
  if(/^\d+$/.test(q))return false;
  return tagsOf(p).some(function(t){return norm(t.jmeno).indexOf(q)>=0;});
}
function visible(p){
  var idp=idQueryPhoto();
  if(idp)return p===idp;
  var ex=exactFind(p);
  if(!ex&&!F.aut[autOf(p)])return false;
  var e=S[p.soubor],inc=included(p);
  if(!inc&&F.stav!=='vyr'&&F.stav!=='vyrauto')return false; // vyřazené (mnou i automaticky) jen ve filtrech vyřazených
  switch(F.stav){
    case 'kontrola':if(p.stav!=='ke kontrole')return false;break;
    case 'auto':if(p.stav!=='auto')return false;break;
    case 'nezkontr':if(p.stav!=='ke kontrole'||(e&&e.rev))return false;break;
    case 'zkontr':if(!(e&&e.rev))return false;break;
    case 'zmen':if(!changed(p))return false;break;
    case 'vyr':if(!(e&&e.inc===false))return false;break;
    case 'vyrauto':if(inc||(e&&e.inc===false))return false;break;
    case 'bezc':if(activeTags(p).length!==0)return false;break;
    case 'vrac':if(!(e&&e.inc===true&&p.status!=='vybráno'))return false;break;
  }
  if(!v2Visible(p,ex))return false;
  if(F.q){var q=norm(F.q),hay=norm(p.soubor+' '+p.orig_nazev+' '+tagsOf(p).map(function(t){return t.cislo+' '+t.jmeno;}).join(' '));if(hay.indexOf(q)<0)return false;}
  return true;
}
var BIBMAP={};   // index fotky -> prvky .rpi v pohledu podle čísla (plní renderBib), aby se nehledalo přes celé DOM
function applyOne(p,vis){var v=(vis===undefined)?visible(p):vis;var el=cardEl(p);if(el)el.classList.toggle('hide',!v);var cp=document.getElementById('v'+p._i);if(cp)cp.classList.toggle('hide',!v);
  var rs=BIBMAP[p._i];if(rs)rs.forEach(function(r){r.classList.toggle('rhide',!v);});}
function applyAll(){
  var VIS=new Array(P.length);
  P.forEach(function(p){var v=visible(p);VIS[p._i]=v;applyOne(p,v);});
  SECS.forEach(function(s){var c=0,t=0;P.forEach(function(p){if(secOf(p)===s.id){t++;if(VIS[p._i])c++;}});var el=document.getElementById('cnt-'+s.id);if(el)el.textContent=c+'/'+t;var nv=document.getElementById('nv-'+s.id);if(nv)nv.textContent=c+'/'+t;});
  stats();
}
// ---------- počítadlo „zbývá projít“ (jen čtení stavu; přepočítá se při každém stats(), tj. po každé akci a po načtení) ----------
var PROD_N=(function(){var n=0;for(var k in PROD_IDS)if(Object.prototype.hasOwnProperty.call(PROD_IDS,k))n++;return n;})();
function remainingCounts(){
  var inc=0,up=0,exc=0;
  P.forEach(function(p){
    if(!included(p)){exc++;return;}           // zahrnuto = stejně jako export (included)
    inc++;
    if(webId(p)!=null)up++;                    // nahráno = zahrnutá fotka se záznamem v prod_ids.js
  });
  return {n:inc-up,inc:inc,up:up,exc:exc,prod:PROD_N};
}
function remainingHTML(){
  var c=remainingCounts();
  var note=(c.up!==c.prod)?' · pozor: v prod_ids.js je '+c.prod+' nahraných (nahraná fotka je teď vyřazená nebo chybí v datech)':'';
  return '<span class="pg-old pg-zbyva">zbývá projít '+c.n+' (zahrnuto '+c.inc+' · nahráno '+c.up+' · vyřazeno '+c.exc+')'+note+'</span>';
}
function stats(){
  var tot=0,rev=0;P.forEach(function(p){if(p.stav==='ke kontrole'){tot++;var e=S[p.soubor];if(e&&e.rev)rev++;}});
  var zar=0,schv=0,nahr=0,nahrL=0,nahrP=0,ceka=0;
  P.forEach(function(p){if(!included(p))return;zar++;
    var l=upYes(p,'lokal'),r=upYes(p,'stg');
    if(pripOf(p)==='pripraveno')schv++;
    if(l||r)nahr++;
    if(l)nahrL++; if(r)nahrP++;
    if(pripOf(p)==='pripraveno'&&!(l||r))ceka++;});
  var el=document.getElementById('prog');
  if(el)el.innerHTML='<b class="pg-main">nahráno '+nahr+' (lokál '+nahrL+' / PROD '+nahrP+') · schváleno, čeká na nahrání '+ceka+' · z '+zar+' zařazených</b>'+
    '<span class="pg-old">kontrola štítků: zkontrolováno '+rev+' / '+tot+' ke kontrole · změněno štítků u '+P.filter(changed).length+' · vyřazeno mnou '+P.filter(function(p){var e=S[p.soubor];return e&&e.inc===false;}).length+' · vráceno '+P.filter(function(p){var e=S[p.soubor];return e&&e.inc===true&&p.status!=='vybráno';}).length+'</span>';
    el.innerHTML+=remainingHTML();
}
// ---------- build
function build(){
  var main=document.getElementById('main'),nav=document.getElementById('nav');
  document.getElementById('roster').innerHTML=D.roster.map(function(r){return '<option value="'+esc(lab(r))+'"></option>';}).join('');
  document.getElementById('gen').textContent='data '+D.generated+' · '+P.length+' fotek';
  nav.innerHTML=SECS.map(function(s){return '<a href="#s-'+s.id+'">'+esc(s.title)+' <span id="nv-'+s.id+'"></span></a>';}).join('');
  main.innerHTML=SECS.map(function(s){return '<section id="s-'+s.id+'"><h2>'+esc(s.title)+' <small id="cnt-'+s.id+'"></small></h2><p>'+esc(s.desc)+'</p><div class="grid" id="g-'+s.id+'"></div></section>';}).join('');
  SECS.forEach(function(s){
    var list=P.filter(function(p){return secOf(p)===s.id;});
    if(s.id==='podium')list.sort(function(a,b){return (a.podium_blok||0)-(b.podium_blok||0)||a.cas_opraveny.localeCompare(b.cas_opraveny);});
    else list.sort(function(a,b){return a.cas_opraveny.localeCompare(b.cas_opraveny)||a.soubor.localeCompare(b.soubor);});
    var g=document.getElementById('g-'+s.id),i=0,lastBlk=null;
    function chunk(){
      var html='',n=0;
      while(i<list.length&&n<150){var p=list[i++];n++;
        if(s.id==='podium'&&p.podium_blok!==lastBlk){lastBlk=p.podium_blok;html+='<h3 class="blk">Blok '+p.podium_blok+' – '+esc(p.stav_detail.replace(/^podium-návrh, blok \d+ /,''))+'</h3>';}
        html+=cardHTML(p);}
      g.insertAdjacentHTML('beforeend',html);
      if(i<list.length)requestAnimationFrame(chunk);else{list.forEach(function(p){applyOne(p);});applyAll();}
    }
    chunk();
  });
}
// ---------- akce
function act(p,a,btn){
  var e;sugHide();
  switch(a){
    case 'ok':e=entry(p);e.tags[+btn.dataset.t].stav=e.tags[+btn.dataset.t].stav==='auto'||e.tags[+btn.dataset.t].stav==='ke kontrole'?'potvrzeno':e.tags[+btn.dataset.t].stav;e.tags[+btn.dataset.t].smazano=false;e.rev=true;break;
    case 'allok':e=entry(p);e.tags.forEach(function(t){if(!t.smazano&&(t.stav==='auto'||t.stav==='ke kontrole'))t.stav='potvrzeno';});e.rev=true;break;
    case 'del':e=entry(p);var t=e.tags[+btn.dataset.t];t.smazano=!t.smazano;e.rev=true;break;
    case 'chg':{EDIT={f:p.soubor,i:+btn.dataset.t};var host=hostOf(btn),inBib=!!(host&&host.classList.contains('rpi'));rerender(p);
      if(inBib&&V.view==='cislo')rerenderBibKeepScroll();
      var scope=inBib?(document.querySelector('.rpi[data-i="'+p._i+'"]')||host):host;
      var inp=scope?scope.querySelector('input.edit'):null;if(inp){inp.focus();inp.select();}return;}
    case 'canceledit':EDIT=null;rerender(p);return;
    case 'applyedit':{var card=hostOf(btn),val=card.querySelector('input.edit').value,r=parseBib(val);if(!r){alert('Neznám číslo/jméno: '+val);return;}
      e=entry(p);var old=e.tags[+btn.dataset.t],pos=old.poradi_zleva;e.tags[+btn.dataset.t]=Object.assign(mkTag(r,old.zdroj,'změněno',pos),{puvodni_cislo:old.puvodni_cislo||old.cislo,smazano:false});e.rev=true;EDIT=null;break;}
    case 'add':{var c2=hostOf(btn),v=c2.querySelector('input[data-add]').value,r2=parseBib(v);if(!r2){alert('Neznám číslo/jméno: '+v);return;}
      e=entry(p);if(e.tags.some(function(t){return t.cislo===r2.c&&!t.smazano;})){alert('Štítek č.'+r2.c+' už je.');return;}
      e.tags.push(mkTag(r2,'ručně','přidáno',e.tags.filter(function(t){return !t.smazano;}).length+1));e.rev=true;break;}
    case 'cand':{var r3=ROS[+btn.dataset.c];e=entry(p);var ex=e.tags.filter(function(t){return t.cislo===r3.c;})[0];
      if(ex){ex.smazano=false;ex.stav='potvrzeno';}else{var tg=mkTag(r3,'reid','potvrzeno',1);tg.jistota=0.6;e.tags.push(tg);}e.rev=true;break;}
    case 'excl':e=entry(p);e.inc=false;e.rev=true;break;
    case 'incl':e=entry(p);e.inc=true;e.rev=true;break;
    case 'undo':delete S[p.soubor];break;
    default:return;
  }
  save();rerender(p);applyAll();
}
function onClick(ev){
  if(onV2Click(ev))return;
  var cpv=ev.target.closest('.cropv');
  if(cpv){var host=cpv.closest('article.card')||cpv.closest('.rpi');if(host){openCropZoom(P[+host.dataset.i]);return;}}
  var img=ev.target.closest('img[data-full]');
  if(img){var lb=document.getElementById('lb');lbReset();document.getElementById('lbImg').src=img.dataset.full;lb.hidden=false;return;}
  if(ev.target.closest('#lb')){document.getElementById('lb').hidden=true;lbReset();return;}
  var btn=ev.target.closest('button[data-act]');if(!btn)return;
  var card=btn.closest('article.card')||btn.closest('.rpi');if(!card)return;
  act(P[+card.dataset.i],btn.dataset.act,btn);
}
function onKey(ev){
  if(ev.key==='Escape'){if(CE)return;document.getElementById('lb').hidden=true;lbReset();if(EDIT){var p=BYFILE[EDIT.f];EDIT=null;rerender(p);}return;}
  if(ev.key!=='Enter')return;
  var inp=ev.target;if(!inp||inp.tagName!=='INPUT')return;
  var card=inp.closest('article.card')||inp.closest('.rpi');if(!card)return;var p=P[+card.dataset.i];
  if(inp.dataset.add){act(p,'add',card.querySelector('button[data-act=add]'));}
  else if(inp.dataset.edit){act(p,'applyedit',card.querySelector('button[data-act=applyedit]'));}
}
function onChange(ev){
  if(onV2Change(ev))return;
  var el=ev.target;if(el.dataset&&el.dataset.act==='pos'){var card=el.closest('article.card')||el.closest('.rpi');var p=P[+card.dataset.i];var e=entry(p);var v=parseInt(el.value,10);e.tags[+el.dataset.t].poradi_zleva=isNaN(v)?null:v;e.rev=true;save();rerender(p);}
}
// ---------- export / import
function exportData(){
  var out={format:'mcvv-2026-review-v1',vytvoreno:new Date().toISOString(),zdroj_dat:D.generated,pocet_fotek_zmen:Object.keys(S).length,zmeny:{}};
  Object.keys(S).forEach(function(f){var p=BYFILE[f];if(!p)return;var e=S[f];
    out.zmeny[f]={zahrnout:included(p),puvodne_zahrnuto:p.status==='vybráno',zkontrolovano:!!e.rev,
      stitky:e.tags.filter(function(t){return !t.smazano;}).map(function(t){return {cislo:t.cislo,id_bezce:t.rid,jmeno:t.jmeno,poradi_zleva:t.poradi_zleva,zdroj:t.zdroj,stav:t.stav,puvodni_cislo:t.puvodni_cislo||null};}),
      smazane_stitky:e.tags.filter(function(t){return t.smazano;}).map(function(t){return {cislo:t.cislo,zdroj:t.zdroj};}),
      kde_id:p.kde_id,
      // v2 (volitelné; starší přehled je ignoruje)
      kde_id_v2:kdeOf(p)||null,kde_zdroj:kdeSrc(p)||null,autor:autOf(p),pripravenost:pripOf(p),orez:cropExport(p)};});
  return out;
}
function download(){
  var d=new Date(),pad=function(n){return ('0'+n).slice(-2);};
  var stamp=d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'-'+pad(d.getHours())+pad(d.getMinutes());
  var blob=new Blob([JSON.stringify(exportData(),null,1)],{type:'application/json'});
  var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download='mcvv2026-opravy-'+stamp+'.json';document.body.appendChild(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},500);
}
function importFile(file){
  var rd=new FileReader();rd.onload=function(){try{var j=JSON.parse(rd.result);if(j.format==='mcvv-2026-blok-v1'){var m=0;(j.fotky||[]).forEach(function(z){var p=BYFILE[z.soubor];if(!p)return;var e=entry(p);
        if(Object.prototype.hasOwnProperty.call(z,'kde_id'))e.kde=z.kde_id||'';if(z.autor)e.autor=z.autor;if(z.pripravenost)e.prip=z.pripravenost;if(Object.prototype.hasOwnProperty.call(z,'orez')){if(z.orez)e.crop=z.orez;else delete e.crop;}m++;});
      save();refreshV2();alert('Načten blok '+((j.blok&&j.blok.nazev)||'')+': '+m+' fotek (místo, fotograf, připravenost).');return;}
    if(j.format!=='mcvv-2026-review-v1')throw new Error('formát');
    var n=0;Object.keys(j.zmeny||{}).forEach(function(f){var p=BYFILE[f];if(!p)return;var z=j.zmeny[f];var e=entry(p);
      e.tags=z.stitky.map(function(t){var r=ROS[t.cislo];return {cislo:t.cislo,rid:t.id_bezce,jmeno:t.jmeno,kat:r?r.k:'',poradi_zleva:t.poradi_zleva,zdroj:t.zdroj,jistota:1,stav:t.stav,puvodni_cislo:t.puvodni_cislo||undefined};}).concat((z.smazane_stitky||[]).map(function(t){var r=ROS[t.cislo]||{};return {cislo:t.cislo,rid:r.r,jmeno:r.n||'',kat:r.k||'',poradi_zleva:null,zdroj:t.zdroj,jistota:1,stav:'ke kontrole',smazano:true};}));
      e.inc=z.zahrnout===z.puvodne_zahrnuto?null:z.zahrnout;e.rev=!!z.zkontrolovano;
      if(Object.prototype.hasOwnProperty.call(z,'kde_id_v2'))e.kde=z.kde_id_v2||'';
      if(Object.prototype.hasOwnProperty.call(z,'autor')&&z.autor)e.autor=z.autor;
      if(Object.prototype.hasOwnProperty.call(z,'pripravenost')&&z.pripravenost)e.prip=z.pripravenost;
      if(Object.prototype.hasOwnProperty.call(z,'orez')){if(z.orez)e.crop=z.orez;else delete e.crop;}
      n++;});
    save();refreshV2();alert('Načteno '+n+' fotek.');}catch(err){alert('Soubor nelze načíst: '+err.message);}};
  rd.readAsText(file);
}
// ---------- init
function init(){
  build();
  document.addEventListener('click',onClick);document.addEventListener('keydown',onKey);document.addEventListener('change',onChange);
  document.getElementById('btnDl').addEventListener('click',download);
  document.getElementById('btnReset').addEventListener('click',function(){if(confirm('Smazat všechny lokální změny v tomto prohlížeči? (Stažené JSON zůstanou.)')){S={};save();location.reload();}});
  document.getElementById('fileIn').addEventListener('change',function(e){if(e.target.files[0])importFile(e.target.files[0]);});
  document.getElementById('fStav').addEventListener('change',function(e){F.stav=e.target.value;applyAll();});
  document.getElementById('fQ').addEventListener('input',function(e){var was=!!idQueryPhoto();F.q=e.target.value;if(V.view==='cislo'&&(was||idQueryPhoto()))rerenderBibKeepScroll();else applyAll();});
  document.querySelectorAll('input[data-aut]').forEach(function(c){c.addEventListener('change',function(){F.aut[c.dataset.aut]=c.checked?1:0;applyAll();});});
  document.getElementById('fOrigAuto').addEventListener('change',function(e){F.origAuto=e.target.checked;document.querySelectorAll('.sec-auto').forEach(function(c){c.classList.toggle('showorig',F.origAuto);});});
  window.addEventListener('beforeunload',function(){try{localStorage.setItem(KEY,JSON.stringify(S));}catch(e){}});
  v2Init();
  uploadInit();
}
// ======================= v2: místo (kde_id), fotograf, připravenost, stav nahrání, bloky =======================
var CB=window.MCVV_CISELNIKY||{kde:[],autori:[],podium_bloky:[]};
var UP=(window.MCVV_STAV_NAHRANI&&window.MCVV_STAV_NAHRANI.fotky)||{};
if(typeof UP!=="object"||Array.isArray(UP))UP={};
var KDE_SORT={};CB.kde.forEach(function(k,i){KDE_SORT[k.id]=k.sort;});
var KDE_DESC={};CB.kde.forEach(function(k){KDE_DESC[k.id]=k.desc;});
var AUT_DESC={};CB.autori.forEach(function(k){AUT_DESC[k.id]=k.desc;});
var SEL={};            // vybrané fotky pro hromadnou úpravu (jen v paměti)
var V={view:'sekce',sort:'cas',kde:'',prip:'',hideUp:false,hideEnv:'lokal'};
var KAT_ORDER=['žáci','žákyně','dorostenci','dorostenky','muži nad 70 let','muži nad 60 let','ženy nad 60 let','muži nad 50 let','ženy nad 50 let','muži nad 40 let','ženy nad 40 let','ženy','muži'];
function isPodium(p){return p.sekce==='podium'||p.podium_blok!=null;}
function has(e,k){return !!e&&Object.prototype.hasOwnProperty.call(e,k);}
// místo: uložená volba (i ručně vymazaná) > výchozí V u vyhlášení > výchozí T (na trati); odhad podle času je jen NÁVRH
function kdeOf(p){var e=S[p.soubor];if(has(e,'kde'))return e.kde||'';return isPodium(p)?'V':'T';}
function kdeSrc(p){var e=S[p.soubor];if(has(e,'kde'))return 'ručně';return isPodium(p)?'výchozí (vyhlášení)':'výchozí (na trati)';}
function kdeNavrh(p){return isPodium(p)?'':(p.kde_id||'');}
// výchozí fotograf podle složky (9. 12. 2026): složka VOJTA = fotograf S; složka PAVEL: EXIF do 10:00 = fotograf T, od 10:00 = fotograf V (jména jsou v ciselniky.js)
function folderOf(p){var f=p.soubor;return f.indexOf('__')>=0?f.split('__')[0]:f.split('_')[0];}
function defaultAutor(p){
  var f=folderOf(p);
  if(f==='VOJTA')return 'S';
  if(f==='PAVEL')return (p.cas_exif||'')<'10:00:00'?'T':'V';
  return p.autor;
}
// ruční volba uložená v localStorage (e.autor) má vždy přednost před výchozím fotografem
function autOf(p){var e=S[p.soubor];if(has(e,'autor')&&e.autor)return e.autor;return defaultAutor(p);}
// připravenost: jen uložená volba (explicitní schválení); výchozí vždy „ke kontrole“
function pripOf(p){var e=S[p.soubor];if(has(e,'prip')&&e.prip)return e.prip;
  return 'kontrola';}   // schválené = jen explicitně schválené (uložené e.prip)
function upOf(p,env){var u=UP[p.soubor];return (u&&u[env])?u[env]:null;}
function upYes(p,env){var u=upOf(p,env);return !!(u&&u.stav==='nahrano');}
function activeTags(p){return tagsOf(p).filter(function(t){return !t.smazano;});}
function minBib(p){var b=activeTags(p).map(function(t){return +t.cislo;}).filter(function(x){return !isNaN(x);});return b.length?Math.min.apply(null,b):1e9;}
function sortList(list){
  var byTime=function(a,b){return a.cas_opraveny.localeCompare(b.cas_opraveny)||a.soubor.localeCompare(b.soubor);};
  var c={cas:byTime,
    kde:function(a,b){var x=KDE_SORT[kdeOf(a)]||5000,y=KDE_SORT[kdeOf(b)]||5000;return x-y||byTime(a,b);},
    autor:function(a,b){return autOf(a).localeCompare(autOf(b))||byTime(a,b);},
    cislo:function(a,b){return minBib(a)-minBib(b)||byTime(a,b);}}[V.sort]||byTime;
  return list.slice().sort(c);
}
function v2Visible(p,skipHideUp){
  if(V.kde){var k=kdeOf(p);if(V.kde==='-'?(k!==''):(k!==V.kde))return false;}
  if(V.prip&&pripOf(p)!==V.prip)return false;
  if(V.hideUp&&!skipHideUp){
    if(V.hideEnv==='lokal'&&upYes(p,'lokal'))return false;
    if(V.hideEnv==='stg'&&upYes(p,'stg'))return false;
    if(V.hideEnv==='oba'&&upYes(p,'lokal')&&upYes(p,'stg'))return false;
  }
  return true;
}
function kdeOpts(cur,emptyLabel){
  var h='<option value=""'+(cur?'':' selected')+'>'+esc(emptyLabel)+'</option>';
  CB.kde.slice().sort(function(a,b){return a.sort-b.sort;}).forEach(function(k){h+='<option value="'+k.id+'"'+(cur===k.id?' selected':'')+'>'+k.id+' – '+esc(k.desc)+'</option>';});
  return h;
}
function autOpts(cur,emptyLabel){
  var h=emptyLabel!=null?'<option value="">'+esc(emptyLabel)+'</option>':'';
  CB.autori.forEach(function(k){h+='<option value="'+k.id+'"'+(cur===k.id?' selected':'')+'>'+k.id+' – '+esc(k.desc)+'</option>';});
  return h;
}
function nahranoNekde(p){return upYes(p,'lokal')||upYes(p,'stg');}
function pripLabelText(p,pr){return pr!=='pripraveno'?'⬆ Schválit k nahrání':(nahranoNekde(p)?'✓ Nahráno <small>(zrušit schválení)</small>':'✓ Schváleno k nahrání <small>(zrušit)</small>');}
function upBadge(p,env,label){
  var u=upOf(p,env),yes=u&&u.stav==='nahrano';
  var t=yes?(label+': nahráno'+(u.fotka_id?' (DB id '+u.fotka_id+')':'')+(u.overeno?' · ověřeno v DB '+u.overeno:'')):(label+': čeká');
  return '<span class="up '+(yes?'up-y':'up-n')+'" title="'+esc(t)+'">'+label+': '+(yes?'nahráno':'čeká')+'</span>';
}
function fieldsHTML(p){
  var k=kdeOf(p),nv=kdeNavrh(p),a=autOf(p),pr=pripOf(p);
  var h='<div class="v2f">';
  h+='<label class="sel"><input type="checkbox" data-v2="sel"'+(SEL[p.soubor]?' checked':'')+'> vybrat</label>';
  h+='<label>Místo <select data-v2="kde">'+kdeOpts(k,'— nevyplněno —')+'</select></label>';
  if(k)h+='<small>'+esc(kdeSrc(p))+'</small>';
  if(nv&&nv!==k)h+='<button class="navrh" data-v2="navrh" data-k="'+esc(nv)+'" title="odhad podle času a pozice fotografa – není spolehlivý">návrh: '+esc(nv)+' '+esc(KDE_DESC[nv]||'')+'</button>';
  h+='<label>Fotograf <select data-v2="autor">'+autOpts(a,null)+'</select></label>';
  h+='<label class="prip p-'+pr+'"><input type="checkbox" data-v2="prip"'+(pr==='pripraveno'?' checked':'')+'> '+pripLabelText(p,pr)+'</label>';
  h+=cropBtnHTML(p);
  h+=upBadge(p,'lokal','lokál')+upBadge(p,'stg','PROD');
  return h+'</div>';
}
// ---------- obohacení karty (volané z cardHTML) ----------
function v2Decorate(p,h){
  var f=fieldsHTML(p);
  var i=h.indexOf('<ul class="tags">');
  return i>=0?h.slice(0,i)+f+h.slice(i):h+f;
}
function v2CardActs(p){ /* rezerva */ }
// ---------- ploché zobrazení a zobrazení podle čísla ----------
function cardInView(p){
  var h=cardHTML(p);
  return h.replace('<article class="','<article class="v2copy ').replace(' id="c'+p._i+'"',' id="v'+p._i+'"');
}
var FLAT_TOK=0;
function renderFlat(done){
  var tok=++FLAT_TOK;
  var box=document.getElementById('viewFlat');
  var list=sortList(P);
  box.innerHTML='<section><h2>Všechny fotky – řazeno: '+esc({cas:'čas',kde:'místo',autor:'fotograf',cislo:'číslo'}[V.sort])+' <small id="cnt-flat"></small></h2><div class="grid" id="g-flat"></div></section>';
  var g=document.getElementById('g-flat'),i=0;
  function chunk(){if(tok!==FLAT_TOK)return;var html='',n=0;while(i<list.length&&n<200){html+=cardInView(list[i++]);n++;}
    g.insertAdjacentHTML('beforeend',html);
    if(i<list.length)requestAnimationFrame(chunk);else{applyAll();if(done)done();}}
  chunk();
}
function runnerStatus(photos){
  var inc=photos.filter(included);
  if(!inc.length)return {s:'zadne',t:'bez fotky'};
  var ready=inc.filter(function(p){return pripOf(p)==='pripraveno';}).length;
  return ready===inc.length?{s:'pripraveno',t:'schváleno k nahrání'}:{s:'kontrola',t:'ke kontrole ('+ready+'/'+inc.length+' schváleno)'};
}
function renderBib(){
  var box=document.getElementById('viewBib');
  var byR={};ROSTER_BIB.forEach(function(r){byR[r.c]=[];});
  var idp=idQueryPhoto(), extraRoster=[];
  if(idp){ // hledání podle ID z webu: ukázat i běžce mimo výsledky, pod kterým je tato fotka
    activeTags(idp).forEach(function(t){if(!byR[t.cislo]&&ROS[t.cislo]&&!extraRoster.some(function(r){return r.c===t.cislo;})){extraRoster.push(ROS[t.cislo]);byR[t.cislo]=[];}});
  }
  var BIB_LIST=extraRoster.length?ROSTER_BIB.concat(extraRoster):ROSTER_BIB;
  if(idp&&!extraRoster.length&&!activeTags(idp).some(function(t){return byR[t.cislo];})){
    // fotka bez štítku nebo vyřazená: v pohledu podle čísla ji ukázat ve zvláštní skupině
    var grp={c:'id'+idp._i,n:(included(idp)?'nalezeno podle ID z webu (bez štítku běžce)':'nalezeno podle ID z webu (vyřazená fotka)'),k:'(bez kategorie)'};
    extraRoster.push(grp);byR[grp.c]=[idp];BIB_LIST=ROSTER_BIB.concat(extraRoster);
  }
  P.forEach(function(p){
    if(!included(p)&&p!==idp)return;   // vyřazené/duplicity se v pohledu po číslech nezobrazují (vrací se v sekci „Vyřazené“)
    var seen={};
    activeTags(p).forEach(function(t){if(byR[t.cislo]&&!seen[t.cislo]){seen[t.cislo]=1;byR[t.cislo].push(p);}});
  });
  var cats={};BIB_LIST.forEach(function(r){(cats[r.k]=cats[r.k]||[]).push(r);});
  var order=KAT_ORDER.filter(function(k){return cats[k];}).concat(Object.keys(cats).filter(function(k){return KAT_ORDER.indexOf(k)<0;}));
  var cnt={pripraveno:0,kontrola:0,zadne:0};
  var h='<section><h2>Podle čísla – běžci a jejich fotky <small id="cnt-bib"></small></h2><p>Stav běžce: <b>připraveno k nahrání</b> = všechny jeho zařazené fotky jsou „připraveno“. Klikni na náhled pro detail; pole místo / fotograf / připravenost se mění stejně jako v kartě.</p>';
  order.forEach(function(k){
    h+='<h3 class="blk">'+esc(k)+' <small>'+cats[k].length+' běžců</small></h3><div class="runners">';
    cats[k].slice().sort(function(a,b){return a.c-b.c;}).forEach(function(r){
      var ph=sortList(byR[r.c]),st=runnerStatus(ph);cnt[st.s]++;
      h+='<div class="runner rs-'+st.s+'" data-bib="'+r.c+'"><div class="rh"><b>č.'+r.c+'</b> '+esc(r.n)+' <small>'+esc(r.o||'')+'</small> <span class="badge b-'+st.s+'">'+esc(st.t)+'</span> <span class="mut">'+ph.length+' fotek</span></div>';
      h+='<div class="rph">'+ph.map(function(p){
        var f=encodeURIComponent(p.soubor),kk=kdeOf(p),pr=pripOf(p);
        return '<div class="rpi'+(included(p)?'':' excl')+(visible(p)?'':' rhide')+'" id="b'+r.c+'_'+p._i+'" data-i="'+p._i+'">'+
          '<div class="imgs">'+cropThumbHTML(p,f,'bib')+'<img class="orig" loading="lazy" decoding="async" src="img/orig/'+f+'" data-full="img/orig/'+f+'" alt="originál"></div>'+
          '<div class="rpim"><span>'+esc(p.cas_opraveny.slice(11,19))+'</span>'+(webId(p)!=null?' '+webIdHTML(p):'')+(isPodium(p)?' <span class="badge b-pod">podium '+p.podium_blok+'</span>':'')+(included(p)?'':' <span class="badge b-vyr">vyřazeno</span>')+'</div>'+
          '<div class="rpim"><label>Fotograf <select data-v2="autor">'+autOpts(autOf(p),null)+'</select></label></div>'+
          '<div class="rpim"><select data-v2="kde" data-bib="'+r.c+'">'+kdeOpts(kk,'místo —')+'</select></div>'+
          '<ul class="tags rtags">'+(tagsOf(p).length?tagsOf(p).map(function(t,i){return tagHTML(p,t,i);}).join(''):'<li class="none">žádný štítek</li>')+'</ul>'+
          '<div class="add"><input placeholder="přidat štítek: číslo nebo jméno" data-add="1"><button data-act="add">+ štítek</button></div>'+
          '<div class="rpim"><label class="prip p-'+pr+'"><input type="checkbox" data-v2="prip"'+(pr==='pripraveno'?' checked':'')+'> '+pripLabelText(p,pr)+'</label></div>'+
          '<div class="rpim">'+cropBtnHTML(p)+'</div>'+
          '<div class="rpim acts">'+(included(p)?'<button data-act="excl" class="warn">Vyřadit fotku</button>':'<button data-act="incl">Vrátit fotku</button>')+'</div>'+
          '<div class="rpim">'+upBadge(p,'lokal','lokál')+' '+upBadge(p,'stg','PROD')+'</div></div>';
      }).join('')+'</div></div>';
    });
    h+='</div>';
  });
  box.innerHTML=h+'</section>';
  BIBMAP={};box.querySelectorAll('.rpi').forEach(function(r){var k=r.dataset.i;(BIBMAP[k]=BIBMAP[k]||[]).push(r);});
  document.getElementById('cnt-bib').textContent='připraveno '+cnt.pripraveno+' · ke kontrole '+cnt.kontrola+' · bez fotky '+cnt.zadne+' (z '+ROSTER_BIB.length+(VYSLEDKY?' ve výsledcích 2026':'')+')';
}
function updateBlockSelect(){
  var bs=document.getElementById('blkSel');if(!bs)return;var cur=bs.value;
  bs.innerHTML=blockDefs().map(function(b){var n=P.filter(function(p){return inBlock(p,b);}).length,r=P.filter(function(p){return inBlock(p,b)&&pripOf(p)==='pripraveno';}).length;return '<option value="'+esc(b.id)+'">'+esc(b.nazev)+' ('+r+'/'+n+' schvál.)</option>';}).join('');
  if(cur)bs.value=cur;
}
function refreshV2(list){
  // překreslí pole v2 ve všech kopiích karty (sekce, ploché, čísla); bez argumentu u všech fotek, jinak jen u zadaných
  (list||P).forEach(function(p){
    var main=cardEl(p);if(main){var n=document.createElement('div');n.innerHTML=cardHTML(p);var nn=n.firstChild;if(main.classList.contains('hide'))nn.classList.add('hide');main.replaceWith(nn);}
    var cp=document.getElementById('v'+p._i);if(cp){var m2=document.createElement('div');m2.innerHTML=cardInView(p);var n2=m2.firstChild;if(cp.classList.contains('hide'))n2.classList.add('hide');cp.replaceWith(n2);}
  });
  if(V.view==='cislo')rerenderBibKeepScroll();   // včetně applyAll
  else applyAll();
  selCount();updateBlockSelect();
}
var VSCROLL={};
function viewBox(v){return document.getElementById(v==='sekce'?'main':(v==='cas'?'viewFlat':'viewBib'));}
function captureEdit(v){   // rozdělaný text u úpravy štítku v aktivním pohledu
  if(!EDIT)return null;var box=viewBox(v),ae=document.activeElement;
  var inp=(ae&&ae.matches&&ae.matches('input.edit')&&box.contains(ae))?ae:box.querySelector('input.edit');
  return inp?{v:inp.value,foc:inp===ae,s:inp.selectionStart}:null;
}
function restoreEdit(v,cap){
  if(!cap||!EDIT)return;var inp=viewBox(v).querySelector('input.edit');if(!inp)return;
  inp.value=cap.v;if(cap.foc){inp.focus({preventScroll:true});try{inp.setSelectionRange(cap.s,cap.s);}catch(e){}}
}
function setView(v){
  sugHide();
  var prev=V.view,same=(prev===v),cap=null;
  if(!same){VSCROLL[prev]=window.scrollY;cap=captureEdit(prev);}
  V.view=v;
  document.querySelectorAll('#row3 button[data-view]').forEach(function(b){b.classList.toggle('on',b.dataset.view===v);});
  document.getElementById('main').hidden=(v!=='sekce');
  document.getElementById('viewFlat').hidden=(v!=='cas');
  document.getElementById('viewBib').hidden=(v!=='cislo');
  document.querySelectorAll('#nav a').forEach(function(a){a.style.display=(v==='sekce')?'':'none';});
  if(v!=='cas'){FLAT_TOK++;document.getElementById('viewFlat').innerHTML='';}
  if(v!=='cislo'){document.getElementById('viewBib').innerHTML='';BIBMAP={};}
  var fin=function(){if(same)return;restoreEdit(v,cap);if(VSCROLL[v]!=null)window.scrollTo(window.scrollX,VSCROLL[v]);};
  if(v==='cas')renderFlat(fin);
  if(v==='cislo')renderBib();
  applyAll();
  if(v!=='cas')fin();
}
function selCount(){var n=Object.keys(SEL).filter(function(k){return SEL[k];}).length;var el=document.getElementById('selN');if(el)el.textContent=n;}
// ---------- bloky ----------
function blockDefs(){
  var out=[{id:'vse',typ:'vse',nazev:'všechny zařazené fotky'}];
  CB.podium_bloky.forEach(function(b){out.push({id:'podium-'+b.n,typ:'podium',n:b.n,nazev:'podium blok '+b.n+' – '+b.kategorie});});
  KAT_ORDER.forEach(function(k){out.push({id:'kat:'+k,typ:'kategorie',kat:k,nazev:'kategorie '+k+' (bez podia)'});});
  out.push({id:'bez-stitku',typ:'bez-stitku',nazev:'bez štítku běžce (atmosféra)'});
  return out;
}
function inBlock(p,b){
  if(!included(p))return false;
  if(b.typ==='vse')return true;
  if(b.typ==='podium')return isPodium(p)&&p.podium_blok===b.n;
  if(b.typ==='kategorie'){if(isPodium(p))return false;return activeTags(p).some(function(t){var r=ROS[t.cislo];return r&&r.k===b.kat;});}
  if(b.typ==='bez-stitku')return !isPodium(p)&&activeTags(p).length===0;
  return false;
}
function photoRecord(p){
  var e=S[p.soubor]||{};
  return {soubor:p.soubor,orig_nazev:p.orig_nazev,final:'final/'+p.soubor,
    created:p.cas_opraveny,kde_id:kdeOf(p)||null,kde_zdroj:kdeSrc(p)||null,kde_navrh:kdeNavrh(p)||null,
    autor:autOf(p),pripravenost:pripOf(p),zkontrolovano:!!e.rev,orez:cropExport(p),
    podium_blok:isPodium(p)?p.podium_blok:null,
    stitky:activeTags(p).map(function(t){return {cislo:t.cislo,id_bezce:t.rid||(ROS[t.cislo]&&ROS[t.cislo].r)||null,jmeno:t.jmeno,poradi_zleva:t.poradi_zleva,zdroj:t.zdroj,stav:t.stav};})
      .sort(function(a,b){return (a.poradi_zleva||99)-(b.poradi_zleva||99);}),
    nahrano:{lokal:upYes(p,'lokal'),stg:upYes(p,'stg')}};
}
function blockExport(bid,onlyReady){
  var b=blockDefs().filter(function(x){return x.id===bid;})[0];if(!b)throw new Error('neznámý blok '+bid);
  var list=sortList(P.filter(function(p){return inBlock(p,b);}));
  if(onlyReady)list=list.filter(function(p){return pripOf(p)==='pripraveno';});
  return {format:'mcvv-2026-blok-v1',vytvoreno:new Date().toISOString(),zdroj_dat:D.generated,rok:2026,
    blok:{id:b.id,typ:b.typ,nazev:b.nazev},jen_pripravene:!!onlyReady,pocet:list.length,
    fotky:list.map(photoRecord)};
}
function dlBlob(obj,name){
  var blob=new Blob([JSON.stringify(obj,null,1)],{type:'application/json'});
  var a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;document.body.appendChild(a);a.click();
  setTimeout(function(){URL.revokeObjectURL(a.href);a.remove();},500);
}
function stamp(){var d=new Date(),pad=function(n){return ('0'+n).slice(-2);};return d.getFullYear()+pad(d.getMonth()+1)+pad(d.getDate())+'-'+pad(d.getHours())+pad(d.getMinutes());}
// ---------- v2 události ----------
function v2Set(p,field,val){
  var e=entry(p);
  if(field==='kde')e.kde=val||'';
  if(field==='autor')e.autor=val||defaultAutor(p);
  if(field==='prip'){e.prip=val;if(val==='pripraveno'){e.tags.forEach(function(t){if(!t.smazano&&(t.stav==='auto'||t.stav==='ke kontrole'))t.stav='potvrzeno';});e.rev=true;}}
  save();
}
function onV2Change(ev){
  var el=ev.target;if(!el.dataset||!el.dataset.v2)return false;
  var host=el.closest('article.card')||el.closest('.rpi');if(!host)return false;
  var p=P[+host.dataset.i];
  if(el.dataset.v2==='sel'){SEL[p.soubor]=el.checked;selCount();return true;}
  if(el.dataset.v2==='kde')v2Set(p,'kde',el.value);
  if(el.dataset.v2==='autor')v2Set(p,'autor',el.value);
  if(el.dataset.v2==='prip'){v2Set(p,'prip',el.checked?'pripraveno':'kontrola');refreshV2([p]);return true;}
  refreshV2([p]);return true;
}
function onV2Click(ev){
  var b=ev.target.closest('button[data-v2="navrh"]');if(!b)return false;
  var card=b.closest('article.card');var p=P[+card.dataset.i];v2Set(p,'kde',b.dataset.k);refreshV2([p]);return true;
}
function v2Init(){
  var fk=document.getElementById('fKde');
  fk.innerHTML='<option value="">vše</option><option value="-">nevyplněno</option>'+CB.kde.slice().sort(function(a,b){return a.sort-b.sort;}).map(function(k){return '<option value="'+k.id+'">'+k.id+' – '+esc(k.desc)+'</option>';}).join('');
  document.getElementById('bkKde').innerHTML=kdeOpts('','–')+'<option value="__clear">vymazat (nevyplněno)</option>';
  document.getElementById('bkAut').innerHTML=autOpts('',  '–');
  var bs=document.getElementById('blkSel');
  bs.innerHTML=blockDefs().map(function(b){var n=P.filter(function(p){return inBlock(p,b);}).length,r=P.filter(function(p){return inBlock(p,b)&&pripOf(p)==='pripraveno';}).length;return '<option value="'+esc(b.id)+'">'+esc(b.nazev)+' ('+r+'/'+n+' připr.)</option>';}).join('');
  document.querySelectorAll('#row3 button[data-view]').forEach(function(b){b.addEventListener('click',function(){setView(b.dataset.view);});});
  document.getElementById('vSort').addEventListener('change',function(e){V.sort=e.target.value;if(V.view==='sekce'){renderSectionsSorted();}else if(V.view==='cas')renderFlat();else renderBib();applyAll();});
  fk.addEventListener('change',function(e){V.kde=e.target.value;applyAll();});
  document.getElementById('fPrip').addEventListener('change',function(e){V.prip=e.target.value;applyAll();});
  document.getElementById('fHideUp').addEventListener('change',function(e){V.hideUp=e.target.checked;applyAll();});
  document.getElementById('fHideEnv').addEventListener('change',function(e){V.hideEnv=e.target.value;applyAll();});
  document.getElementById('btnSelVis').addEventListener('click',function(){P.forEach(function(p){if(visible(p))SEL[p.soubor]=true;});syncSelBoxes();selCount();});
  document.getElementById('btnSelNone').addEventListener('click',function(){SEL={};syncSelBoxes();selCount();});
  document.getElementById('btnBulk').addEventListener('click',function(){
    var k=document.getElementById('bkKde').value,a=document.getElementById('bkAut').value,pr=document.getElementById('bkPrip').value;
    var files=Object.keys(SEL).filter(function(f){return SEL[f]&&BYFILE[f];});
    if(!files.length){alert('Není vybraná žádná fotka.');return;}
    if(!k&&!a&&!pr){alert('Vyber, co změnit (místo, fotograf nebo připravenost).');return;}
    files.forEach(function(f){var p=BYFILE[f];if(k)v2Set(p,'kde',k==='__clear'?'':k);if(a)v2Set(p,'autor',a);if(pr)v2Set(p,'prip',pr);});
    refreshV2(files.map(function(f){return BYFILE[f];}));
  });
  document.getElementById('btnBlk').addEventListener('click',function(){
    var bid=bs.value,only=document.getElementById('blkOnlyReady').checked;
    var out=blockExport(bid,only);
    dlBlob(out,'mcvv2026-blok-'+bid.replace(/[:]/g,'_').replace(/\s+/g,'-')+'-'+stamp()+'.json');
  });
  var ui=document.getElementById('upInfo'),st=window.MCVV_STAV_NAHRANI||{};
  var nl=0,ns=0;P.forEach(function(p){if(upYes(p,'lokal'))nl++;if(upYes(p,'stg'))ns++;});
  ui.textContent='stav nahrání: '+(st.aktualizovano?('aktualizováno '+st.aktualizovano):'zatím žádný import')+' · lokál nahráno '+nl+' · PROD nahráno '+ns;
}
function syncSelBoxes(){document.querySelectorAll('input[data-v2="sel"]').forEach(function(c){var card=c.closest('article.card');if(card)c.checked=!!SEL[P[+card.dataset.i].soubor];});}
function renderSectionsSorted(){
  SECS.forEach(function(s){
    var list=P.filter(function(p){return secOf(p)===s.id;});
    if(V.sort==='cas'&&s.id==='podium')list.sort(function(a,b){return (a.podium_blok||0)-(b.podium_blok||0)||a.cas_opraveny.localeCompare(b.cas_opraveny);});
    else list=sortList(list);
    var g=document.getElementById('g-'+s.id),html='',lastBlk=null;
    list.forEach(function(p){
      if(V.sort==='cas'&&s.id==='podium'&&p.podium_blok!==lastBlk){lastBlk=p.podium_blok;html+='<h3 class="blk">Blok '+p.podium_blok+' – '+esc(p.stav_detail.replace(/^podium-návrh, blok \d+ /,''))+'</h3>';}
      html+=cardHTML(p);});
    g.innerHTML=html;
  });
}
// ======================= /v2 =======================

// ======================= nahrání schválených do lokální DB (lokální server) =======================
var UPL_URL='http://127.0.0.1:8765';
function uploadPayload(){
  // úplný export: všechny fotky s aktuálním stavem (schválení, místo, fotograf, štítky), aby server
  // viděl přesně to, co je vidět v přehledu (nejen fotky, které mají záznam v S)
  var out={format:'mcvv-2026-review-v1',vytvoreno:new Date().toISOString(),zdroj_dat:D.generated,uplny:true,env:'local',blok:'vse',zmeny:{}};
  P.forEach(function(p){
    var e=S[p.soubor]||{};
    out.zmeny[p.soubor]={zahrnout:included(p),puvodne_zahrnuto:p.status==='vybráno',zkontrolovano:!!e.rev,
      stitky:tagsOf(p).filter(function(t){return !t.smazano;}).map(function(t){return {cislo:t.cislo,id_bezce:t.rid,jmeno:t.jmeno,poradi_zleva:t.poradi_zleva,zdroj:t.zdroj,stav:t.stav,puvodni_cislo:t.puvodni_cislo||null};}),
      smazane_stitky:tagsOf(p).filter(function(t){return t.smazano;}).map(function(t){return {cislo:t.cislo,zdroj:t.zdroj};}),
      kde_id:p.kde_id,kde_id_v2:kdeOf(p)||null,kde_zdroj:kdeSrc(p)||null,autor:autOf(p),pripravenost:pripOf(p),orez:cropExport(p)};
  });
  out.pocet_fotek_zmen=Object.keys(out.zmeny).length;
  return out;
}
function uplBox(){var b=document.getElementById('uplRes');b.hidden=false;return b;}
function uplShow(html,cls){var b=uplBox();b.className='uplres '+(cls||'');b.innerHTML=html+'<button class="uplclose" title="zavřít">✕</button>';
  b.querySelector('.uplclose').onclick=function(){b.hidden=true;};}
function plural(n,a,b,c){return n+' '+(n===1?a:(n>=2&&n<=4?b:c));}
function applyStatus(st){
  if(!st||typeof st!=='object')return;
  var f=(st.fotky&&typeof st.fotky==='object'&&!Array.isArray(st.fotky))?st.fotky:{};
  var oldUP=UP; UP=f; window.MCVV_STAV_NAHRANI=st;
  var chg=P.filter(function(p){return JSON.stringify(oldUP[p.soubor])!==JSON.stringify(f[p.soubor]);});   // překreslit jen fotky, kterým se změnil stav nahrání
  var nl=0,ns=0;P.forEach(function(p){if(upYes(p,'lokal'))nl++;if(upYes(p,'stg'))ns++;});
  var ui=document.getElementById('upInfo');
  if(ui)ui.textContent='stav nahrání: '+(st.aktualizovano?('aktualizováno '+st.aktualizovano):'zatím žádný import')+' · lokál nahráno '+nl+' · PROD nahráno '+ns;
  refreshV2(chg);
}
function refreshStatusFromServer(){
  return fetch(UPL_URL+'/stav',{cache:'no-store'}).then(function(r){return r.json();}).then(function(st){applyStatus(st);return true;}).catch(function(){return false;});
}
function uploadApproved(){
  var btn=document.getElementById('btnUpload');
  var payload=uploadPayload();
  var nSchv=0;P.forEach(function(p){if(included(p)&&pripOf(p)==='pripraveno')nSchv++;});
  btn.disabled=true;
  uplShow('<b>Nahrávám schválené fotky do lokální DB…</b> (v přehledu je schváleno k nahrání: '+nSchv+')','run');
  fetch(UPL_URL+'/nahrat',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload)})
  .then(function(r){return r.json().then(function(j){return {code:r.status,j:j};});})
  .then(function(res){
    var j=res.j;
    if(res.code===409){uplShow('<b>Nahrávání už běží.</b> Počkej, až doběhne, a zkus to znovu.','warn');return;}
    if(!j.ok){uplShow('<b>Nahrání se nepovedlo.</b> '+esc(j.chyba||('server vrátil chybu '+res.code))+(j.zaloha?'<br>Záloha odeslaných oprav: <code>'+esc(j.zaloha)+'</code>':'')+(j.vystup?'<pre>'+esc(j.vystup)+'</pre>':''),'err');return;}
    var z=j.zapis||{};
    var vlozeno=z['vloženo']||0, akt=(z['aktualizováno']||0)+(z['štítky srovnány']||0), stejne=z['beze změny']||0;
    var h='<b>✓ Hotovo – lokální DB.</b><br>';
    h+='Nahráno (nově vloženo): <b>'+vlozeno+'</b>';
    if(akt)h+=' · aktualizováno: <b>'+akt+'</b>';
    if(stejne)h+=' · už bylo v DB beze změny: <b>'+stejne+'</b>';
    h+='<br>Ověřeno přímo v DB: <b>'+(j.overeno_v_db==null?0:j.overeno_v_db)+'</b>'+(j.chyby?' · <b class="bad">chyby: '+j.chyby+'</b>':'');
    if(j.preskoceno){
      h+='<br>Přeskočeno: <b>'+j.preskoceno+'</b>'+(j.duvody&&j.duvody.length?' – '+j.duvody.map(function(d){return esc(d.duvod)+': '+d.pocet;}).join(', '):'');
    }
    if(j.problemy&&j.problemy.length)h+='<pre>'+esc(j.problemy.join('\n'))+'</pre>';
    if(j.zaloha)h+='<br><small>Záloha odeslaných oprav: <code>'+esc(j.zaloha)+'</code></small>';
    uplShow(h,(j.chyby?'warn':'ok'));
    if(j.stav)applyStatus(j.stav);else refreshStatusFromServer();
  })
  .catch(function(){
    uplShow('<b>Lokální server pro nahrávání neběží.</b><br>Spusť ho v Terminálu:<br><code>nohup ~/Pictures/MCVV/2026-poc/venv/bin/python3 ~/Pictures/MCVV/2026-web/nastroje/nahrat_server.py &gt; ~/Pictures/MCVV/2026-web/nastroje/nahrat_server.log 2&gt;&amp;1 &amp;</code><br>Pak klikni znovu na „Nahrát schválené do DB (lokál)“. Nic se nenahrálo.','err');
  })
  .then(function(){btn.disabled=false;});
}
function uploadInit(){
  var b=document.getElementById('btnUpload');if(b)b.addEventListener('click',uploadApproved);
}
// ======================= /nahrání =======================

// ---------- lupa ořezu: vždy aktuální ořez (ruční z localStorage, jinak automatický z orezy.js), vykreslený z originálu ----------
function lbReset(){var lb=document.getElementById('lb');var cv=document.getElementById('lbCrop');if(cv)cv.remove();document.getElementById('lbImg').hidden=false;lb.classList.remove('crop-zoom');}
function openCropZoom(p){
  var lb=document.getElementById('lb'),lbImg=document.getElementById('lbImg');
  var c=effCrop(p),f=encodeURIComponent(p.soubor);
  lbReset();lbImg.hidden=true;
  var cv=document.createElement('canvas');cv.id='lbCrop';lb.appendChild(cv);
  var token=(openCropZoom._t=(openCropZoom._t||0)+1);
  var big='img/orig-velke/'+f,small='img/orig/'+f;
  var im=new Image();
  im.onload=function(){
    if(token!==openCropZoom._t)return;
    var sx=c.x*im.naturalWidth,sy=c.y*im.naturalHeight,sw=c.w*im.naturalWidth,sh=c.h*im.naturalHeight;
    var k=Math.min(1,1200/Math.max(sw,sh));   // delší strana nejvýš 1200 px, nezvětšovat nad zdroj
    cv.width=Math.max(1,Math.round(sw*k));cv.height=Math.max(1,Math.round(sh*k));
    cv.getContext('2d').drawImage(im,sx,sy,sw,sh,0,0,cv.width,cv.height);
    cv.dataset.crop=JSON.stringify({x:c.x,y:c.y,w:c.w,h:c.h});cv.dataset.src=im.getAttribute('src');
  };
  im.onerror=function(){if(im.getAttribute('src')!==small){im.onerror=null;im.src=small;}};
  im.src=big;
  lb.hidden=false;
}
// ======================= ořez: ruční doladění (e.crop) =======================
// e.crop: chybí = automatický ořez z pipeline (orezy.js) | 'full' = celá fotka bez ořezu | {x,y,w,h} relativně k orientovanému originálu
var ORZ=(window.MCVV_OREZY&&window.MCVV_OREZY.orezy)||{};
var FULLC={x:0,y:0,w:1,h:1};
function orzInfo(p){return ORZ[p.soubor]||null;}
function autoCrop(p){var o=orzInfo(p);if(o&&o.c&&o.c.length===4)return {x:o.c[0],y:o.c[1],w:o.c[2],h:o.c[3]};return {x:0,y:0,w:1,h:1};}
function autoCropKnown(p){var o=orzInfo(p);return !!(o&&o.c&&o.c.length===4);}
function manualCrop(p){var e=S[p.soubor];return has(e,'crop')?e.crop:undefined;}
function effCrop(p){var m=manualCrop(p);if(m==='full')return {x:0,y:0,w:1,h:1};if(m&&typeof m==='object')return {x:+m.x,y:+m.y,w:+m.w,h:+m.h};return autoCrop(p);}
function cropState(p){var m=manualCrop(p);if(m===undefined)return 'auto';if(m==='full')return 'full';return 'rucne';}
function cropExport(p){var m=manualCrop(p);if(m===undefined)return null;if(m==='full')return 'full';return {x:r6(m.x),y:r6(m.y),w:r6(m.w),h:r6(m.h)};}
function r6(v){return Math.round(v*1e6)/1e6;}
function origAspect(p){var o=orzInfo(p);if(o&&o.w&&o.h)return o.w/o.h;return 1.5;}
function cropPixelAspect(p,c){return (c.w/c.h)*origAspect(p);}
function cropLabel(p){var st=cropState(p);return st==='auto'?'automatický ořez':st==='full'?'celá fotka bez ořezu':'ruční ořez';}
function cropBtnHTML(p){
  var st=cropState(p);
  return '<button class="cropbtn'+(st!=='auto'?' manual':'')+'" data-crop="open" title="Otevře originál, kde tahem myši vybereš obdélník ořezu">✂ upravit ořez</button>'+
    (st!=='auto'?'<span class="cropst">'+esc(cropLabel(p))+'</span>':'');
}
// náhled ořezu: bez ruční změny = dosavadní soubor img/crop; s ruční změnou = originál (img/orig) posunutý/zvětšený přes CSS
function cropThumbHTML(p,f,kind){
  var cls=kind==='bib'?'rpic':'crop';
  var st=cropState(p);
  // automatický ořez se kreslí z originálu podle orezy.js (stejně jako ruční), aby se projevil přepočet automatických ořezů
  var c=effCrop(p),ar=cropPixelAspect(p,c);
  var style='width:'+(100/c.w)+'%;left:'+(-100*c.x/c.w)+'%;top:'+(-100*c.y/c.h)+'%;';
  return '<span class="cropv '+cls+'" style="aspect-ratio:'+ar.toFixed(5)+'" data-cropprev="1" title="'+esc(cropLabel(p))+' (náhled z originálu)">'+
    '<img loading="lazy" decoding="async" src="img/orig/'+f+'" style="'+style+'" alt="ořez">'+
    (st==='auto'?'':'<span class="cropvlbl">'+esc(st==='full'?'celá fotka':'ruční ořez')+'</span>')+'</span>';
}
// ---------- editor ----------
var CE=null; // {p, rect, lock, ratio, drag}
function ceEl(){return document.getElementById('ce');}
function openCropEditor(p){
  var ce=ceEl();if(!ce)return;
  var c=effCrop(p);
  CE={p:p,rect:{x:c.x,y:c.y,w:c.w,h:c.h},lock:true,ratio:cropPixelAspect(p,c),drag:null,pending:null};
  document.getElementById('ceTitle').textContent=p.orig_nazev+' · '+esc(AUT_DESC[autOf(p)]||autOf(p))+' · '+p.cas_opraveny.slice(11,19);
  var img=document.getElementById('ceImg');
  img.onload=function(){ceLayout();};
  var small='img/orig/'+encodeURIComponent(p.soubor), big='img/orig-velke/'+encodeURIComponent(p.soubor);
  img.onerror=function(){if(img.getAttribute('src')!==small){img.onerror=null;img.src=small;}};
  img.src=big;   // velký náhled originálu (1600 px); když chybí, spadne na img/orig
  document.getElementById('ceLock').checked=true;
  ce.hidden=false;document.body.classList.add('ce-open');
  ceSync();
}
function closeCropEditor(){var ce=ceEl();if(ce)ce.hidden=true;document.body.classList.remove('ce-open');CE=null;}
function ceLayout(){
  if(!CE)return;
  var img=document.getElementById('ceImg'),stage=document.getElementById('ceStage'),body=document.querySelector('#ce .ce-body');
  if(img.naturalWidth&&body){
    var aw=body.clientWidth,ah=body.clientHeight;
    var k=Math.min(aw/img.naturalWidth,ah/img.naturalHeight);   // vyplní dostupné místo (i zvětšením)
    img.style.width=Math.floor(img.naturalWidth*k)+'px';img.style.height=Math.floor(img.naturalHeight*k)+'px';
  }
  stage.style.width=img.clientWidth+'px';stage.style.height=img.clientHeight+'px';
  ceDraw();
}
function ceDraw(){
  if(!CE)return;
  var r=CE.rect,box=document.getElementById('ceBox');
  box.style.left=(r.x*100)+'%';box.style.top=(r.y*100)+'%';box.style.width=(r.w*100)+'%';box.style.height=(r.h*100)+'%';
  var o=orzInfo(CE.p),txt='';
  if(o&&o.w){txt='výřez ≈ '+Math.round(r.w*o.w)+'×'+Math.round(r.h*o.h)+' px z originálu '+o.w+'×'+o.h+' px · ';}
  txt+='poměr stran '+cropPixelAspect(CE.p,r).toFixed(3)+' · stav: '+draftCropLabel();
  document.getElementById('ceInfo').textContent=txt;
}
function ceSync(){ceLayout();}
// popisek rozpracovaného obdélníku v editoru (ne uloženého stavu)
function draftCropLabel(){
  if(!CE)return '';
  var r=CE.rect,a=autoCrop(CE.p),saved=cropState(CE.p),savedTxt={auto:'automatický ořez',full:'celá fotka bez ořezu',rucne:'ruční ořez'}[saved];
  var near=function(c){return Math.abs(r.x-c.x)<2e-4&&Math.abs(r.y-c.y)<2e-4&&Math.abs(r.w-c.w)<2e-4&&Math.abs(r.h-c.h)<2e-4;};
  var d;
  if(CE.pending==='auto'||near(a))d='automatický ořez';
  else if(CE.pending==='full'||(r.x<=1e-4&&r.y<=1e-4&&r.w>=1-1e-4&&r.h>=1-1e-4))d='celá fotka bez ořezu';
  else d='ruční ořez';
  return d+(d!==savedTxt?' (uloženo: '+savedTxt+')':'');
}
function clampRect(r){
  r.w=Math.min(1,Math.max(0.01,r.w));r.h=Math.min(1,Math.max(0.01,r.h));
  r.x=Math.min(1-r.w,Math.max(0,r.x));r.y=Math.min(1-r.h,Math.max(0,r.y));
  return r;
}
function cePoint(ev){
  var st=document.getElementById('ceStage').getBoundingClientRect();
  return {x:Math.min(1,Math.max(0,(ev.clientX-st.left)/st.width)),y:Math.min(1,Math.max(0,(ev.clientY-st.top)/st.height))};
}
function ceDown(ev){
  if(!CE||ev.button!==0)return;
  var pt=cePoint(ev),hd=ev.target.closest('[data-h]');
  if(hd){CE.drag={mode:'resize',h:hd.dataset.h,start:pt,r0:clone(CE.rect)};}
  else if(ev.target.closest('#ceBox')){CE.drag={mode:'move',start:pt,r0:clone(CE.rect)};}
  else {CE.drag={mode:'new',start:pt,r0:clone(CE.rect)};}
  ev.preventDefault();
  try{document.getElementById('ceStage').setPointerCapture(ev.pointerId);}catch(e){}
}
function ceMove(ev){
  if(!CE||!CE.drag)return;
  var pt=cePoint(ev),d=CE.drag,r0=d.r0,A=origAspect(CE.p),r;
  if(Math.abs(pt.x-d.start.x)<0.002&&Math.abs(pt.y-d.start.y)<0.002)return;
  CE.pending=null;
  if(d.mode==='move'){
    r={x:r0.x+(pt.x-d.start.x),y:r0.y+(pt.y-d.start.y),w:r0.w,h:r0.h};
  } else if(d.mode==='new'){
    var x1=Math.min(d.start.x,pt.x),y1=Math.min(d.start.y,pt.y),x2=Math.max(d.start.x,pt.x),y2=Math.max(d.start.y,pt.y);
    r={x:x1,y:y1,w:x2-x1,h:y2-y1};
    if(CE.lock){
      // poměr stran = poměr aktuálního ořezu; šířka podle tahu, výška dopočtena
      var w=r.w,h=w*A/CE.ratio;
      var down=pt.y>=d.start.y, right=pt.x>=d.start.x;
      if(h>1){h=1;w=h*CE.ratio/A;}
      r.w=w;r.h=h;
      r.x=right?d.start.x:d.start.x-w; r.y=down?d.start.y:d.start.y-h;
    }
  } else { // resize rohem; protější roh pevný
    var hch=d.h, ax=(hch.indexOf('w')>=0)?r0.x+r0.w:r0.x, ay=(hch.indexOf('n')>=0)?r0.y+r0.h:r0.y;
    var w2=Math.abs(pt.x-ax), h2=Math.abs(pt.y-ay);
    if(CE.lock){
      // vezmi větší relativní změnu
      var hFromW=w2*A/CE.ratio, wFromH=h2*CE.ratio/A;
      if(hFromW>=h2){h2=hFromW;}else{w2=wFromH;}
    }
    r={w:w2,h:h2};r.x=(hch.indexOf('w')>=0)?ax-w2:ax;r.y=(hch.indexOf('n')>=0)?ay-h2:ay;
  }
  if(r.w<0.01||r.h<0.01){if(d.mode==='new')return;}
  CE.rect=clampRect(r);ceDraw();
}
function ceUp(ev){if(CE)CE.drag=null;}
function ceSetRect(c){if(!CE)return;CE.rect=clampRect({x:c.x,y:c.y,w:c.w,h:c.h});ceDraw();}
function ceSave(){
  if(!CE)return;var p=CE.p,e=entry(p),r=CE.rect,a=autoCrop(p);
  var same=Math.abs(r.x-a.x)<2e-4&&Math.abs(r.y-a.y)<2e-4&&Math.abs(r.w-a.w)<2e-4&&Math.abs(r.h-a.h)<2e-4;
  if(CE.pending==='auto'||same){delete e.crop;}
  else if(CE.pending==='full'||(r.x<=1e-4&&r.y<=1e-4&&r.w>=1-1e-4&&r.h>=1-1e-4)){e.crop='full';}
  else {e.crop={x:r6(r.x),y:r6(r.y),w:r6(r.w),h:r6(r.h)};}
  save();closeCropEditor();refreshV2([p]);
}
function cropInit(){
  var ce=ceEl();if(!ce)return;
  var stage=document.getElementById('ceStage');
  stage.addEventListener('pointerdown',ceDown);
  stage.addEventListener('pointermove',ceMove);
  stage.addEventListener('pointerup',ceUp);stage.addEventListener('pointercancel',ceUp);
  document.getElementById('ceLock').addEventListener('change',function(e){if(CE){CE.lock=e.target.checked;if(CE.lock)CE.ratio=cropPixelAspect(CE.p,CE.rect);}});
  document.getElementById('ceFull').addEventListener('click',function(){if(!CE)return;CE.pending='full';ceSetRect(FULLC);});
  document.getElementById('ceAuto').addEventListener('click',function(){if(!CE)return;CE.pending='auto';ceSetRect(autoCrop(CE.p));});
  document.getElementById('ceOk').addEventListener('click',ceSave);
  document.getElementById('ceCancel').addEventListener('click',closeCropEditor);
  window.addEventListener('resize',function(){ceLayout();});
  document.addEventListener('keydown',function(ev){if(ev.key==='Escape'&&CE){closeCropEditor();}});
}
// klik na „upravit ořez“ (karta i pohled podle čísla)
document.addEventListener('click',function(ev){
  var b=ev.target.closest('button[data-crop="open"]');if(!b)return;
  var host=b.closest('article.card')||b.closest('.rpi');if(!host)return;
  ev.preventDefault();ev.stopPropagation();
  openCropEditor(P[+host.dataset.i]);
},true);
// ======================= /ořez =======================

// ======================= našeptávač běžců ve štítku (jen běžci ve výsledcích 2026, tj. ROSTER_BIB) =======================
// Hledání podle příjmení/jména (bez diakritiky, na pořadí slov nezáleží) i podle startovního čísla. Výběr vyplní pole ve stejném formátu
// jako dřív (lab(r) = „číslo – Příjmení Jméno (kategorie)“), takže parseBib, ukládání i export zůstávají beze změny. Ruční zadání funguje dál.
var SUG={el:null,inp:null,items:[],hi:-1,idx:null};
function sugIndex(){   // index se předpočítá jednou, při prvním použití
  if(SUG.idx)return SUG.idx;
  SUG.idx=ROSTER_BIB.map(function(r){
    var y=/^\d{8}$/.test(r.r||'')?+String(r.r).slice(0,4):0;   // id běžce začíná rokem narození
    var nn=norm(r.n);
    return {r:r,c:String(r.c),nn:nn,tok:nn.split(/\s+/).filter(Boolean),meta:[r.o||'',(y>=1900&&y<=2030)?String(y):''].filter(Boolean).join(', ')};
  });
  return SUG.idx;
}
function sugSearch(q){
  var qt=norm(q).split(/\s+/).filter(function(t){return /[a-z0-9]/.test(t);});
  if(!qt.length)return [];
  var nq=qt.join(' '),idx=sugIndex(),out=[];
  idx.forEach(function(e){
    var sc=0;
    var all=qt.every(function(t){return (/^\d+$/.test(t)&&e.c.indexOf(t)===0)||e.tok.some(function(w){return w.indexOf(t)===0;});});
    if(all){
      if(qt.length===1&&e.c===nq)sc=100;
      else if(qt.length===1&&/^\d+$/.test(nq)&&e.c.indexOf(nq)===0)sc=80;
      else sc=(e.nn.indexOf(nq)===0)?70:60;
    } else if(!/^\d+$/.test(nq)&&e.nn.indexOf(nq)>=0)sc=40;
    if(sc)out.push({e:e,s:sc});
  });
  out.sort(function(a,b){return b.s-a.s||(a.s===80||a.s===100?a.e.r.c-b.e.r.c:a.e.nn.localeCompare(b.e.nn));});
  return out.slice(0,12).map(function(x){return x.e;});
}
function sugEl(){
  if(!SUG.el){var d=document.createElement('div');d.id='sugg';d.hidden=true;d.setAttribute('role','listbox');document.body.appendChild(d);SUG.el=d;}
  return SUG.el;
}
function sugHide(){if(SUG.el)SUG.el.hidden=true;SUG.inp=null;SUG.items=[];SUG.hi=-1;}
function sugOpen(){return !!(SUG.el&&!SUG.el.hidden&&SUG.inp&&SUG.inp.isConnected);}
function sugShow(inp){
  var items=sugSearch(inp.value);
  if(!items.length){sugHide();return;}
  var el=sugEl();SUG.inp=inp;SUG.items=items;SUG.hi=-1;
  el.innerHTML=items.map(function(e,i){return '<div class="sg" role="option" data-k="'+i+'"><b>'+e.r.c+'</b> '+esc(e.r.n)+(e.meta?' <small>('+esc(e.meta)+')</small>':'')+'</div>';}).join('');
  el.hidden=false;sugPlace();
}
function sugPlace(){   // umístí seznam pod (nebo nad) pole; při posunu stránky ho jen přesune, zavře ho až když pole zmizí z obrazovky
  var el=SUG.el,inp=SUG.inp;if(!el||!inp)return;
  var r=inp.getBoundingClientRect();
  if(r.bottom<0||r.top>window.innerHeight){sugHide();return;}
  el.style.left=Math.max(0,Math.min(r.left,window.innerWidth-300))+'px';el.style.minWidth=Math.max(r.width,280)+'px';
  var top=r.bottom+2;if(top+el.offsetHeight>window.innerHeight&&r.top>el.offsetHeight+4)top=r.top-el.offsetHeight-2;
  el.style.top=top+'px';
}
function sugMove(d){
  var n=SUG.items.length;if(!n)return;
  SUG.hi=SUG.hi<0?(d>0?0:n-1):(SUG.hi+d+n)%n;
  Array.prototype.forEach.call(SUG.el.children,function(c,i){c.classList.toggle('on',i===SUG.hi);if(i===SUG.hi)c.scrollIntoView({block:'nearest'});});
}
function sugPick(k){
  var e=SUG.items[k],inp=SUG.inp;if(!e||!inp)return;
  inp.value=lab(e.r);sugHide();inp.focus();
}
function suggInit(){
  sugEl();
  document.addEventListener('input',function(ev){var t=ev.target;if(t&&t.matches&&t.matches('input.edit,input[data-add]'))sugShow(t);});
  document.addEventListener('keydown',function(ev){
    if(!sugOpen()||ev.target!==SUG.inp)return;
    var k=ev.key;
    if(k==='ArrowDown'||k==='ArrowUp'){ev.preventDefault();ev.stopPropagation();sugMove(k==='ArrowDown'?1:-1);}
    else if(k==='Enter'&&SUG.hi>=0){ev.preventDefault();ev.stopPropagation();sugPick(SUG.hi);}   // vybrat jen vyplní pole; potvrzení štítku dál Enter / tlačítko
    else if(k==='Escape'){ev.preventDefault();ev.stopPropagation();sugHide();}
    else if(k==='Tab')sugHide();
  },true);
  sugEl().addEventListener('mousedown',function(ev){ev.preventDefault();var c=ev.target.closest('.sg');if(c)sugPick(+c.dataset.k);});
  document.addEventListener('focusout',function(ev){if(ev.target===SUG.inp)sugHide();});
  window.addEventListener('scroll',function(ev){if(sugOpen()&&ev.target!==SUG.el)sugPlace();},true);
  window.addEventListener('resize',function(){if(sugOpen())sugPlace();});
}
// ======================= /našeptávač =======================

window.__mcvv={uploadPayload:uploadPayload,applyStatus:applyStatus,refreshStatusFromServer:refreshStatusFromServer,S:function(){return S;},kdeOf:kdeOf,autOf:autOf,pripOf:pripOf,blockExport:blockExport,V:V,SEL:SEL,setView:setView,refreshV2:refreshV2,exportData:exportData,parseBib:parseBib,act:act,P:P,visible:visible,sugSearch:sugSearch,remaining:remainingCounts};
function initAll(){init();cropInit();suggInit();}
if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',initAll);else initAll();
})();
