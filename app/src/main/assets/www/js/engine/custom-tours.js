import {locationKey,validPoint,stopKey} from './tours.js';
import {categoriesFor,CATEGORIES} from './tour-discovery.js';
export function cleanCustomTours(raw){
 if(!Array.isArray(raw))return [];
 const seen=new Set();
 return raw.slice(0,100).filter(t=>t&&typeof t.id==='string'&&/^custom-[a-z0-9]{1,40}$/.test(t.id)&&typeof t.title==='string'&&t.title.trim()&&!seen.has(t.id)&&seen.add(t.id)).map(t=>({id:t.id,title:t.title.trim().slice(0,80),refs:[...new Set((Array.isArray(t.refs)?t.refs:[]).filter(k=>typeof k==='string'&&/^(?:T\d{3}:\d{1,2}|P:p-[a-z0-9_-]{1,64})$/i.test(k)))].slice(0,100)}));
}
export function catalogRefs(catalog){
 const m=new Map();for(const t of catalog)for(const s of t.stops)m.set(stopKey(t.id,s.number),{tour:t,stop:s});return m;
}
export function combinedRefs(catalog,places){
 const refs=new Map(catalog);
 for(const p of places){if(!p.name||!p.address||p.sample||!/^p-[a-z0-9_-]{1,64}$/i.test(p.id))continue;
 refs.set('P:'+p.id,{tour:{id:'personal',title:'My saved restaurants'},stop:{name:p.name,address:p.address,dish:(p.dishes||[]).map(d=>d.name).filter(Boolean).join(', ')||'Choose a dish',number:1,personalId:p.id,status:'Personally saved; operating status not verified',checked:'',notes:'',operating:'',menu:''}});}
 return refs;
}
export function addCustomRef(custom,key,refs){
 const hit=refs.get(key);if(!hit)return custom;
 const identity=locationKey(hit.stop.name,hit.stop.address);
 if(custom.refs.length>=100||custom.refs.some(k=>{const x=refs.get(k);return x&&locationKey(x.stop.name,x.stop.address)===identity;}))return custom;
 return {...custom,refs:[...custom.refs,key]};
}
export function materializeCustom(custom,refs){
 return {...custom,custom:true,stops:custom.refs.map(k=>refs.get(k)).filter(Boolean).map((x,i)=>({...x.stop,number:i+1,originalTour:x.tour.id,originalTitle:x.tour.title,originalNumber:x.stop.number}))};
}
export function visitKey(t,s){return s.personalId?'P:'+s.personalId:stopKey(s.originalTour||t.id,s.originalNumber||s.number);}
export function mapTourResults(rows,pointFor){
 const result=[],seen=new Set();let unmapped=0;
 for(const row of rows){const s=row.stop,key=locationKey(s.name,s.address);if(seen.has(key))continue;seen.add(key);const p=pointFor(s);if(!validPoint(p)){unmapped++;continue;}const ref=row.members[0];result.push({id:'tour-pin-'+result.length,name:s.name,address:s.address,lat:p.lat,lng:p.lng,emoji:'🍽️',status:'want',sourceIds:[],tourId:ref.tourId,number:ref.number,personalId:s.personalId||null});}
 return {pins:result,unmapped};
}
export function recommendTours(rows,places=[],favorites={}){
 const weights=new Map(),boost=(k,n)=>weights.set(k,(weights.get(k)||0)+n);
 for(const p of places){const text=[p.name,p.cuisine,p.cuisineText,...(p.dishes||[]).map(d=>d.name)].join(' ');for(const k of categoriesFor(text))if(k!=='regional')boost(k,p.status==='been'&&p.verdict==='yes'?3:1);}
 for(const r of rows)if(favorites[r.tour.id])for(const k of r.tour.categories)if(k!=='regional')boost(k,2);
 return rows.map(r=>{const cats=r.tour.categories.filter(k=>weights.has(k)),score=cats.reduce((n,k)=>n+weights.get(k),0),near=Number.isFinite(r.nearest)&&r.nearest<=100;
 return {...r,recommendScore:score*4+(near?2:0)+(r.progress>0&&r.progress<r.tour.stops.length?1:0),recommendReason:cats.length?'Matches your saved food interests: '+cats.map(k=>CATEGORIES.find(c=>c[0]===k)?.[2]||k).join(', '):near?'Known or estimated stop within 100 miles':r.progress?'Continue a tour you started':'Explore a different food tour'};}).filter(r=>r.recommendScore>0).sort((a,b)=>b.recommendScore-a.recommendScore||a.nearest-b.nearest||a.tour.title.localeCompare(b.tour.title));
}
