// Matching a restaurant name from a video to real map places, and spotting
// when two saves are the same restaurant.

const GENERIC = new Set(['the', 'restaurant', 'restaurants', 'and', 'cafe', 'bar', 'grill', 'kitchen', 'eatery', 'co', 'company',
  'llc', 'inc', 'house', 'spot', 'shop', 'food', 'foods', 'truck', 'official', 'eats', 'dc', 'nyc', 'atl', 'la', 'the']);

export function normName(s) {
  return String(s || '')
    .normalize('NFKD').replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/\bbar[\s-]?b[\s-]?q(?:ue)?\b|\bbarbe(?:c|qu)ue\b/g, 'bbq')
    .replace(/\bcaf[eé]\b/g, 'cafe')
    .replace(/['’`]s\b/g, 's')
    .replace(/['’`]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function coreTokens(s) {
  const t = normName(s).split(' ').filter(Boolean);
  const core = t.filter((w) => !GENERIC.has(w));
  return core.length ? core : t;
}

function bigrams(s) {
  const out = new Map();
  for (let i = 0; i < s.length - 1; i++) {
    const b = s.slice(i, i + 2);
    out.set(b, (out.get(b) || 0) + 1);
  }
  return out;
}

function dice(a, b) {
  if (!a || !b) return 0;
  if (a === b) return 1;
  if (a.length < 2 || b.length < 2) return 0;
  const A = bigrams(a); const B = bigrams(b);
  let inter = 0;
  for (const [k, v] of A) inter += Math.min(v, B.get(k) || 0);
  return (2 * inter) / (a.length - 1 + b.length - 1);
}

function tokenEq(a, b) {
  if (a === b) return true;
  if (a.length >= 4 && b.length >= 4 && (a.startsWith(b) || b.startsWith(a))) return true;
  if (a.length >= 5 && b.length >= 5 && dice(a, b) >= 0.8) return true;
  return false;
}

// 0..1 similarity tuned for restaurant names, handles and sign text.
export function nameSimilarity(a, b) {
  const ta = coreTokens(a); const tb = coreTokens(b);
  if (!ta.length || !tb.length) return 0;
  let matched = 0;
  const used = new Set();
  for (const x of ta) {
    const j = tb.findIndex((y, i) => !used.has(i) && tokenEq(x, y));
    if (j >= 0) { used.add(j); matched++; }
  }
  const tokenScore = (2 * matched) / (ta.length + tb.length);
  const ja = ta.join(''); const jb = tb.join('');
  const charScore = dice(ja, jb);
  let contain = 0;
  const shorter = ja.length <= jb.length ? ja : jb;
  const longer = ja.length <= jb.length ? jb : ja;
  if (shorter.length >= 4 && longer.includes(shorter)) contain = 0.78 + 0.2 * (shorter.length / longer.length);
  return Math.min(1, Math.max(tokenScore * 0.6 + charScore * 0.4, contain, tokenScore === 1 ? 0.97 : 0));
}

export const FOOD_OSM = {
  amenity: new Set(['restaurant', 'fast_food', 'cafe', 'bar', 'pub', 'food_court', 'ice_cream', 'biergarten', 'bbq']),
  shop: new Set(['bakery', 'pastry', 'confectionery', 'deli', 'coffee', 'ice_cream', 'seafood', 'butcher', 'cheese', 'chocolate',
    'tea', 'beverages', 'greengrocer', 'convenience', 'supermarket', 'food', 'wine', 'alcohol', 'farm']),
  craft: new Set(['brewery', 'winery', 'distillery', 'cider']),
};

export function isFoodFeature(props) {
  if (!props) return false;
  const set = FOOD_OSM[props.osm_key];
  if (!set) return false;
  if (props.osm_key === 'shop' && ['convenience', 'supermarket', 'wine', 'alcohol', 'farm', 'greengrocer'].includes(props.osm_value)) return false;
  return set.has(props.osm_value);
}

export function haversine(a, b) {
  const R = 6371000;
  const toRad = (d) => (d * Math.PI) / 180;
  const dLat = toRad(b.lat - a.lat); const dLng = toRad(b.lng - a.lng);
  const s = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(s)));
}

const norm = (s) => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// Photon GeoJSON feature -> flat place record.
export function featureToPlace(f) {
  const p = f.properties || {};
  const [lng, lat] = (f.geometry && f.geometry.coordinates) || [null, null];
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const cityName = p.city || p.town || p.village || p.district || p.county || '';
  return {
    name: p.name || street || '',
    lat, lng,
    address: [street, cityName, p.state && p.countrycode === 'US' ? stateAbbr(p.state) : p.state, p.postcode].filter(Boolean).join(', ').replace(/, (\d{5})$/, ' $1'),
    street,
    city: cityName,
    region: p.state || '',
    country: p.countrycode || p.country || '',
    osm: p.osm_type && p.osm_id ? `${p.osm_type}${p.osm_id}` : '',
    kind: `${p.osm_key || ''}:${p.osm_value || ''}`,
    isFood: isFoodFeature(p),
    housenumber: p.housenumber || '',
    postcode: p.postcode || '',
  };
}

const STATE_ABBR = { alabama: 'AL', alaska: 'AK', arizona: 'AZ', arkansas: 'AR', california: 'CA', colorado: 'CO', connecticut: 'CT', delaware: 'DE',
  'district of columbia': 'DC', florida: 'FL', georgia: 'GA', hawaii: 'HI', idaho: 'ID', illinois: 'IL', indiana: 'IN', iowa: 'IA', kansas: 'KS',
  kentucky: 'KY', louisiana: 'LA', maine: 'ME', maryland: 'MD', massachusetts: 'MA', michigan: 'MI', minnesota: 'MN', mississippi: 'MS',
  missouri: 'MO', montana: 'MT', nebraska: 'NE', nevada: 'NV', 'new hampshire': 'NH', 'new jersey': 'NJ', 'new mexico': 'NM', 'new york': 'NY',
  'north carolina': 'NC', 'north dakota': 'ND', ohio: 'OH', oklahoma: 'OK', oregon: 'OR', pennsylvania: 'PA', 'rhode island': 'RI',
  'south carolina': 'SC', 'south dakota': 'SD', tennessee: 'TN', texas: 'TX', utah: 'UT', vermont: 'VT', virginia: 'VA', washington: 'WA',
  'west virginia': 'WV', wisconsin: 'WI', wyoming: 'WY', 'puerto rico': 'PR' };

export function stateAbbr(s) { return STATE_ABBR[String(s || '').toLowerCase()] || s; }

// Does this text mention the place's street ("U St", "H Street NE")?
export function streetMentioned(street, text) {
  const core = String(street || '').toLowerCase().replace(/^\d+\s+/, '')
    .replace(/\b(northwest|northeast|southwest|southeast|nw|ne|sw|se)\b/g, '')
    .replace(/\b(street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|way|pike|place|pl)\b.*$/, '').trim();
  if (!core || core.length > 30) return false;
  const re = new RegExp(`(^|[^a-z0-9])${core.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\s+(st|street|ave|avenue|rd|road|blvd|boulevard|dr|drive|pike|way|pl|place)\\b`, 'i');
  return re.test(String(text || ''));
}

// Match the street and house number, not just a coincidentally equal number.
export function addressMatches(address, place, tolerance = 0) {
  const simplify = (value) => normName(value)
    .replace(/\b(northwest|northeast|southwest|southeast|north|south|east|west)\b/g, w => ({northwest:'nw',northeast:'ne',southwest:'sw',southeast:'se',north:'n',south:'s',east:'e',west:'w'}[w]))
    .replace(/\b(street|avenue|road|boulevard|drive|lane|court|place|parkway|highway|terrace|circle|square|trail)\b/g, w => ({street:'st',avenue:'ave',road:'rd',boulevard:'blvd',drive:'dr',lane:'ln',court:'ct',place:'pl',parkway:'pkwy',highway:'hwy',terrace:'ter',circle:'cir',square:'sq',trail:'trl'}[w]));
  const input = String(address || '').trim();
  const num = input.match(/^(\d{1,6})\b/);
  const house = String(place.housenumber || '').match(/^(\d{1,6})\b/);
  if (!num || !house || Math.abs(+num[1] - +house[1]) > tolerance || !place.street) return false;
  const street = simplify(place.street).replace(/^\d+\s+/, '');
  const given = simplify(input.slice(num[0].length));
  if (!street || !(given === street || given.startsWith(street + ' '))) return false;
  // Prevent matching H St NE to H St NW, or a directional street to a bare one.
  const rest = given.slice(street.length).trim();
  if (/^(?:n|s|e|w|ne|nw|se|sw)\b/.test(rest)) return false;
  const parts = input.split(',').map(x => x.trim());
  if (parts.length >= 3 && place.city && place.region) {
    const city = parts[1];
    const region = parts[2].replace(/\s+\d{5}(?:-\d{4})?$/, '');
    if (norm(city) !== norm(place.city) || norm(stateAbbr(region)) !== norm(stateAbbr(place.region))) return false;
  }
  return true;
}

// Score one map result against what the video told us. ctx: { cityRef, userLoc, address }
export function scoreCandidate(want, place, ctx = {}) {
  const reasons = [];
  const sim = nameSimilarity(want.name, place.name);
  let score = sim * 0.62;
  reasons.push(`name ${Math.round(sim * 100)}%`);
  if (place.isFood) { score += 0.24; reasons.push('food place'); } else if (place.kind.startsWith('shop:') || place.kind.startsWith('amenity:')) { score += 0.04; } else { score -= 0.12; }

  const city = ctx.cityRef;
  if (city && place.lat != null) {
    const d = haversine(city, place);
    const cityHit = norm(place.city) === norm(city.name) || (city.region && norm(stateAbbr(place.region)) === norm(city.region) && d < 60000);
    if (cityHit || d < 25000) { score += 0.14; reasons.push('right city'); }
    else if (d < 80000) score += 0.05;
    else if (d > 200000) { score -= 0.35; reasons.push('far from ' + city.name); }
  } else if (ctx.userLoc && place.lat != null) {
    const d = haversine(ctx.userLoc, place);
    if (d < 40000) { score += 0.07; reasons.push('near you'); }
  }
  const addr = want.address || ctx.address;
  if (addr && place.street) {
    const n = (addr.match(/^\s*(\d{1,6})/) || [])[1];
    const sameStreet = streetMentioned(place.street, addr);
    if (addressMatches(addr, place)) { score += 0.16; reasons.push('address matches'); }
    else if (sameStreet) { score += 0.12; reasons.push('street named in the post'); }
    else if (n && place.housenumber && n !== place.housenumber) score -= 0.12;
  }
  // "on U Street" in the caption picks the U Street branch of a chain.
  if (ctx.text && place.street && !reasons.includes('street named in the post') && streetMentioned(place.street, ctx.text)) {
    score += 0.12; reasons.push('street named in the post');
  }
  return { score: Math.max(0, Math.min(1, score)), raw: score, sim, reasons };
}

// Decide whether the top result is safe to pin automatically.
export function decide(scored) {
  const list = scored.slice().sort((a, b) => (b.raw ?? b.score) - (a.raw ?? a.score));
  const best = list[0];
  if (!best) return { auto: false, best: null, list, why: 'no map results' };
  const sameName = list.filter((s) => s.sim >= 0.85 && s.place.isFood);
  const second = list.find((s) => s !== best && ((!s.place.osm || !best.place.osm) ? haversine(s.place,best.place)>80 : s.place.osm !== best.place.osm));
  if (!best.place.isFood) return { auto: false, best, list, why: 'top result is not a food place' };
  // The post names this branch's street and no other branch: that settles a chain.
  const streetHit = (x) => (x.reasons || []).some((r) => r === 'street named in the post' || r === 'address matches');
  const raw = (x) => x.raw ?? x.score;
  if (streetHit(best) && !list.some((x) => x !== best && streetHit(x)) && best.sim >= 0.68) return { auto: true, best, list, why: best.reasons.join(', ') };
  if (best.sim < 0.68) return { auto: false, best, list, why: 'names only partly match' };
  if (best.score < 0.72) return { auto: false, best, list, why: 'low confidence' };
  if (sameName.length > 1 && second && raw(second) > raw(best) - 0.08 && haversine(best.place, second.place) > 250) {
    // Every branch is in the same area (a local chain like Ben's Chili Bowl): pin the best-known one
    // and keep the others so the person can switch with one tap, instead of holding the post back.
    const sameArea = sameName.every((x) => haversine(best.place, x.place) < 60000);
    if (sameArea && best.sim >= 0.85) {
      const branches = sameName.filter((x) => x !== best).slice(0, 7);
      return { auto: true, best, list, branchGuess: true, branches, why: `one of ${sameName.length} locations with this name` };
    }
    return { auto: false, best, list, why: `${sameName.length} locations with this name` };
  }
  if (second && raw(second) > raw(best) - 0.06 && haversine(best.place, second.place) > 250) return { auto: false, best, list, why: 'two close matches' };
  return { auto: true, best, list, why: best.reasons.join(', ') };
}

// "Ask me less" (the default): when the careful rule above would stop and ask,
// pin the most likely match anyway and keep the runners-up, so the spot's page
// can switch to the right one with one tap. Among near-ties, the one closest to
// the post's city (or the user's rough area) wins. It still asks when nothing
// returned looks like this restaurant at all.
export const RELAXED = Object.freeze({ minSim: 0.55, minSimNotFood: 0.8, tieGap: 0.12, maxAlternates: 7 });

export function decideRelaxed(scored, near = null) {
  const strict = decide(scored);
  if (strict.auto || !strict.best) return strict;
  const raw = (x) => x.raw ?? x.score;
  const plausible = strict.list.filter((s) => s.sim >= RELAXED.minSim && (s.place.isFood || s.sim >= RELAXED.minSimNotFood));
  if (!plausible.length) return strict;
  const top = raw(plausible[0]);
  const ties = plausible.filter((s) => raw(s) >= top - RELAXED.tieGap);
  const best = near && near.lat != null
    ? ties.slice().sort((a, b) => haversine(near, a.place) - haversine(near, b.place))[0]
    : plausible[0];
  const branches = plausible.filter((s) => s !== best && ((!s.place.osm || !best.place.osm) ? haversine(s.place,best.place)>80 : s.place.osm !== best.place.osm)).slice(0, RELAXED.maxAlternates);
  return { auto: true, guess: true, best, list: strict.list, branchGuess: branches.length > 0, branches, why: `best guess (${strict.why})` };
}

// Is this the same restaurant as one already on the map?
export function findSamePlace(places, cand) {
  let best = null;
  for (const p of places) {
    if (cand.osm && p.osm && cand.osm === p.osm) return p;
    if (p.lat == null || cand.lat == null) continue;
    const d = haversine(p, cand);
    const sim = nameSimilarity(p.name, cand.name);
    if ((d < 150 && sim >= 0.75) || (d < 40 && sim >= 0.5)) {
      if (!best || sim > best.sim) best = { p, sim };
    }
  }
  return best ? best.p : null;
}
