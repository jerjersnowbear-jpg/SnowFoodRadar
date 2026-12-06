// Place search on OpenStreetMap data through Photon (photon.komoot.io by default,
// or your own Photon server). Requests are user-triggered, cached, and spaced at
// least one second apart to stay well inside the public server's fair-use terms.

import { APP_UA } from './meta.js';
import { featureToPlace, scoreCandidate } from './match.js';
import { lookupCity } from '../data/cities.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createGeo({ http, settings, spacingMs = 1100 }) {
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
    const r = await http({ url, headers: { 'User-Agent': APP_UA, Accept: 'application/json' }, timeoutMs: 15000 });
    if (!r || !r.ok) throw new Error(`Place search failed (${r ? r.status || r.error : 'offline'})`);
    let features = [];
    try { features = JSON.parse(r.body).features || []; } catch { throw new Error('Place search returned bad data'); }
    cache.set(url, features);
    if (cache.size > 400) cache.delete(cache.keys().next().value);
    return features;
  }

  async function search(q, { lat, lng, limit = 10, zoom } = {}) {
    const f = await photon('/api/', { q: q.slice(0, 200), limit, lang: 'en', lat: lat != null ? lat.toFixed(4) : '', lon: lng != null ? lng.toFixed(4) : '', zoom: lat != null ? zoom || 12 : '' });
    return f.map(featureToPlace).filter((p) => p.lat != null && p.name);
  }

  async function reverse(lat, lng) {
    const f = await photon('/reverse', { lat: lat.toFixed(6), lon: lng.toFixed(6), lang: 'en', limit: 1 });
    return f.length ? featureToPlace(f[0]) : null;
  }

  // Search for one restaurant candidate and score every result.
  async function findRestaurant(want, ctx = {}) {
    const city = ctx.cityRef || (want.city ? lookupCity(want.city, want.region) : null);
    const bias = city || ctx.userLoc || null;
    const queries = [];
    if (city) queries.push([`${want.name} ${city.name}`, city, 11]);
    queries.push([want.name, bias, city ? 11 : 13]);
    if (want.address) queries.push([`${want.name} ${want.address}`, bias, 13]);
    const seen = new Map();
    let lastErr = null;
    for (const [q, b, zoom] of queries) {
      try {
        const res = await search(q, { lat: b ? b.lat : null, lng: b ? b.lng : null, limit: 10, zoom });
        for (const p of res) {
          const key = p.osm || `${p.name}@${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
          if (!seen.has(key)) seen.set(key, p);
        }
      } catch (e) { lastErr = e; }
      // Good enough already? Skip extra queries to save requests.
      const scoredSoFar = [...seen.values()].map((p) => scoreCandidate(want, p, { ...ctx, cityRef: city }));
      if (scoredSoFar.some((s) => s.score >= 0.85 && s.sim >= 0.85)) break;
    }
    if (!seen.size && lastErr) throw lastErr;
    return [...seen.values()].map((place) => ({ place, ...scoreCandidate(want, place, { ...ctx, cityRef: city }) }))
      .sort((a, b) => (b.raw ?? b.score) - (a.raw ?? a.score));
  }

  // Geocode a street address (used when AI read an address but the restaurant
  // isn't in OpenStreetMap yet).
  async function findAddress(address, ctx = {}) {
    const city = ctx.cityRef;
    const res = await search(address, { lat: city ? city.lat : ctx.userLoc?.lat, lng: city ? city.lng : ctx.userLoc?.lng, limit: 5, zoom: 12 });
    const n = (address.match(/^\s*(\d{1,6})/) || [])[1];
    return res.find((p) => n && p.housenumber === n) || null;
  }

  // Free-form search for the review screen and road trips (towns, addresses, places).
  async function lookup(q, near) {
    const c = lookupCity(q);
    if (c) return [{ name: c.name, address: [c.name, c.region].filter(Boolean).join(', '), lat: c.lat, lng: c.lng, kind: 'place:city', isFood: false, osm: '' }];
    return search(q, { lat: near?.lat, lng: near?.lng, limit: 8, zoom: 10 });
  }

  return { search, reverse, findRestaurant, findAddress, lookup };
}
