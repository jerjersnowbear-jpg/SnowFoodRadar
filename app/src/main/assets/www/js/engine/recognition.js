// Local evidence and place candidates. No account, external AI, or current-location
// inference is required. Provenance is kept separate from an actual branch match.
import { analyzeText } from './extract.js';
import { normName, nameSimilarity, scoreCandidate, haversine, addressMatches, stateAbbr } from './match.js';
import { addressRegion, geographicConflict } from './geography.js';
import { lookupCity } from '../data/cities.js';
import { catalogPoint, installCatalogPoints } from './catalog-points.js';

const clean = (s,n=300) => String(s||'').trim().slice(0,n);
const point = p => Number.isFinite(p.lat) && Number.isFinite(p.lng) && Math.abs(p.lat)<=90 && Math.abs(p.lng)<=180;
const cap = s => s.replace(/(^|[\s-])\p{L}/gu, c=>c.toUpperCase());
export function spokenHints(transcript) {
  const hints=[];
  // Offline ASR output is usually lowercase and has no punctuation. Require an
  // explicit venue cue AND a city before promoting a spoken phrase to a named clue.
  for (const m of String(transcript||'').matchAll(/\b(?:we(?:'re| are) at|we(?:'re| are) visiting|today (?:we(?:'re| are) )?visiting|we went to|restaurant called|place called|we stopped by)\s+([\p{L}\p{N}'’& -]{2,65}?)\s+(?:here )?in\s+([\p{L} .'’-]{2,55})/giu)) {
    const words=m[2].trim().split(/\s+/);
    let city=null;
    for(let n=Math.min(6,words.length);n>=1&&!city;n--) {
      const part=words.slice(0,n).join(' ');
      // Try "Richmond Virginia" before accepting the shorter city token.
      for(let k=1;k<n&&!city;k++) city=lookupCity(words.slice(0,k).join(' '),words.slice(k,n).join(' '));
      if(!city)city=lookupCity(part);
    }
    if(city && m[1].trim().split(/\s+/).length<=7) hints.push('Restaurant: '+cap(m[1].trim())+' in '+city.name+', '+city.region);
    if(hints.length>=5)break;
  }
  return hints.join('\n');
}
export function readEvidence(ctx) {
  const voice=clean(ctx.transcript,8000), speech=spokenHints(voice), base=analyzeText(ctx);
  if(!voice)return tag(base,ctx);
  // Voice text is independent of the visual OCR and platform caption.
  const spoken=analyzeText({caption:[voice,speech].filter(Boolean).join('\n')});
  const combined=analyzeText({...ctx,ocr:[ctx.ocr,speech].filter(Boolean).join('\n'),caption:[ctx.caption,voice].filter(Boolean).join('\n')});
  let result=mergeEvidence(base,combined);
  result=mergeEvidence(result,spoken);
  return tag(result,ctx);
}
function same(a,b) {
  return !!normName(a.name)&&normName(a.name)===normName(b.name)
    && !(a.address&&b.address&&normName(a.address)!==normName(b.address))
    && !(a.region&&b.region&&stateAbbr(a.region).toUpperCase()!==stateAbbr(b.region).toUpperCase())
    && !(a.city&&b.city&&normName(a.city)!==normName(b.city))
    && !geographicConflict(a,b)&&!geographicConflict(b,a);
}
function mergeEvidence(a,b) {
  const places=(a.places||[]).map(p=>({...p}));
  for(const q of b.places||[]) {
    const p=places.find(x=>same(x,q));
    if(p) {
      for(const k of ['address','city','region','country','cityRef','evidence'])if(!p[k]&&q[k])p[k]=q[k];
      p.confidence=Math.max(p.confidence||0,q.confidence||0);
    } else if(places.length<6)places.push({...q});
  }
  return {...a,places:places.sort((x,y)=>(y.confidence||0)-(x.confidence||0)).slice(0,6),
    addresses:[...new Set([...(a.addresses||[]),...(b.addresses||[])])],city:a.city||b.city,
    dishes:[...new Set([...(a.dishes||[]),...(b.dishes||[])])].slice(0,8),
    cuisine:a.cuisine||b.cuisine,isFood:Math.max(a.isFood||0,b.isFood||0),recipe:!!(a.recipe||b.recipe)};
}
function tag(result,ctx) {
  const inputs=[['location tag',ctx.location],['caption',ctx.caption],['share text',ctx.sharedText],['on-screen text',ctx.ocr],['voiceover',ctx.transcript],['user hint',ctx.hint],['page text',ctx.pageText]];
  return {...result,places:(result.places||[]).map(p=>{
    const key=normName(p.name);
    const evidenceSources=inputs.filter(([,s])=>key&&(' '+normName(s)+' ').includes(' '+key+' ')).map(([k])=>k);
    return {...p,evidenceSources};})};
}
export function combineAiEvidence(free,ai) {
  // Retain explicit street-level clues and independently supported venue names;
  // speculative text fragments should not overwhelm the multimodal result.
  if(!ai.places?.length)return free;
  const keep={...free,places:(free.places||[]).filter(p=>p.address||(p.evidenceSources||[]).length>=2)};
  const merged=mergeEvidence(ai,keep);
  // A reliable explicit address is more useful than a generated name alone.
  if(ai.places.length===1 && free.places?.length===1 && same(ai.places[0],free.places[0])) {
    const p=merged.places.find(x=>same(x,free.places[0]));
    if(p){p.evidenceSources=[...new Set(['optional AI',...(free.places[0].evidenceSources||[])])];}
  }
  return merged;
}

export function identityClues(text) {
  const raw=String(text||'').slice(0,22000);
  const phones=[...raw.matchAll(/(?:\+1[ .-]?)?\(?\b([2-9]\d{2})\)?[ .-]?(\d{3})[ .-]?(\d{4})\b/g)].map(x=>x.slice(1).join(''));
  const domains=[...raw.matchAll(/\b(?:https?:\/\/|www\.)([a-z\d.-]+\.[a-z]{2,})(?:\/[^\s]*)?/gi)].map(x=>x[1].toLowerCase().replace(/^www\./,'')).filter(x=>!/(^|\.)(instagram|facebook|tiktok|youtube|google|youtu|x|twitter)\./.test(x));
  return {phones:[...new Set(phones)],domains:[...new Set(domains)]};
}
function confirmed(p){return !!p.recognitionConfirmedAt||(['picked','dropped','maps-link'].includes(p.match?.by)&&!p.match?.guess);}
function cityAgrees(w,p,c) {
  const a=addressRegion(w.address);
  const city=a?.city||w.city||c.cityRef?.name,region=a?.region||w.region||c.cityRef?.region;
  return !!(city&&region&&normName(city)===normName(p.city) &&
        stateAbbr(region).toUpperCase()===stateAbbr(p.region).toUpperCase());
}
export function rememberCorrection(store,p,aliases=[]) {
  if(!p)return;
  const names=[...new Set([...(p.recognitionAliases||[]),...aliases,p.name].map(x=>clean(x,80)).filter(x=>x&&normName(x)!==normName(p.name)))].slice(-20);
  store.updatePlace(p.id,{recognitionAliases:names,recognitionConfirmedAt:Date.now()});
}
function record(p,provider) {
  const a=addressRegion(p.address)||{};
  const street=clean(p.street||String(p.address||'').split(',')[0]);
  return {...p,city:p.city||a.city||'',region:p.region||a.region||'',country:p.country||a.country||'',
    street,housenumber:p.housenumber||street.match(/^\d+/)?.[0]||'',isFood:true,
    kind:p.kind||'amenity:restaurant',provider};
}
// Overture regional JSON/GeoJSON packs: accept food categories and valid coordinates,
// preserve provenance, never claim data freshness or operating status.
export function parseRestaurantPack(raw) {
  const input=typeof raw==='string'?JSON.parse(raw):raw;
  const rows=Array.isArray(input)?input:input?.features||input?.places;
  if(!Array.isArray(rows)||rows.length>50000)throw Error('Expected a regional restaurant JSON or GeoJSON pack (up to 50,000 records)');
  const out=[],seen=new Set();
  for(const row of rows) {
    const p=row?.properties||row||{}, coords=row?.geometry?.coordinates;
    const categories=JSON.stringify([p.categories,p.category,p.basic_category,p.kind]).toLowerCase();
    if(!/restaurant|fast_food|cafe|coffee_shop|bakery|food_truck|ice_cream|pizzeria|pizza_restaurant|barbecue|diner|pub|brewer|bar_and_grill/.test(categories))continue;
    const a=Array.isArray(p.addresses)?p.addresses[0]||{}:{};
    const region=clean(a.region||p.region,80).replace(/^US-/i,'');
    const address=typeof p.address==='string'?p.address:[a.freeform,a.locality,[region,a.postcode].filter(Boolean).join(' '),a.country].filter(Boolean).join(', ');
    const lat=coords?.[1]??p.lat,lng=coords?.[0]??p.lng;
    const name=clean(p.names?.primary||p.name,100);
    if(!name||!point({lat,lng})||!address)continue;
    const r=record({name,address:clean(address),lat,lng,city:clean(a.locality||p.city,80),
      region,country:clean(a.country||p.country,40),
      phones:(Array.isArray(p.phones)?p.phones:[]).slice(0,4).map(x=>clean(x,40)),
      websites:(Array.isArray(p.websites)?p.websites:[]).slice(0,4).map(x=>clean(x,250)),
      catalogId:clean(p.id,100),dataSource:clean(p.dataSource||input?.metadata?.source,160),dataRelease:clean(p.dataRelease||input?.metadata?.release,80)},'regional data pack');
    const key=[normName(r.name),normName(r.address),r.lat.toFixed(4),r.lng.toFixed(4)].join('|');
    if(!seen.has(key)){seen.add(key);out.push(r);}
  }
  if(!out.length)throw Error('No geocoded restaurant records found in this pack');
  return out;
}
let tourCache;
export function createTourRecognitionCatalog(fetcher=globalThis.fetch) {
  return async () => {
    if(tourCache)return tourCache;
    if(typeof fetcher!=='function')return [];
    const read=async file=>{const r=await fetcher(new URL('../../data/tours/'+file,import.meta.url));if(!r.ok)throw Error('Catalog unavailable');return r.json();};
    tourCache=(async()=>{
      const [a,b,points]=await Promise.all([read('index-1.json'),read('index-2.json'),read('coordinates.json')]);
      const files=[...new Set([...a,...b].map(t=>t.file))];
      const tours=(await Promise.all(files.map(read))).flat();
      installCatalogPoints(points,tours);
      return tours.flatMap(t=>t.stops).map(s=>{
        const p=catalogPoint(s);
        return record({...s,...(p||{}),lat:p?.lat??null,lng:p?.lng??null},'food tour catalog');
      });
    })().catch(()=>{tourCache=null;return [];});
    return tourCache;
  };
}
// The two comparatively large, immutable catalog arrays are indexed once per
// import. Saved restaurants are small and re-indexed so corrections take effect.
const indexes=new WeakMap();
const phoneKey=x=>String(x||'').replace(/\D/g,'').slice(-10);
function catalogIndex(rows,cache=true) {
  if(cache&&indexes.has(rows))return indexes.get(rows);
  const byName=new Map(),byPhone=new Map();
  const push=(m,k,p)=>{if(!k)return;let a=m.get(k);if(!a)m.set(k,a=[]);a.push(p);};
  for(const p0 of rows){
    if(!p0?.name)continue;
    const p=p0.provider?p0:record(p0,'regional data pack');
    for(const n of new Set([p.name,...(p.recognitionAliases||[])].map(normName)))push(byName,n,p);
    for(const n of new Set((p.phones||[]).map(phoneKey)))if(n.length===10)push(byPhone,n,p);
  }
  const index={byName,byPhone};
  if(cache)indexes.set(rows,index);
  return index;
}
function indexesFor(store,tourRows){
  return [catalogIndex(store.db.places.filter(confirmed).map(p=>record(p,'your confirmed restaurants')),false),
    catalogIndex(store.settings.recognitionPack||[]),catalogIndex(tourRows)];
}
const genericSign=new Set(['restaurant','food','menu','order','open','pizza','coffee','bar','grill','kitchen','cafe','welcome','special','fresh','delicious','best','the','house','and']);
// Exact OCR wordmarks on otherwise unrecognised covers, with independent city
// or branch-phone evidence. This is text recognition, not image classification.
export function wordmarkEvidence(ctx,analysis,store,tourRows=[]) {
  if(analysis.recipe||analysis.places.length||!ctx.ocr)return analysis;
  const idx=indexesFor(store,tourRows),clues=identityClues([ctx.ocr,ctx.caption,ctx.location,ctx.sharedText].join(' '));
  const lines=[...new Set(String(ctx.ocr).split(/\r?\n/).map(normName))].filter(n=>{
    const w=n.split(' ');return n.length>=6&&w.length>=2&&w.length<=8&&w.some(t=>t.length>=3&&!genericSign.has(t)&&!/\d/.test(t));
  }).slice(0,80);
  const found=[];
  for(const key of lines){
    const rows=[...new Set(idx.flatMap(i=>i.byName.get(key)||[]))];
    const matches=rows.filter(p=>{
      const city=analysis.city;
      const phone=(p.phones||[]).some(x=>clues.phones.includes(phoneKey(x)));
      return (cityAgrees({},p,{cityRef:city})||phone)&&!geographicConflict({},p,{cityRef:city});
    });
    if(!matches.length)continue;
    const representative=matches[0],city=analysis.city;
    found.push({name:representative.name,city:city?.name||'',region:city?.region||'',country:city?.country||'',
      cityRef:city||null,address:'',confidence:0.76,evidence:'Exact text on a sign matched a local listing',
      evidenceSources:['on-screen text','local wordmark index']});
  }
  if(!found.length)return analysis;
  return {...analysis,isFood:Math.max(analysis.isFood||0,0.5),places:found.slice(0,6)};
}
export function localMatches(want,ctx,store,tourRows=[]) {
  const clues=identityClues(ctx.text), candidates=[];
  const name=normName(want.name);
  if(!name)return candidates;
  const idx=indexesFor(store,tourRows);
  const rows=new Set(idx.flatMap(i=>[...(i.byName.get(name)||[]),...clues.phones.flatMap(n=>i.byPhone.get(n)||[])]));
  for(const p of rows) {
    const exact=name===normName(p.name)||(p.recognitionAliases||[]).some(a=>normName(a)===name);
    const address=!!want.address&&addressMatches(want.address,p)&&(!addressRegion(want.address)||cityAgrees(want,p,ctx))&&!geographicConflict(want,p,ctx);
    const city=cityAgrees(want,p,ctx);
    const phone=(p.phones||[]).some(x=>clues.phones.includes(phoneKey(x)));
    // Chain-wide websites never prove a particular branch, even if the phone's
    // current location happens to be close. Require city/address or phone.
    const website=(p.websites||[]).some(x=>identityClues(/^https?:|^www\./i.test(x)?x:'https://'+x).domains.some(d=>clues.domains.includes(d)));
    if((!exact&&!phone)||!(address||city||phone)||geographicConflict(want,p,ctx))continue;
    const score=scoreCandidate({...want,name:exact?p.name:want.name},p,ctx);
    if(!exact&&score.sim<0.68)continue;
    const bonus=phone?0.12:(website?0.03:0);
    candidates.push({place:p,sim:exact?1:score.sim,score:Math.min(1,score.score+bonus),raw:score.raw+bonus,
      reasons:[...score.reasons,p.provider,...(phone?['phone matches']:website?['website corroborates name']:[])],exactAddress:address});
  }
  return mergeCandidates([],candidates).sort((a,b)=>b.raw-a.raw).slice(0,12);
}
// Merge imports without silently throwing away an earlier regional extract.
// Keep the existing 50,000-row bound so map storage/backup remains manageable.
export function mergeRestaurantPacks(previous,added){
  const rows=new Map();
  for(const p of [...previous,...added]){
    const k=[normName(p.name),normName(p.address),p.lat?.toFixed(4),p.lng?.toFixed(4)].join('|');
    const old=rows.get(k);
    rows.set(k,old?{...old,...p,phones:[...new Set([...(old.phones||[]),...(p.phones||[])])].slice(0,4),
      websites:[...new Set([...(old.websites||[]),...(p.websites||[])])].slice(0,4)}:p);
    if(rows.size>50000)throw Error('Combined local packs exceed 50,000 records. Remove old data or import a smaller region.');
  }
  return [...rows.values()];
}
export function mergeCandidates(remote,local) {
  const out=[];
  for(const c of [...remote,...local]){
    const p=c.place,found=out.find(x=>normName(x.place.name)===normName(p.name)&&
      (point(x.place)&&point(p)?haversine(x.place,p)<80:!!normName(p.address)&&normName(x.place.address)===normName(p.address)));
    if(!found){out.push({...c,reasons:[...(c.reasons||[])]});continue;}
    found.reasons=[...new Set([...found.reasons,...(c.reasons||[])])];
    if(!point(found.place)&&point(p))found.place=p;
    found.raw=Math.max(found.raw??found.score,c.raw??c.score);
    found.score=Math.max(found.score,c.score); found.sim=Math.max(found.sim,c.sim);
  }
  return out.sort((a,b)=>(b.raw??b.score)-(a.raw??a.score));
}
export function mappedLocal(candidates){return candidates.filter(c=>point(c.place));}
export function uniqueAddressHint(candidates) {
  const a=[...new Map(candidates.filter(c=>c.place.address&&c.sim>=.95).map(c=>[normName(c.place.address),c.place.address])).values()];
  return a.length===1?a[0]:'';
}
