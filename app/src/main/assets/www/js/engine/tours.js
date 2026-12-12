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
  if(p) return store.updatePlace(p.id,{dishes,tourRefs:refs});
  return store.addPlace({name:stop.name,address:stop.address,lat:null,lng:null,kind:'address',status:'want',dishes,tourRefs:refs,
    match:{by:'address-pending',why:'food tour address saved',sourceAddress:stop.address}});
}
export async function locateTourPlace(store, geo, place) {
  if (!place || place.lat != null) return place;
  try {
    const a=await geo.findAddress(place.address,{});
    if (a && Number.isFinite(a.lat) && Number.isFinite(a.lng)) {
      const current=store.place(place.id);
      if (current && current.lat==null && current.address===place.address) return store.updatePlace(place.id,{lat:a.lat,lng:a.lng,city:a.city||'',region:a.region||'',country:a.country||'',match:{by:'address',why:'food tour street address',sourceAddress:place.address}});
    }
  } catch { /* address remains saved even offline */ }
  return store.place(place.id);
}
