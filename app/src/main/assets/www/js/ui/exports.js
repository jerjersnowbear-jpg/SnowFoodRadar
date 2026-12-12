// Backups and exports: JSON (full restore), KML (Google My Maps / Google Earth), CSV (spreadsheets).

import { placeCuisineLabel } from '../store.js';
import { cleanCustomTours } from '../engine/custom-tours.js';
import { cuisineById } from '../data/food.js';
import { PLATFORMS } from '../engine/links.js';

const xml = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

function sourcesOf(db, p) {
  return p.sourceIds.map((id) => db.sources.find((s) => s.id === id)).filter(Boolean);
}

export function backupJson(db, appInfo) {
  return JSON.stringify({ app: 'SnowFood Radar', appVersion: appInfo?.version || '', exportedAt: new Date().toISOString(), ...db }, null, 1);
}

// A backup file is outside input: it may have been edited, or made by someone
// else. Keep only the fields the app uses, with the types it expects, so nothing
// in a file can turn into markup or code when the map and lists are drawn.
// Settings are never restored from a file (they stay as they are on this phone).
export function parseBackup(raw) {
  let j;
  try { j = JSON.parse(raw); } catch { throw new Error('This is not a SnowFood Radar backup'); }
  if (!j || !Array.isArray(j.places) || !Array.isArray(j.sources)) throw new Error('This is not a SnowFood Radar backup');
  return sanitizeBackup(j);
}

const ID_RE = /^[a-z]{1,3}-[a-z0-9_-]{1,64}$/i;
const PLACE_STATUS = new Set(['want', 'been']);
const SOURCE_STATUS = new Set(['queued', 'working', 'pinned', 'review', 'notfood', 'failed', 'dismissed']);
const VERDICTS = new Set(['yes', 'maybe', 'no']);
const TOUR_ID_RE = /^T\d{1,6}$/;
const TOUR_STOP_RE = /^(?:T\d{1,6}:\d{1,4}|P:p-[a-z0-9_-]{1,64})$/i;
const MAX_ITEMS = 20000;

const isId = (v) => typeof v === 'string' && ID_RE.test(v);
const ids = (a) => (Array.isArray(a) ? [...new Set(a.filter(isId))] : []);
const str = (v, max = 4000) => (v == null || typeof v === 'object' ? '' : String(v).slice(0, max));
const strs = (a, n, max) => (Array.isArray(a) ? a.map((x) => str(x, max)).filter(Boolean).slice(0, n) : []);
const obj = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? v : {});
const num = (v) => {
  const n = typeof v === 'number' ? v : typeof v === 'string' && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};
const time = (v) => { const n = num(v); return n != null && n > 0 ? n : null; };
const webUrl = (v) => { const s = str(v, 2000); return /^https?:\/\/[^\s]+$/i.test(s) ? s : ''; };
const imgUrl = (v) => { const s = str(v, 2000); return /^https:\/\/[^\s]+$/i.test(s) ? s : ''; };

function coords(o) {
  const lat = num(o.lat);
  const lng = num(o.lng);
  return lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 ? { lat, lng } : { lat: null, lng: null };
}

function cleanMatch(m) {
  const o = obj(m);
  const out = { by: str(o.by, 40), why: str(o.why, 200) };
  if (num(o.score) != null) out.score = Math.max(0, Math.min(1, num(o.score)));
  if (o.sourceAddress) out.sourceAddress = str(o.sourceAddress, 300);
  if (o.branchGuess === true) out.branchGuess = true;
  if (o.guess === true) out.guess = true;
  return out;
}

function cleanSpot(o) {
  o = obj(o);
  return {
    name: str(o.name, 200), address: str(o.address, 300), ...coords(o),
    city: str(o.city, 100), region: str(o.region, 60), country: str(o.country, 60),
    osm: str(o.osm, 60), kind: str(o.kind, 60), isFood: o.isFood === true,
  };
}

function cleanPlace(raw) {
  const p = obj(raw);
  if (!isId(p.id)) return null;
  const out = {
    id: p.id,
    name: str(p.name, 200) || 'Saved spot',
    ...coords(p),
    address: str(p.address, 300), city: str(p.city, 100), region: str(p.region, 60), country: str(p.country, 60),
    osm: str(p.osm, 60), kind: str(p.kind, 60),
    status: PLACE_STATUS.has(p.status) ? p.status : 'want',
    cuisine: p.cuisine && cuisineById(p.cuisine) ? p.cuisine : null,
    cuisineText: str(p.cuisineText, 80),
    emoji: str(p.emoji, 16),
    price: str(p.price, 40),
    notes: str(p.notes, 4000),
    lists: ids(p.lists),
    sourceIds: ids(p.sourceIds),
    dishes: (Array.isArray(p.dishes) ? p.dishes : []).slice(0, 60)
      .map((d) => { const o = obj(d); return { name: str(o.name, 120), tried: o.tried === true, sourceIds: ids(o.sourceIds) }; })
      .filter((d) => d.name),
    verdict: VERDICTS.has(p.verdict) ? p.verdict : null,
    rating: Number.isInteger(p.rating) && p.rating >= 1 && p.rating <= 5 ? p.rating : null,
    match: p.match ? cleanMatch(p.match) : null,
    createdAt: time(p.createdAt) || Date.now(),
    updatedAt: time(p.updatedAt) || Date.now(),
  };
  if (time(p.visitedAt)) out.visitedAt = time(p.visitedAt);
  if (Array.isArray(p.branches)) {
    const b = p.branches.slice(0, 20).map(cleanSpot).filter((x) => x.lat != null);
    if (b.length) out.branches = b;
  }
  if (Array.isArray(p.tourRefs)) {
    const refs = p.tourRefs.slice(0, 50).map(cleanTourRef).filter((r) => r.tourId && r.name);
    if (refs.length) out.tourRefs = refs;
  }
  if (p.sample === true) out.sample = true;
  return out;
}

// Food tour stops saved to the map keep where they came from (engine/tours.js).
function cleanTourRef(raw) {
  const r = obj(raw);
  const n = num(r.number);
  return {
    tourId: TOUR_ID_RE.test(str(r.tourId, 12)) ? str(r.tourId, 12) : '', tour: str(r.tour, 200),
    number: n != null && Number.isInteger(n) && n > 0 && n < 10000 ? n : 0,
    name: str(r.name, 200), address: str(r.address, 300), dish: str(r.dish, 200),
    status: str(r.status, 200), checked: str(r.checked, 60),
    operating: webUrl(r.operating), menu: webUrl(r.menu), notes: str(r.notes, 1000),
  };
}

// Tour progress lives in settings ("T001:4": true). It is the one setting a backup carries.
function cleanTourVisited(v) {
  const out = {};
  for (const [k, val] of Object.entries(obj(v)).slice(0, 20000)) if (val === true && TOUR_STOP_RE.test(k)) out[k] = true;
  return out;
}

function cleanReview(r) {
  const o = obj(r);
  const w = obj(o.want);
  return {
    want: {
      name: str(w.name, 200), city: str(w.city, 100), region: str(w.region, 60), country: str(w.country, 60),
      address: str(w.address, 300), cuisine: w.cuisine && cuisineById(w.cuisine) ? w.cuisine : null,
      dishes: strs(w.dishes, 12, 120), evidence: str(w.evidence, 300),
      confidence: Math.max(0, Math.min(1, num(w.confidence) ?? 0.5)),
    },
    options: (Array.isArray(o.options) ? o.options : []).slice(0, 12).map((x) => ({
      ...cleanSpot(x),
      score: Math.max(0, Math.min(1, num(obj(x).score) ?? 0.5)),
      reasons: strs(obj(x).reasons, 6, 80),
    })),
    why: str(o.why, 300),
  };
}

function cleanAnalysis(a) {
  const o = obj(a);
  return {
    by: o.by === 'ai' ? 'ai' : 'free', summary: str(o.summary, 400), isFood: num(o.isFood) ?? 0,
    recipe: o.recipe === true, cuisine: o.cuisine && cuisineById(o.cuisine) ? o.cuisine : null,
    dishes: strs(o.dishes, 12, 120), city: str(o.city, 100), places: [],
  };
}

function cleanSource(raw) {
  const s = obj(raw);
  if (!isId(s.id)) return null;
  const status = SOURCE_STATUS.has(s.status) ? s.status : 'failed';
  const out = {
    id: s.id,
    url: webUrl(s.url), originalUrl: webUrl(s.originalUrl),
    platform: Object.prototype.hasOwnProperty.call(PLATFORMS, s.platform) ? s.platform : 'web',
    key: typeof s.key === 'string' ? s.key.slice(0, 300) : null,
    status: status === 'working' ? 'queued' : status,
    step: '', error: str(s.error, 300),
    caption: str(s.caption, 6000), title: str(s.title, 300), author: str(s.author, 120), authorUrl: webUrl(s.authorUrl),
    thumb: imgUrl(s.thumb), thumbRemote: imgUrl(s.thumbRemote),
    location: str(s.location, 300), pageText: str(s.pageText, 3000), sharedText: str(s.sharedText, 4000),
    hint: str(s.hint, 300), ocr: str(s.ocr, 4000),
    placeIds: ids(s.placeIds),
    review: (Array.isArray(s.review) ? s.review : []).slice(0, 12).map(cleanReview),
    notes: strs(s.notes, 10, 300),
    mediaToken: null, mediaMime: '',
    createdAt: time(s.createdAt) || Date.now(),
    updatedAt: time(s.updatedAt) || Date.now(),
  };
  if (s.analysis) out.analysis = cleanAnalysis(s.analysis);
  if (s.sample === true) out.sample = true;
  return out;
}

function cleanList(raw) {
  const l = obj(raw);
  if (!isId(l.id)) return null;
  return { id: l.id, name: str(l.name, 40) || 'List', emoji: str(l.emoji, 16) || '⭐' };
}

function uniqueById(list) {
  const seen = new Set();
  return list.filter((x) => x && !seen.has(x.id) && seen.add(x.id));
}

export function sanitizeBackup(j) {
  const places = uniqueById(j.places.slice(0, MAX_ITEMS).map(cleanPlace));
  const sources = uniqueById(j.sources.slice(0, MAX_ITEMS).map(cleanSource));
  const lists = uniqueById((Array.isArray(j.lists) ? j.lists : []).slice(0, 200).map(cleanList));
  const tourVisited = cleanTourVisited(obj(j.settings).tourVisited);
  const tourFavorites=Object.fromEntries(Object.entries(obj(obj(j.settings).tourFavorites)).filter(([k,v])=>TOUR_ID_RE.test(k)&&v===true).slice(0,200));
  const customTours=cleanCustomTours(obj(j.settings).customTours);
  return { places, sources, lists, tourVisited, tourFavorites, customTours };
}

export function kml(db) {
  const folder = (title, list) => `<Folder><name>${xml(title)}</name>${list.map((p) => {
    const srcs = sourcesOf(db, p);
    const desc = [
      placeCuisineLabel(p),
      p.address,
      p.dishes.length ? 'Order: ' + p.dishes.map((d) => d.name + (d.tried ? ' (tried)' : '')).join(', ') : '',
      p.notes ? 'Notes: ' + p.notes : '',
      ...srcs.filter((s) => s.url).map((s) => `${s.platform}: ${s.url}`),
    ].filter(Boolean).join('\n');
    return `<Placemark><name>${xml(p.emoji + ' ' + p.name)}</name><styleUrl>#${p.status === 'been' ? 'been' : 'want'}</styleUrl><description>${xml(desc)}</description><Point><coordinates>${Number(p.lng)},${Number(p.lat)},0</coordinates></Point></Placemark>`;
  }).join('')}</Folder>`;
  const want = db.places.filter((p) => p.status !== 'been' && p.lat != null);
  const been = db.places.filter((p) => p.status === 'been' && p.lat != null);
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>SnowFood Radar</name>
<Style id="want"><IconStyle><color>ffb1d654</color></IconStyle></Style>
<Style id="been"><IconStyle><color>ff47b5ff</color></IconStyle></Style>
${folder('Want to go', want)}
${folder('Been there', been)}
</Document></kml>`;
}

export function csv(db) {
  const q = (v) => {
    let s = String(v ?? '');
    // Text that starts like a formula would run as one in Excel or Sheets; make it plain text.
    if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const rows = [['Name', 'Status', 'Cuisine', 'Address', 'City', 'Latitude', 'Longitude', 'Dishes', 'Videos', 'Links', 'Notes', 'Would go back', 'Stars']];
  for (const p of db.places) {
    const srcs = sourcesOf(db, p);
    rows.push([p.name, p.status === 'been' ? 'Been there' : 'Want to go', placeCuisineLabel(p), p.address, p.city, p.lat, p.lng,
      p.dishes.map((d) => d.name).join('; '), srcs.length, srcs.map((s) => s.url).filter(Boolean).join(' '), p.notes, p.verdict || '', p.rating || '']);
  }
  return rows.map((r) => r.map(q).join(',')).join('\n');
}

export function directionsUrl(p) {
  return `https://www.google.com/maps/dir/?api=1&destination=${p.lat != null && p.lng != null ? p.lat + ',' + p.lng : encodeURIComponent(p.address || p.name)}`;
}

export function mapsSearchUrl(name, near) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([name, near].filter(Boolean).join(' '));
}
