import {locationKey,validPoint} from './tours.js';
import {haversine} from './match.js';
import {geographicConflict} from './geography.js';
const uniq=a=>[...new Set(a.filter(Boolean))];
export function duplicatePair(a,b){
 if(!a||!b||a.id===b.id||a.sample||b.sample||a.match?.guess||b.match?.guess||a.match?.branchGuess||b.match?.branchGuess)return false;
 if(!a.name||!b.name||!a.address||!b.address)return false;
 if(geographicConflict({address:a.address,country:a.country},b)||geographicConflict({address:b.address,country:b.country},a))return false;
 if(locationKey(a.name,a.address)!==locationKey(b.name,b.address))return false;
 if(validPoint(a)&&validPoint(b)&&haversine(a,b)>100)return false;
 // Conflicting provider identities may indicate different tenants.
 if(a.osm&&b.osm&&a.osm!==b.osm)return false;
 return true;
}
export function duplicateCandidates(places){
 const buckets=new Map(),out=[];
 for(const p of places){const k=locationKey(p.name,p.address);const list=buckets.get(k)||[];for(const a of list)if(duplicatePair(a,p))out.push({keep:a.id,remove:p.id,name:a.name,address:a.address});list.push(p);buckets.set(k,list);}
 return out;
}
export function mergePlaceData(a,b){
 if(!duplicatePair(a,b))throw Error('Restaurants no longer match safely');
 // Distinct ratings, verdicts and visit dates are kept as text rather than silently discarded.
 const notes=uniq([a.notes,b.notes,
  a.rating&&b.rating&&a.rating!==b.rating?'Merged duplicate rating: '+b.rating+'/5':null,
  a.verdict&&b.verdict&&a.verdict!==b.verdict?'Merged duplicate verdict: '+b.verdict:null,
  a.visitedAt&&b.visitedAt&&a.visitedAt!==b.visitedAt?'Merged duplicate visit: '+new Date(b.visitedAt).toISOString():null,
  a.price&&b.price&&a.price!==b.price?'Merged duplicate price: '+b.price:null,
  a.cuisine&&b.cuisine&&a.cuisine!==b.cuisine?'Merged duplicate cuisine: '+b.cuisine:null]);
 if(notes.join('\n\n').length>4000)throw Error('Combined notes exceed backup limit; merge manually');
 const dishes=new Map();
 for(const d of [...(a.dishes||[]),...(b.dishes||[])]){const k=String(d.name||'').trim().toLowerCase();if(!k)continue;const old=dishes.get(k);dishes.set(k,old?{...old,tried:!!(old.tried||d.tried),sourceIds:uniq([...(old.sourceIds||[]),...(d.sourceIds||[])])}:{...d,sourceIds:[...(d.sourceIds||[])]});}
 const refs=new Map();for(const r of [...(a.tourRefs||[]),...(b.tourRefs||[])])refs.set(r.tourId+':'+r.number,r);
 const branches=new Map();for(const r of [...(a.branches||[]),...(b.branches||[])])branches.set(locationKey(r.name,r.address),r);
 if(dishes.size>60||refs.size>50||branches.size>20)throw Error('Merged item would exceed backup limits; merge manually');
 const better=validPoint(a)?a:b;
 return {...a,lat:better.lat??null,lng:better.lng??null,osm:better.osm||a.osm||b.osm||'',kind:better.kind||a.kind||b.kind,match:better.match||a.match||b.match,
  city:a.city||b.city,region:a.region||b.region,country:a.country||b.country,cuisine:a.cuisine||b.cuisine,cuisineText:a.cuisineText||b.cuisineText,price:a.price||b.price,
  notes:notes.join('\n\n'),dishes:[...dishes.values()],tourRefs:[...refs.values()],branches:[...branches.values()],sourceIds:uniq([...(a.sourceIds||[]),...(b.sourceIds||[])]),lists:uniq([...(a.lists||[]),...(b.lists||[])]),
  status:a.status==='been'||b.status==='been'?'been':'want',visitedAt:Math.max(a.visitedAt||0,b.visitedAt||0)||undefined,rating:a.rating||b.rating,verdict:a.verdict||b.verdict,createdAt:Math.min(a.createdAt||Date.now(),b.createdAt||Date.now()),updatedAt:Date.now()};
}
