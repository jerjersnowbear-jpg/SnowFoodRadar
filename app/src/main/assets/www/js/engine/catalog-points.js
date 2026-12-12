import {geographicConflict} from './geography.js';
// Accept only explicit point evidence. A valid row is structurally checked,
// not independently verified merely because it came from an imported file.
export function pointIdentity(name,address){return [name,address].map(v=>String(v||'').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')).join('|');}
export function validPointEvidence(r,now=Date.now()){
 if(!r||typeof r.name!=='string'||!r.name.trim()||typeof r.address!=='string'||!r.address.trim()||!Number.isFinite(r.lat)||!Number.isFinite(r.lng)||Math.abs(r.lat)>90||Math.abs(r.lng)>180||!['rooftop','entrance','surveyed'].includes(r.precision))return false;
 if(typeof r.checked!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(r.checked))return false;
 const d=Date.parse(r.checked+'T00:00:00Z');if(!Number.isFinite(d)||d>now||new Date(d).toISOString().slice(0,10)!==r.checked)return false;
 try{const u=new URL(r.source);if(u.protocol!=='https:'||u.username||u.password)return false;}catch{return false;}
 return !geographicConflict({address:r.address},r);
}
export function validateCatalogPoints(raw,tours,now=Date.now()){
 if(!raw||raw.schema!==1||!Array.isArray(raw.points)||raw.points.length>6000)throw Error('Invalid coordinate evidence pack');
 const keys=new Set(tours.flatMap(t=>t.stops.map(s=>pointIdentity(s.name,s.address)))),accepted=new Map(),rejected=[];
 for(const r of raw.points){
  const k=pointIdentity(r?.name,r?.address);
  if(!keys.has(k)||!validPointEvidence(r,now)){rejected.push({name:String(r?.name||''),reason:'Invalid evidence or unmatched catalog identity'});continue;}
  if(accepted.has(k)){const old=accepted.get(k);if(Math.abs(old.lat-r.lat)>0.0005||Math.abs(old.lng-r.lng)>0.0005)throw Error('Conflicting coordinates for '+r.name);continue;}
  accepted.set(k,{name:r.name,address:r.address,lat:r.lat,lng:r.lng,precision:r.precision,source:r.source,checked:r.checked});
 }
 return {points:[...accepted.values()],rejected,coverage:accepted.size,totalVenues:keys.size};
}
let bundled=new Map();
export function installCatalogPoints(raw,tours){const validated=validateCatalogPoints(raw,tours);bundled=new Map(validated.points.map(p=>[pointIdentity(p.name,p.address),p]));return validated;}
export function catalogPoint(stop){return bundled.get(pointIdentity(stop.name,stop.address))||null;}
