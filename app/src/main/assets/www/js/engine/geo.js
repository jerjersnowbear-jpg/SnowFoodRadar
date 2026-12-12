// Place search on OpenStreetMap data through Photon (photon.komoot.io by default,
// or your own Photon server). Requests are user-triggered, cached, and spaced at
// least one second apart to stay well inside the public server's fair-use terms.

import { APP_UA } from './meta.js';
import { featureToPlace, scoreCandidate, addressMatches, haversine } from './match.js';
import { lookupCity } from '../data/cities.js';
import { geographicConflict, addressRegion } from './geography.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createGeo({ http, settings, spacingMs = 1100, readCache = () => ({}), writeCache = () => {} }) {
  const cache = new Map();
  let nextSlot = 0;

  async function photon(path, params) {
    const s = settings();
    if (s.placeSearch === 'off') throw new Error('Place search is turned off in Settings');
    const base = String(s.photonUrl || 'https://photon.komoot.io').replace(/\/+$/, '');
    const qs = new URLSearchParams();
    for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
    const url = `${base}${path}?${qs}`;
    if (cache.has(url)) return cache.get(url);
    const now = Date.now();
    const wait = Math.max(0, nextSlot - now);
    nextSlot = Math.max(now, nextSlot) + spacingMs;
    if (wait) await sleep(wait);
    let features;
    const previous=()=>{try{const entry=readCache()[url];return entry && Array.isArray(entry.features) && Date.now()-entry.at<=90*86400000 ? entry.features:null;}catch{return null;}};
    try {
      const r = await http({ url, headers: { 'User-Agent': APP_UA, Accept: 'application/json' }, timeoutMs: 15000 });
      if (!r || !r.ok) throw new Error('Place search failed ('+(r?r.status||r.error:'offline')+')');
      features=JSON.parse(r.body).features;
      if(!Array.isArray(features))throw Error('Place search returned bad data');
      if(features.length && path==='/api/') {
        try {const old=readCache();const next={...old,[url]:{at:Date.now(),features:features.slice(0,10)}};const kept=Object.entries(next).filter(([,v])=>Date.now()-v.at<=90*86400000).sort((a,b)=>b[1].at-a[1].at).slice(0,120);writeCache(Object.fromEntries(kept));}catch{/* cache is optional */}
      }
    } catch(e) {
      const saved=path==='/api/'?previous():null;
      if(!saved)throw e;
      // A previously retrieved search result, not fresh operating status.
      return saved;
    }
    cache.set(url, features);
    if (cache.size > 400) cache.delete(cache.keys().next().value);
    return features;
  }

  // The bias point is often the user's own position, so by default it is rounded
  // to 2 decimals (about 1 km) before it leaves the phone. Pass precise: true only
  // for a restaurant's coordinates (for example from a shared map link).
  async function search(q, { lat, lng, limit = 10, zoom, precise = false } = {}) {
    const dp = precise ? 4 : 2;
    const f = await photon('/api/', { q: q.slice(0, 200), limit, lang: 'en', lat: lat != null ? Number(lat).toFixed(dp) : '', lon: lng != null ? Number(lng).toFixed(dp) : '', zoom: lat != null ? zoom || 12 : '' });
    return f.map(featureToPlace).filter((p) => p.lat != null && p.name);
  }

  async function reverse(lat, lng) {
    const f = await photon('/reverse', { lat: lat.toFixed(6), lon: lng.toFixed(6), lang: 'en', limit: 1 });
    return f.length ? featureToPlace(f[0]) : null;
  }

  // Search for one restaurant candidate and score every result.
  async function findRestaurant(want, ctx = {}) {
    const region=addressRegion(want.address);
    const city = region ? lookupCity(region.city,region.region) : ctx.cityRef || (want.city ? lookupCity(want.city, want.region) : null);
    const bias = city || ctx.userLoc || null;
    const queries = [];
    if (want.address) queries.push([`${want.name} ${want.address}`, city, 13]);
    if (region) queries.push([`${want.name} ${region.city}, ${region.region}, USA`, city, 11]);
    else if (city) queries.push([`${want.name} ${city.name}`, city, 11]);
    queries.push([want.name, bias, city ? 11 : 13]);
    const seen = new Map();
    let lastErr = null;
    for (const [q, b, zoom] of queries) {
      try {
        const res = await search(q, { lat: b ? b.lat : null, lng: b ? b.lng : null, limit: 10, zoom });
        for (const p of res) {
          if(geographicConflict(want,p,{...ctx,cityRef:region?null:city}))continue;
          const key = p.osm || `${p.name}@${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
          if (!seen.has(key)) seen.set(key, p);
        }
      } catch (e) { lastErr = e; }
      // Good enough already? Skip extra queries to save requests.
      const scoredSoFar = [...seen.values()].map((p) => ({ place: p, ...scoreCandidate(want, p, { ...ctx, cityRef: city }) }));
      if (scoredSoFar.some((s) => s.score >= 0.85 && s.sim >= 0.85 && (!want.address || addressMatches(want.address, s.place)))) break;
    }
    if (!seen.size && lastErr) throw lastErr;
    return [...seen.values()].map((place) => ({ place, ...scoreCandidate(want, place, { ...ctx, cityRef: city }) }))
      .sort((a, b) => (b.raw ?? b.score) - (a.raw ?? a.score));
  }

  // Geocode a street address (used when AI read an address but the restaurant
  // isn't in OpenStreetMap yet).
  // loose ("Ask me less"): when the post gives no city, use the user's rough
  // area (rounded to about 1 km by search()) to choose, and when the same
  // number and street exist in several places, take the nearest one instead of
  // giving up. The result is then marked guess: true.
  async function findAddress(address, ctx = {}, { loose = false } = {}) {
    const region=addressRegion(address);
    const city = region ? null : ctx.cityRef;
    const ref = city || (!region && loose && ctx.userLoc && ctx.userLoc.lat != null ? ctx.userLoc : null);
    const q = city && !address.toLowerCase().includes(city.name.toLowerCase())
      ? [address, city.name, city.region].filter(Boolean).join(', ') : address;
    // Careful mode: no current-location bias for an address from a travel video.
    const res = await search(q, { lat: ref?.lat, lng: ref?.lng, limit: 10, zoom: 12 });
    // The city was assumed from where the user is, not given: label it a best guess.
    let assumed = !city && !!ref;
    let matches = res.filter(p => addressMatches(address, p) && !geographicConflict({address},p,{cityRef:city}) &&
      (!ref || haversine(ref, p) < 60000));
    if (!matches.length && assumed) {
      // Nothing near the user: probably a travel video. Fall back to the careful rule (anywhere).
      matches = res.filter(p => addressMatches(address, p) && !geographicConflict({address},p,{cityRef:city}));
      assumed = false;
    }
    if (!matches.length) return null;
    if (!matches.some(p => haversine(matches[0], p) > 120)) {
      const one = matches.find(p => p.isFood) || matches[0];
      return assumed ? { ...one, guess: true } : one;
    }
    if (!loose) return null;
    const pick = ref ? matches.slice().sort((a, b) => haversine(ref, a) - haversine(ref, b))[0] : matches[0];
    const here = matches.filter(p => haversine(pick, p) <= 120);
    return { ...(here.find(p => p.isFood) || pick), guess: true };
  }

  // Free-form search for the review screen and road trips (towns, addresses, places).
  async function lookup(q, near) {
    const c = lookupCity(q);
    if (c) return [{ name: c.name, address: [c.name, c.region].filter(Boolean).join(', '), lat: c.lat, lng: c.lng, kind: 'place:city', isFood: false, osm: '' }];
    return search(q, { lat: near?.lat, lng: near?.lng, limit: 8, zoom: 10 });
  }

  return { search, reverse, findRestaurant, findAddress, lookup, clearCache: () => cache.clear() };
}
