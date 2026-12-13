import {geographicConflict} from './geography.js';
import {catalogPoint} from './catalog-points.js';
// Offline catalog. Shards preserve all source fields; only selected tours are loaded.
export const stopKey = (tourId, number) => tourId + ':' + number;
export const locationKey = (name,address) => [name,address].map(v => String(v || '').normalize('NFKD').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'')).join('|');
export function findTourPlace(places, stop) {
  const key = locationKey(stop.name, stop.address);
  return places.find(p => locationKey(p.name,p.address) === key ||
    (p.tourRefs || []).some(r => locationKey(r.name,r.address) === key));
}
export function tourDirections(stop) {
  return 'https://www.google.com/maps/dir/?api=1&destination=' + encodeURIComponent(stop.name + ', ' + stop.address);
}
export function filterTours(tours, query='', state='') {
  const terms = String(query).toLowerCase().trim().split(/\s+/).filter(Boolean);
  return tours.filter(t => (!state || t.states.includes(state)) &&
    terms.every(w => (t.title + ' ' + t.id + ' ' + t.states.join(' ')).toLowerCase().includes(w)));
}
export function safeEvidence(url) {
  return /^https?:\/\/[^\s]+$/i.test(String(url || '')) ? url : '';
}
export function saveTourStop(store, tour, stop) {
  let p = findTourPlace(store.db.places, stop);
  const ref = {tourId:tour.id, tour:tour.title, number:stop.number, name:stop.name, address:stop.address, dish:stop.dish,
    status:stop.status, checked:stop.checked, operating:stop.operating, menu:stop.menu, notes:stop.notes};
  const dishes = p ? [...p.dishes] : [];
  if (!dishes.some(d => d.name.toLowerCase() === stop.dish.toLowerCase())) dishes.push({name:stop.dish,tried:false,sourceIds:[]});
  const refs = p ? [...(p.tourRefs || [])] : [];
  if (!refs.some(r => r.tourId===tour.id && r.number===stop.number)) refs.push(ref);
  const point=cachedTourPoint(store,stop);
  const located=point?{lat:point.lat,lng:point.lng,match:{by:'address',why:point.precision?'bundled sourced tour coordinates':'cached tour street address',sourceAddress:stop.address}}:{};
  if(p) return store.updatePlace(p.id,{dishes,tourRefs:refs,...(p.lat==null?located:{})});
  return store.addPlace({name:stop.name,address:stop.address,lat:null,lng:null,kind:'address',status:'want',dishes,tourRefs:refs,
    match:{by:'address-pending',why:'food tour address saved',sourceAddress:stop.address},...located});
}
export async function locateTourPlace(store, geo, place) {
  if (!place || place.lat != null) return place;
  try {
    const a=await geo.findAddress(place.address,{},{loose:false});
    if (validPoint(a) && !a.guess && !a.branchGuess && !geographicConflict({address:place.address},a)) {
      const current=store.place(place.id);
      if (current && current.lat==null && current.address===place.address) return store.updatePlace(place.id,{lat:a.lat,lng:a.lng,city:a.city||'',region:a.region||'',country:a.country||'',match:{by:'address',why:'food tour street address',sourceAddress:place.address}});
    }
  } catch { /* address remains saved even offline */ }
  return store.place(place.id);
}

// Cache only real, strictly matched coordinates. Never substitute city or ZIP centroids.
export function cachedTourPoint(store, stop) {
  const saved=findTourPlace(store.db.places,stop);
  if (validPoint(saved) && !geographicConflict({address:stop.address},saved) && !saved.match?.guess && !saved.match?.branchGuess && locationKey(saved.name,saved.address)===locationKey(stop.name,stop.address)) return {lat:saved.lat,lng:saved.lng};
  const point=(store.settings.tourPoints||{})[locationKey(stop.name,stop.address)];
  if(validPoint(point)&&!geographicConflict({address:stop.address},point))return point;
  return catalogPoint(stop);
}
export function validPoint(p) {return !!p&&Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180;}
export async function resolveTourPoint(store,geo,stop) {
  const hit=cachedTourPoint(store,stop);if(hit)return hit;
  const p=await geo.findAddress(stop.address,{},{loose:false});
  if(!validPoint(p)||p.guess||p.branchGuess||geographicConflict({address:stop.address},p))return null;
  const point={lat:p.lat,lng:p.lng};
  store.setSetting('tourPoints',{...(store.settings.tourPoints||{}),[locationKey(stop.name,stop.address)]:point});
  const existing=findTourPlace(store.db.places,stop);
  if(existing&&existing.lat==null&&locationKey(existing.name,existing.address)===locationKey(stop.name,stop.address))store.updatePlace(existing.id,{...point,match:{by:'address',why:'strict tour address resolution',sourceAddress:stop.address}});
  store.flush();return point;
}
function meters(a,b) {
  const rad=x=>x*Math.PI/180, x=Math.sin(rad(b.lat-a.lat)/2)**2+Math.cos(rad(a.lat))*Math.cos(rad(b.lat))*Math.sin(rad(b.lng-a.lng)/2)**2;
  return 12742000*Math.asin(Math.sqrt(Math.min(1,x)));
}
export function planTour(stops,pointFor,start=null) {
  const known=[],unknown=[];
  for(const s of stops){const p=pointFor(s);(validPoint(p)?known:unknown).push({stop:s,point:p});}
  const ordered=[];let at=validPoint(start)?start:known[0]?.point;
  while(known.length){let i=0;for(let j=1;j<known.length;j++)if(meters(at,known[j].point)<meters(at,known[i].point))i=j;
    const item=known.splice(i,1)[0];ordered.push(item.stop);at=item.point;}
  return {stops:[...ordered,...unknown.map(x=>x.stop)],mapped:ordered.length,unmapped:unknown.length};
}
export function tourRouteUrl(stops) {
  const subset=stops.slice(0,4);if(!subset.length)return '';
  const address=s=>s.name+', '+s.address;
  const params=new URLSearchParams({api:'1',destination:address(subset[subset.length-1]),travelmode:'driving'});
  if(subset.length>1)params.set('waypoints',subset.slice(0,-1).map(address).join('|'));
  return 'https://www.google.com/maps/dir/?'+params;
}
export function evidenceAge(stop,now=Date.now()) {
  const stamp=String(stop.checked||'').match(/^\d{4}-\d{2}-\d{2}/)?.[0];
  const t=stamp?Date.parse(stamp+'T00:00:00Z'):NaN;
  if(!Number.isFinite(t)||t>now)return {days:null,label:'Source date unknown',stale:true};
  const days=Math.floor((now-t)/86400000);
  return {days,label:days>30?'Source older than 30 days':'Source checked '+days+' days ago',stale:days>30};
}
export function tourHoursUrl(stop) {
  return 'https://www.google.com/maps/search/?api=1&query='+encodeURIComponent(stop.name+', '+stop.address);
}

// Family sharing is explicit: send only the public tour itinerary, not private notes,
// home position, AI keys or personal visit history.
export function shareTourText(tour,stops=tour.stops) {
  return [tour.title, 'SnowFood Radar food tour', ...stops.map(s=>
    s.number+'. '+s.name+'\n'+s.address+'\nTry: '+s.dish+'\n'+tourDirections(s)),
    'Check current operating hours before visiting.'].join('\n\n');
}
