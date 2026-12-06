// Place search on OpenStreetMap data through Photon (photon.komoot.io by default,
// or your own Photon server). Requests are user-triggered, cached, and spaced at
// least one second apart to stay well inside the public server's fair-use terms.

import { APP_UA } from './meta.js';
import { featureToPlace, scoreCandidate, addressMatches, validPlaceCoords, exactSourceAddress, haversine } from './match.js';
import { lookupCity } from '../data/cities.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createGeo({ http, settings, spacingMs = 1100 }) {
  const cache = new Map();
  let nextSlot = 0;

  async function photon(path, params) {
    const s = settings();
    if (s.placeSearch === 'off') throw new Error('Place search is turned off in Settings');
    const clean = (v) => { const u=new URL(v); if(u.protocol!=='https:' || u.username || u.password || u.search || u.hash) throw new Error('Use an HTTPS Photon server URL without credentials or query parameters'); return u.href.replace(/\/+$/, ''); };
    const primary = clean(s.photonUrl || 'https://photon.komoot.io');
    const fallback = s.photonFallbackUrl ? clean(s.photonFallbackUrl) : '';
    const qs = new URLSearchParams();
    for (const [k,v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(k,String(v));
    let lastError;
    for (const base of [...new Set([primary,fallback].filter(Boolean))]) {
      const url = `${base}${path}?${qs}`;
      try {
        const hit=cache.get(url);
        if(hit && Date.now()-hit.ts<300000) return {features:hit.features,degraded:base!==primary};
        const now=Date.now(), wait=Math.max(0,nextSlot-now);
        nextSlot=Math.max(now,nextSlot)+spacingMs;
        if(wait) await sleep(wait);
        const r=await http({url,headers:{'User-Agent':APP_UA,Accept:'application/json'},timeoutMs:15000});
        if(!r?.ok) throw new Error(`Place search failed (${r?.status || r?.error || 'offline'})`);
        const data=JSON.parse(r.body);
        if(!Array.isArray(data.features)) throw new Error('Place search returned invalid features');
        const features=data.features.filter(f=>f && Array.isArray(f.geometry?.coordinates) && f.properties && typeof f.properties==='object');
        cache.set(url,{features,ts:Date.now()});
        if(cache.size>400) cache.delete(cache.keys().next().value);
        return {features,degraded:base!==primary};
      } catch(e) { lastError=e; }
    }
    throw lastError || new Error('Place search unavailable');
  }

  async function search(q, { lat, lng, limit = 10, zoom } = {}) {
    const f = await photon('/api/', { q: q.slice(0, 200), limit, lang: 'en', lat: lat != null ? lat.toFixed(4) : '', lon: lng != null ? lng.toFixed(4) : '', zoom: lat != null ? zoom || 12 : '' });
    const out=f.features.map(featureToPlace).filter((p) => validPlaceCoords(p) && p.name).map(p=>({...p,searchDegraded:f.degraded}));
    out.degraded=f.degraded;return out;
  }

  async function reverse(lat, lng) {
    const f = await photon('/reverse', { lat: lat.toFixed(6), lon: lng.toFixed(6), lang: 'en', limit: 1 });
    return f.features.length ? featureToPlace(f.features[0]) : null;
  }

  // Search for one restaurant candidate and score every result.
  async function findRestaurant(want, ctx = {}) {
    const city = want.city ? lookupCity(want.city,want.region) : (want.addressIncomplete ? null : ctx.cityRef);
    const bias = city || (want.address ? null : ctx.userLoc) || null;
    const queries = [];
    if (want.city || city) queries.push([[want.name,want.city||city.name,want.region||city?.region].filter(Boolean).join(' '),city,11]);
    queries.push([want.name, bias, city ? 11 : 13]);
    if (want.address) queries.push([`${want.name} ${want.address}`, bias, 13]);
    const seen = new Map();
    let lastErr = null;
    let degraded = false;
    for (const [q, b, zoom] of queries) {
      try {
        const res = await search(q, { lat: b ? b.lat : null, lng: b ? b.lng : null, limit: 10, zoom });
        degraded ||= !!res.degraded;
        for (const p of res) {
          const key = p.osm || `${p.name}@${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
          if (!seen.has(key)) seen.set(key, p);
        }
      } catch (e) { lastErr = e; }
      // Search all variants before deciding; a first result may conceal other branches.
    }
    if (!seen.size && lastErr) throw lastErr;
    return [...seen.values()].map((place) => ({ place, ...scoreCandidate(want, place, { ...ctx, cityRef: city }), incomplete:!!lastErr || degraded }))
      .sort((a, b) => (b.raw ?? b.score) - (a.raw ?? a.score));
  }

  // Geocode a street address (used when AI read an address but the restaurant
  // isn't in OpenStreetMap yet).
  async function findAddress(address, ctx = {}) {
    const city = ctx.cityRef;
    const res = await search(address, { lat: city ? city.lat : ctx.userLoc?.lat, lng: city ? city.lng : ctx.userLoc?.lng, limit: 5, zoom: 12 });
    const matches=res.filter(p=>addressMatches(address,p));
    return matches.length===1?matches[0]:null;
  }

  // Street lookup independent of the restaurant's presence in a POI database.
  async function resolveSourceAddress(a) {
    if(!a || settings().placeSearch==='off')return null;
    const city=lookupCity(a.city,a.region);
    let hits=[];
    try {
      const res=await search(a.query,{lat:city?.lat,lng:city?.lng,limit:10,zoom:13});
      hits=res.filter(p=>exactSourceAddress(a,p));
    }catch{/* independent address fallback below */}
    if(hits.length){
      if(hits.some(p=>haversine(p,hits[0])>100))return null;
      const p=hits.find(p=>p.kind==='place:house'||p.kind.startsWith('building:'))||hits[0];
      return {...p,osm:'',address:a.address,kind:'address',addressProvider:'Photon',precision:'address',isFood:false};
    }
    // US Census coordinates are interpolated. Never claim storefront verification.
    const url='https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?'+new URLSearchParams({address:a.query,benchmark:'Public_AR_Current',format:'json'});
    try{
      const now=Date.now(),wait=Math.max(0,nextSlot-now);nextSlot=Math.max(now,nextSlot)+spacingMs;if(wait)await sleep(wait);
      const r=await http({url,headers:{'User-Agent':APP_UA,Accept:'application/json'},timeoutMs:15000});
      if(!r?.ok)return null;
      const matches=JSON.parse(r.body)?.result?.addressMatches;
      if(!Array.isArray(matches))return null;
      const candidates=matches.map(m=>({name:a.street,lat:m.coordinates?.y,lng:m.coordinates?.x,address:m.matchedAddress,street:String(m.matchedAddress||'').split(',')[0],city:m.addressComponents?.city,region:m.addressComponents?.state,country:'US',osm:'',kind:'address',isFood:false,addressProvider:'US Census',precision:'interpolated'})).filter(p=>exactSourceAddress(a,p));
      if(!candidates.length||candidates.some(p=>haversine(p,candidates[0])>100))return null;
      return {...candidates[0],address:a.address};
    }catch{return null;}
  }

  // Free-form search for the review screen and road trips (towns, addresses, places).
  async function lookup(q, near) {
    const c = lookupCity(q);
    if (c) return [{ name: c.name, address: [c.name, c.region].filter(Boolean).join(', '), lat: c.lat, lng: c.lng, kind: 'place:city', isFood: false, osm: '' }];
    return search(q, { lat: near?.lat, lng: near?.lng, limit: 8, zoom: 10 });
  }

  return { search, reverse, findRestaurant, findAddress, resolveSourceAddress, lookup };
}
