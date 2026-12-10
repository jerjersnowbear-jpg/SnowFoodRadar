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

// Full street evidence, preserving street type and directional qualifiers.
const STREET_WORDS = {street:'st',avenue:'ave',road:'rd',boulevard:'blvd',drive:'dr',lane:'ln',court:'ct',place:'pl',terrace:'ter',circle:'cir',highway:'hwy',parkway:'pkwy',plaza:'plz',square:'sq',turnpike:'tpke',crossing:'xing',commons:'cmns',center:'ctr',marketplace:'marketplace',alley:'aly',crescent:'cres',expressway:'expy',freeway:'fwy',junction:'jct',landing:'lndg',ridge:'rdg',trace:'trce',walk:'walk',north:'n',south:'s',east:'e',west:'w',northeast:'ne',northwest:'nw',southeast:'se',southwest:'sw'};
const streetTokens = (s) => String(s || '').normalize('NFKD').toLowerCase().replace(/[^a-z0-9]+/g,' ').trim().split(/ +/).filter(Boolean).map(w=>STREET_WORDS[w]||w);
function streetParts(value) {
  const t=streetTokens(String(value||'').split(',')[0].replace(/^(\d{1,6})\s+([a-z])\s+(?=(?:N|S|E|W|NE|NW|SE|SW)\s)/i,'$1$2 '));
  const n=/^\d+[a-z]?$/.test(t[0]||'') ? t.shift() : '';
  const suffix=t.findIndex(w=>['st','ave','rd','blvd','dr','ln','ct','pl','ter','cir','hwy','pkwy','way','pike','trail','tr','loop','marketplace','plz','sq','tpke','xing','cmns','ctr','aly','cres','expy','fwy','jct','lndg','rdg','trce','walk','row','mall','promenade'].includes(w));
  if(suffix<1) return {n,street:''};
  const last=suffix+1+( ['n','s','e','w','ne','nw','se','sw'].includes(t[suffix+1])?1:0);
  return {n,street:t.slice(0,last).join(' ')};
}
// Parse a US address with an optional suite or mall label, retaining source evidence.
export function sourceAddress(text) {
  // Normalize full state names in the state field, not in street or business names.
  let raw=String(text||'').trim().replace(/\b(\d{1,6})\s+([a-z])\s+(?=(?:N|S|E|W|NE|NW|SE|SW)\s)/gi,'$1$2 ');
  raw=raw.replace(/,\s*(?:WA|Wash\.?|Washington)\s*,\s*DC\b/ig,', Washington, DC');
  const states=Object.keys(STATE_ABBR).sort((a,b)=>b.length-a.length).join('|');
  raw=raw.replace(new RegExp(',\\s*('+states+')\\s*,?\\s*(?=\\d{5}\\b)','ig'),(_,state)=>', '+STATE_ABBR[state.toLowerCase()]+' ');
  raw=raw.replace(/,\s*District of Columbia\s*,\s*DC\s+(?=\d{5}\b)/ig,', Washington, DC ');
  const match=raw.match(/\b(\d{1,6}[a-z]?\s+[^,\n]{1,100}?\s(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|court|ct|place|pl|terrace|ter|circle|cir|highway|hwy|parkway|pkwy|way|pike|trail|tr|loop|marketplace|plaza|plz|square|sq|turnpike|tpke|crossing|xing|commons|cmns|center|ctr|alley|aly|crescent|cres|expressway|expy|freeway|fwy|junction|jct|landing|lndg|ridge|rdg|trace|trce|walk|row|mall|promenade)\b\.?(?:\s+(?:NW|NE|SW|SE|N|S|E|W)\b)?)([^,\n]*),\s*([^\n]{2,180}?)\s*,\s*([A-Z]{2})\s*,?\s*(\d{5})(?:-\d{4})?\b/i);
  if(!match){
    // Social captions often omit every comma: 3301 Donnell Dr District Heights MD 20747.
    const plain=raw.match(/\b(\d{1,6}[a-z]?\s+[^,\n]{1,80}?\s(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|court|ct|place|pl|terrace|ter|circle|cir|highway|hwy|parkway|pkwy|way|pike|trail|tr|loop|marketplace|plaza|plz|square|sq|turnpike|tpke|crossing|xing|commons|cmns|center|ctr|alley|aly|crescent|cres|expressway|expy|freeway|fwy|junction|jct|landing|lndg|ridge|rdg|trace|trce|walk|row|mall|promenade)\b\.?(?:\s+(?:NW|NE|SW|SE|N|S|E|W)\b)?)\s*(?:(suite|ste\.?|unit|#)\s*([A-Za-z0-9-]+)\s*)?[, ]+\s*([\p{L}][\p{L}.'-]*(?:\s+[\p{L}][\p{L}.'-]*){0,4})\s*,?\s+([A-Z]{2})\s*,?\s*(\d{5})(?:-\d{4})?\b/iu);
    if(!plain){
      // City + state are sufficient when a ZIP was not supplied. Normalize a
      // trailing full state name, including punctuation in social captions.
      const withoutZip=raw.replace(new RegExp('(?:,\\s*|\\s+)('+states+')(?=\\s*(?:$|#|[,;!?]))','ig'),(_,s)=>', '+STATE_ABBR[s.toLowerCase()]);
      const p=withoutZip.match(/\b(\d{1,6}[a-z]?\s+[^,\n]{1,80}?\s(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|court|ct|place|pl|terrace|ter|circle|cir|highway|hwy|parkway|pkwy|way|pike|trail|tr|loop|marketplace|plaza|plz|square|sq|turnpike|tpke|crossing|xing|commons|cmns|center|ctr|alley|aly|crescent|cres|expressway|expy|freeway|fwy|junction|jct|landing|lndg|ridge|rdg|trace|trce|walk|row|mall|promenade)\b\.?(?:\s+(?:NW|NE|SW|SE|N|S|E|W)\b)?)\s*(?:(suite|ste\.?|unit|#)\s*([A-Za-z0-9-]+)\s*)?[, ]+\s*([\p{L}][\p{L}.'-]*(?:\s+[\p{L}][\p{L}.'-]*){0,4})\s*,?\s+([A-Z]{2})(?=\s*(?:$|#|[,;!?]|\s+USA\b|\s+United States\b))/iu);
      if(p){
        const [,street,unitType,unitNo,parsedCity,st]=p,region=st.toUpperCase();
        const city=region==='DC'&&/^(?:WA|Wash\.?|Washington)$/i.test(parsedCity.trim())?'Washington':parsedCity;
        if(!Object.values(STATE_ABBR).includes(region)||!streetParts(street).street)return null;
        const unit=unitType?[unitType,unitNo].join(' '):'';
        return {street,unit,city:city.trim(),region,zip:'',country:'US',address:[(street+' '+unit).trim(),city.trim(),region].join(', '),query:[street,city.trim(),region].join(', ')};
      }
      return null;
    }
    const [,street,unitType,unitNo,city,st,zip]=plain;
    const region=st.toUpperCase();
    if(!Object.values(STATE_ABBR).includes(region)||!streetParts(street).street)return null;
    const unit=unitType?[unitType,unitNo].join(' '):'';
    return {street,unit,city:city.trim(),region,zip,country:'US',address:[(street+' '+unit).trim(),city.trim(),region+' '+zip].join(', '),query:[street,city.trim(),region+' '+zip].join(', ')};
  }
  const region=match[4].toUpperCase();
  if(!Object.values(STATE_ABBR).includes(region))return null;
  const city=match[3].split(',').map(x=>x.trim()).filter(Boolean).at(-1);
  if(!city||!/^[\p{L} .'-]+$/u.test(city))return null;
  const street=match[1].trim(),unit=match[2].trim();
  if(!streetParts(street).street)return null;
  return {street,unit,city,region,zip:match[5],country:'US',address:[(street+' '+unit).trim(),city,region+' '+match[5]].join(', '),query:[street,city,region+' '+match[5]].join(', ')};
}
// Only documented, geographically scoped street aliases. Never remove arbitrary
// street words, directions, or suffixes to force a match.
export function addressQueryVariants(a) {
  if(!a)return [];
  const queries=[a.query];
  if(a.region==='MD'&&/^21122$/.test(a.zip)&&norm(a.city)==='pasadena'){
    const street=a.street.replace(/\bGovernor\s+Ritchie\b/i,'Ritchie');
    const alt=street===a.street?a.street.replace(/\bRitchie\b/i,'Governor Ritchie'):street;
    if(alt!==a.street)queries.push([alt,a.city,a.region+' '+a.zip].join(', '));
  }
  // DC Law 25-46 renamed this portion of Good Hope Road SE. Keep the
  // old name as a lookup variant; the full number, quadrant and ZIP must match.
  if(a.region==='DC'&&a.zip==='20020'&&norm(a.city)==='washington'&&/\bSE$/i.test(a.street)){
    const alt=a.street.replace(/\bMarion Barry (?:Ave(?:nue)?)\b/i,'Good Hope Rd');
    if(alt!==a.street)queries.push([alt,a.city,a.region+' '+a.zip].join(', '));
  }
  // Full-word variant for providers that do not normalize abbreviated
  // directions and suffixes consistently. Exact matching still checks both.
  const fullWords={n:'North',s:'South',e:'East',w:'West',ne:'Northeast',nw:'Northwest',se:'Southeast',sw:'Southwest',st:'Street',ave:'Avenue',rd:'Road',blvd:'Boulevard',dr:'Drive',ln:'Lane',ct:'Court',pl:'Place',cir:'Circle',hwy:'Highway',pkwy:'Parkway',ter:'Terrace'};
  // Only expand a leading direction and the trailing street type/direction.
  const tokens=a.street.split(/\s+/);
  if(tokens.length>=3){
    const directions=/^(?:n|s|e|w|ne|nw|se|sw)$/i;
    if(directions.test(tokens[1]))tokens[1]=fullWords[tokens[1].toLowerCase()];
    let last=tokens.length-1;
    if(directions.test(tokens[last])){tokens[last]=fullWords[tokens[last].toLowerCase()];last--;}
    if(last>1&&fullWords[tokens[last].toLowerCase()])tokens[last]=fullWords[tokens[last].toLowerCase()];
    const expanded=tokens.join(' ');
    if(expanded!==a.street)queries.push([expanded,a.city,[a.region,a.zip].filter(Boolean).join(' ')].join(', '));
  }
  return [...new Set(queries)];
}
export function exactSourceAddress(a,p) {
  if(!a||!validPlaceCoords(p)||!p.city||!p.region)return false;
  if(p.country&&!['us','usa','unitedstates'].includes(norm(p.country)))return false;
  const cityEqual=norm(a.city)===norm(p.city);
  const tysonsAlias=a.region==='VA'&&a.zip==='22102'&&['mclean','tysons','tysonscorner'].includes(norm(a.city))&&['mclean','tysons','tysonscorner'].includes(norm(p.city));
  if((!cityEqual&&!tysonsAlias)||norm(a.region)!==norm(stateAbbr(p.region)))return false;
  const zip=String(p.address||'').match(/\b\d{5}(?:-\d{4})?\b/g)?.at(-1)?.slice(0,5);
  return !!zip&&(!a.zip||zip===a.zip)&&addressQueryVariants(a).some(q=>addressMatches(q,tysonsAlias?{...p,city:a.city}:p));
}
// A base-building address is NOT equivalent to a suffixed house number.
 // It can be offered for explicit user confirmation only.
export function baseBuildingAddress(a){
  if(!a)return null;
  const street=a.street.replace(/^(\d{1,6})[a-z]\s+/i,'$1 ');
  if(street===a.street)return null;
  const locality=[a.city,[a.region,a.zip].filter(Boolean).join(' ')];
  return {...a,street,unit:'',address:[street,...locality].join(', '),query:[street,...locality].join(', ')};
}
export function streetMentioned(street,text) {
  const p=streetParts(street);
  if(!p.street) return false;
  return (' '+streetTokens(text).join(' ')+' ').includes(' '+p.street+' ');
}
export function addressMatches(address,place) {
  const a=streetParts(address), b=streetParts(place.street||place.address);
  const num=String(place.housenumber||b.n||'').trim().toLowerCase().replace(/^(\d+)\s+([a-z])$/,'$1$2');
  if(!a.n||!num||a.n!==num||!a.street||a.street!==b.street) return false;
  const az=String(address).match(/\b\d{5}(?:-\d{4})?\b/g)||[];
  const bz=String(place.address||'').match(/\b\d{5}(?:-\d{4})?\b/g)||[];
  if(az.length&&bz.length&&az.at(-1).slice(0,5)!==bz.at(-1).slice(0,5)) return false;
  // Explicit city/region in a structured address must agree when supplied.
  const fields=String(address).split(',').map(v=>v.trim()).filter(Boolean);
  if(fields.length>=3&&place.city&&norm(fields[1])!==norm(place.city)) return false;
  if(fields.length>=3&&place.region){const region=fields[2].replace(/\b\d{5}(?:-\d{4})?\b/g,'').trim();if(region&&norm(stateAbbr(region))!==norm(stateAbbr(place.region)))return false;}
  return true;
}
export function validPlaceCoords(p){return Number.isFinite(p?.lat)&&Number.isFinite(p?.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180&&!(p.lat===0&&p.lng===0);}

// Score one map result against what the video told us. ctx: { cityRef, userLoc, address }
export function scoreCandidate(want, place, ctx = {}) {
  const reasons = [];
  const sim = nameSimilarity(want.name, place.name);
  let score = sim * 0.62;
  reasons.push(`name ${Math.round(sim * 100)}%`);
  if (place.isFood) { score += 0.24; reasons.push('food place'); } else if (String(place.kind||'').startsWith('shop:') || String(place.kind||'').startsWith('amenity:')) { score += 0.04; } else { score -= 0.12; }

  const city = ctx.cityRef;
  if (city && place.lat != null) {
    const d = haversine(city, place);
    const cityHit = norm(place.city) === norm(city.name) || (city.region && norm(stateAbbr(place.region)) === norm(city.region) && d < 60000);
    if (norm(place.city)===norm(city.name) && (!city.region || norm(stateAbbr(place.region))===norm(city.region))) { score += 0.14; reasons.push('right city'); }
    else if (cityHit || d < 25000) { score += 0.05; reasons.push('near named city'); }
    else if (d < 80000) score += 0.05;
    else if (d > 200000) { score -= 0.35; reasons.push('far from ' + city.name); }
  } else if (ctx.userLoc && place.lat != null) {
    const d = haversine(ctx.userLoc, place);
    if (d < 40000) { score += 0.07; reasons.push('near you'); }
  }
  const addr = want.address || ctx.address;
  let conflict=false;
  if(addr && streetParts(addr).n && streetParts(addr).street){
    if(addressMatches(addr,place)){score+=0.16;reasons.push('address matches');
      const locality=streetTokens(ctx.text||'').join(' ');const cityWords=streetTokens(place.city).join(' ');
      const zip=String(place.address||'').match(/\b\d{5}(?:-\d{4})?\b/g)?.at(-1)?.slice(0,5);
      const cityInPost=cityWords&&(' '+locality+' ').includes(' '+cityWords+' ');
      const state=String(stateAbbr(place.region)||'').toLowerCase();
      const fullRegion=String(place.region||'').toLowerCase();
      const stateInPost=(state&&(' '+locality+' ').includes(' '+state+' '))||(fullRegion&&(' '+locality+' ').includes(' '+fullRegion+' '));
      if((cityInPost&&stateInPost)||(zip&&(' '+locality+' ').includes(' '+zip+' ')))reasons.push('locality in post');
      // AI-inferred addresses alone cannot authorize a pin; the actual source must contain street number and street.
      const a=streetParts(addr);if((' '+locality+' ').includes(' '+a.n+' '+a.street+' '))reasons.push('street address in post');
    }
    else if(streetParts(place.street||place.address).n || place.housenumber){score-=0.45;conflict=true;reasons.push('address conflict');}
  }
  if(!conflict && ctx.text && streetMentioned(place.street||place.address,ctx.text)){
    score+=0.08;reasons.push('street named in the post');
  }
  if(city && place.city && norm(place.city)!==norm(city.name) && haversine(city,place)>25000){conflict=true;reasons.push('city conflict');}
  if(want.region && place.region && norm(stateAbbr(want.region))!==norm(stateAbbr(place.region))){conflict=true;reasons.push('region conflict');}
  if(!validPlaceCoords(place)){conflict=true;reasons.push('invalid coordinates');}
  return { score: Math.max(0, Math.min(1, score)), raw: score, sim, reasons, conflict };
}

// Decide whether the top result is safe to pin automatically.
export function decide(scored) {
  const list=scored.slice().sort((a,b)=>(b.raw??b.score)-(a.raw??a.score));
  const eligible=list.filter(x=>!x.conflict&&x.place.isFood&&validPlaceCoords(x.place));
  const best=eligible[0]||list[0]||null;
  const review=why=>({auto:false,best,list,why});
  if(!best)return review('no map results');
  if(!eligible.length)return review('no eligible food location');
  if(best.sim<0.9||best.score<0.85)return review('insufficient name or location evidence');
  const sameIdentity=(a,b)=>!!(a.osm&&b.osm&&a.osm===b.osm);
  const alternatives=eligible.filter(x=>x!==best&&!sameIdentity(x.place,best.place)&&x.sim>=0.85);
  const exact=x=>['address matches','locality in post','street address in post'].every(r=>(x.reasons||[]).includes(r));
  if(list.some(x=>x.incomplete))return review('search incomplete; retry or confirm');
  // A nearby user or a city hint is not branch evidence. Auto-pin only a unique complete address match.
  if(!exact(best))return review(alternatives.length?'multiple possible branches':'complete address evidence required');
  if(alternatives.some(exact))return review('multiple businesses match this address');
  const competing=eligible.find(x=>x!==best&&!sameIdentity(x.place,best.place)&&exact(x));
  if(competing)return review('competing address match');
  return {auto:true,best,list,why:best.reasons.join(', ')};
}

// Stable provider identity, or strict same name + full street + locality + distance.
export function findSamePlace(places,cand){
  for(const p of places){
    if(!validPlaceCoords(p)||!validPlaceCoords(cand))continue;
    const d=haversine(p,cand);
    if(p.osm&&cand.osm){if(p.osm===cand.osm&&d<250&&nameSimilarity(p.name,cand.name)>=0.9)return p;continue;}
    if(d>35||normName(p.name)!==normName(cand.name)||!normName(p.name))continue;
    if(!p.city||!cand.city||norm(p.city)!==norm(cand.city))continue;
    if(!p.region||!cand.region||norm(stateAbbr(p.region))!==norm(stateAbbr(cand.region)))continue;
    if(p.country&&cand.country&&norm(p.country)!==norm(cand.country))continue;
    if(addressMatches(p.address||p.street,cand)&&addressMatches(cand.address||cand.street,p))return p;
  }
  return null;
}
