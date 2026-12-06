// Distances, "along my route" math and the Surprise Me pick.

import { haversine } from '../engine/match.js';

export { haversine };

const MI = 1609.344;

export function fmtDist(m, units = 'mi') {
  if (m == null || !Number.isFinite(m)) return '';
  if (units === 'km') return m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(m < 10000 ? 1 : 0)} km`;
  const mi = m / MI;
  if (mi < 0.1) return `${Math.round(m * 3.281 / 10) * 10} ft`;
  return `${mi.toFixed(mi < 10 ? 1 : 0)} mi`;
}

export const radiusToMeters = (r, units) => r * (units === 'km' ? 1000 : MI);

// Project to a local flat plane (good enough for corridors up to a few hundred miles).
function toXY(p, ref) {
  const k = Math.cos((ref.lat * Math.PI) / 180);
  return { x: (p.lng - ref.lng) * 111320 * k, y: (p.lat - ref.lat) * 110540 };
}

// Distance from point to the segment a->b, plus how far along the trip it sits (0..1).
export function corridor(p, a, b) {
  const ref = { lat: (a.lat + b.lat) / 2, lng: (a.lng + b.lng) / 2 };
  const A = toXY(a, ref), B = toXY(b, ref), P = toXY(p, ref);
  const dx = B.x - A.x, dy = B.y - A.y;
  const len2 = dx * dx + dy * dy || 1;
  let t = ((P.x - A.x) * dx + (P.y - A.y) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = A.x + t * dx, cy = A.y + t * dy;
  return { off: Math.hypot(P.x - cx, P.y - cy), t };
}

// Rough extra drive time to visit a spot that sits `off` meters off the route
// (there and back, road factor 1.35, ~35 mph off the highway).
export function detourMinutes(offMeters) {
  return Math.max(2, Math.round(((offMeters * 2 * 1.35) / 15.6) / 60));
}

// Simple great-circle line so the trip draws as a gentle arc on the map.
export function arc(a, b, n = 48) {
  const out = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    out.push([a.lng + (b.lng - a.lng) * t, a.lat + (b.lat - a.lat) * t]);
  }
  return out;
}

// How strongly the internet vouches for a spot: more videos and creators, more dishes.
export function hype(place, sources) {
  const srcs = place.sourceIds.map((id) => sources.find((s) => s.id === id)).filter(Boolean);
  const creators = new Set(srcs.map((s) => (s.author || s.id).toLowerCase()));
  return srcs.length + (creators.size - 1) * 0.5 + Math.min(place.dishes.length, 4) * 0.25;
}

// Weighted random pick: closer + more hyped + not visited yet wins more often.
export function surprisePick(candidates, { exclude = [] } = {}) {
  const pool = candidates.filter((c) => !exclude.includes(c.place.id));
  const list = pool.length ? pool : candidates;
  if (!list.length) return null;
  const w = list.map((c) => (1 + c.hype) * (c.place.status === 'want' ? 2 : 0.6) / Math.sqrt(1 + (c.dist || 0) / 1609));
  let r = Math.random() * w.reduce((a, b) => a + b, 0);
  for (let i = 0; i < list.length; i++) { r -= w[i]; if (r <= 0) return list[i]; }
  return list[list.length - 1];
}
