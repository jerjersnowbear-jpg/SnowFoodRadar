import {validPoint,locationKey} from './tours.js';
import {haversine,corridor} from '../ui/spatial.js';
export function routingBase(value){
 if(!value)return '';
 try{const u=new URL(value);if(u.protocol!=='https:'||u.username||u.password||u.search||u.hash)return '';return u.href.replace(/\/+$/,'');}catch{return '';}
}
export async function roadRoute(http,base,from,to){
 base=routingBase(base);if(!base||!validPoint(from)||!validPoint(to))return null;
 // Approximate start protects the user's exact position. Destination is a selected public place.
 const pair=(p,dp)=>p.lng.toFixed(dp)+','+p.lat.toFixed(dp);
 const url=base+'/route/v1/driving/'+pair(from,3)+';'+pair(to,5)+'?overview=full&geometries=geojson&steps=false';
 const res=await http({url,headers:{Accept:'application/json'},timeoutMs:15000});
 if(!res?.ok)throw Error('Routing service unavailable');
 const data=JSON.parse(res.body),r=data.routes?.[0],coords=r?.geometry?.coordinates;
 if(data.code!=='Ok'||!Array.isArray(coords)||coords.length<2||coords.length>100000||!coords.every(p=>Array.isArray(p)&&validPoint({lng:p[0],lat:p[1]}))||!Number.isFinite(r.distance)||r.distance<0||!Number.isFinite(r.duration)||r.duration<0)throw Error('Invalid route response');
 if(haversine(from,{lng:coords[0][0],lat:coords[0][1]})>3000||haversine(to,{lng:coords.at(-1)[0],lat:coords.at(-1)[1]})>3000)throw Error('Route endpoints do not match');
 return {coords,distance:r.distance,duration:r.duration};
}
export function routeStops(rows,route,pointFor,maxMeters){
 if(!route||!validPoint(route.from)||!validPoint(route.to))return [];
 const coords=route.road?.coords||[[route.from.lng,route.from.lat],[route.to.lng,route.to.lat]];
 // Bound workload even for nationwide road geometries. Preserve endpoints and
 // retain actual sampled road vertices rather than inventing restaurant pins.
 const stride=Math.max(1,Math.ceil((coords.length-1)/1000)), path=coords.filter((_,i)=>i%stride===0||i===coords.length-1).map(p=>({lng:p[0],lat:p[1]}));
 const segs=[];let length=0;
 for(let i=1;i<path.length;i++){const a=path[i-1],b=path[i],len=haversine(a,b);segs.push({a,b,start:length,len});length+=len;}
 const hits=[];
 for(const row of rows){const p=pointFor(row.stop);if(!validPoint(p))continue;let best=null;
 for(const seg of segs){const v=corridor(p,seg.a,seg.b);if(!best||v.off<best.off)best={off:v.off,along:seg.start+v.t*seg.len};}
 if(best&&best.off<=maxMeters)hits.push({...row,...best,along:route.road&&length?best.along/length*route.road.distance:best.along});}
 return hits.sort((a,b)=>a.along-b.along||a.off-b.off);
}
export function weekendPlan(rows,origin,pointFor,{hours=4,radius=50,mealMinutes=45,maxStops=5}={}){
 if(!validPoint(origin))return {stops:[],minutes:0,miles:0,unmapped:0};
 const budget=Math.max(1,Math.min(12,hours))*60,seen=new Set(),pool=[];let unmapped=0;
 for(const r of rows){const k=locationKey(r.stop.name,r.stop.address);if(seen.has(k))continue;seen.add(k);const p=pointFor(r.stop);if(!validPoint(p)){unmapped++;continue;}if(haversine(origin,p)<=radius*1609.344)pool.push({r,p});}
 const driving=(a,b)=>haversine(a,b)*1.4/1609.344/30*60;
 const stops=[];let at=origin,used=0,dist=0;
 while(pool.length&&stops.length<maxStops){
  pool.sort((a,b)=>haversine(at,a.p)-haversine(at,b.p));
  const i=pool.findIndex(x=>used+driving(at,x.p)+mealMinutes+driving(x.p,origin)<=budget);
  if(i<0)break;const x=pool.splice(i,1)[0];dist+=haversine(at,x.p)*1.4;used+=driving(at,x.p)+mealMinutes;stops.push(x.r);at=x.p;
 }
 dist+=haversine(at,origin)*1.4;return {stops,minutes:Math.ceil(used+driving(at,origin)),miles:dist/1609.344,unmapped};
}
