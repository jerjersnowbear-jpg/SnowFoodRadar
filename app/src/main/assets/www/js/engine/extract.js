import { sourceAddress } from './match.js';
// Free, offline understanding of a food post: finds restaurant name candidates,
// the city, dishes and cuisine from captions, shared text and on-screen text.
// Every candidate keeps the line that produced it so the user can see why.

import { FOOD_TERMS, FOOD_SIGNALS, VENUE_SUFFIXES, NOT_A_PLACE_HANDLES, cuisineById } from '../data/food.js';
import { lookupCity, cityFromHashtag, US_STATES } from '../data/cities.js';

const STREET_RE = /\b\d{1,6}\s+(?:[NSEW]\.?\s+)?[A-Za-z0-9.'’\- ]{1,50}?\s(?:street|st|road|rd|avenue|ave|boulevard|blvd|drive|dr|lane|ln|way|court|ct|highway|hwy|parkway|pkwy|place|pl|pike|plaza|circle|cir|terrace|ter|square|sq|trail|turnpike|row|loop|marketplace|plz|tpke|crossing|xing|commons|cmns|center|ctr|alley|aly|crescent|cres|expressway|expy|freeway|fwy|junction|jct|landing|lndg|ridge|rdg|trace|trce|walk|mall|promenade)\b\.?(?:\s+(?:NW|NE|SW|SE|N|S|E|W)\b)?(?:\s*(?:#|suite|ste\.?|unit)\s*[\w-]+)?(?:,\s*[A-Za-z .'-]{2,40})?(?:,\s*[A-Z]{2})?(?:\s+\d{5}(?:-\d{4})?)?/i;
const LABEL_RE = /^\s*(?:[-•*]\s*)?(restaurant|spot|place|name|location|where|address|addy|dish|dishes|order|food|cuisine|price|city)\s*[:=\-–]\s*(.+?)\s*$/i;
const PIN_RE = /^\s*(?:📍|📌|🗺️|🏠|📫|🏪|📌️)\s*[:\-–]?\s*(.{2,120})$/u;
const AT_RE = /(?:^|[\s(])(?:ate at|eating at|eat at|dinner at|lunch at|brunch at|breakfast at|went to|go to|stopped by|check out|checked out|visited|we tried|tried|found|from|at|@)\s+((?:the\s+)?[A-Z0-9][\p{L}\p{N}'’&.\-]*(?:\s+(?:&|and|of|the|de|la|el|on|[A-Z0-9][\p{L}\p{N}'’&.\-]*)){0,6})/gu;
const IN_CITY_RE = /\b(?:in|located in|based in|right here in|over in|down in|out in)\s+((?:[A-Z][\p{L}.'’-]+)(?:\s+[A-Z][\p{L}.'’-]+){0,3})(?:,\s*([A-Z]{2}|[A-Z][a-z]+))?/gu;
const CITY_ST_RE = /\b([A-Z][\p{L}.'’-]+(?:\s+[A-Z][\p{L}.'’-]+){0,3}),\s*([A-Z]{2})\b/gu;
const MENTION_RE = /(^|[^\w@])@([A-Za-z0-9._]{3,40})/g;
const CAP_SEQ_RE = /(?<![#@\p{L}])((?:[A-Z0-9][\p{L}\p{N}'’.-]*\s+(?:(?:&|and|of|the|de|la|el)\s+)?){0,4}[A-Z][\p{L}'’.-]*)/gu;
const POSSESSIVE_RE = /(?<![\p{L}#@])([A-Z][\p{L}]*['’][sS](?:\s+(?:&\s+)?[A-Z][\p{L}'’&-]*){1,4})/gu;
const LOWER_KEYWORDS = /\b(Ate At|Eating At|Dinner At|Lunch At|Brunch At|Went To|Stopped By|Check Out|Checked Out|Visited|Visiting|Trying|Tried|At)\b/g;
const LEAD_NOISE = /^(?:\d{1,2}[.)]|copy ?cat|trying|tried|visiting|best|famous|viral|iconic|the iconic|legendary|new|my|our|the)\s+/i;
const LIST_RE = /(?:^|\s)\d{1,2}[.)]\s+([A-Z][^\n#📍\d]{2,50}?)(?=\s+\d{1,2}[.)]\s|\s*[\n#,!?|]|\s*$)/gu;
const HASHTAG_RE = /#([\p{L}\p{N}_]{2,60})/gu;

const STOP_NAMES = new Set(['the', 'this', 'that', 'here', 'there', 'home', 'my', 'our', 'it', 'a', 'an', 'i', 'we', 'they', 'you',
  'today', 'tonight', 'lunch', 'dinner', 'brunch', 'breakfast', 'least', 'first', 'last', 'all', 'once', 'night', 'work',
  'best', 'link', 'bio', 'link in bio', 'tiktok', 'instagram', 'facebook', 'youtube', 'google', 'yelp', 'amazon', 'costco',
  'walmart', 'target', 'trader joes', 'trader joe’s', 'whole foods', 'the end', 'the time', 'the moment', 'the way']);

const FOOD_TERM_SET = new Set(FOOD_TERMS.map((t) => t.term));

const LEAD_TRIM = /^(?:the\s+(?=(?:best|most|only|new)\b)|best\s+|new\s+|famous\s+|viral\s+)/i;

export function normalizeSpaces(s) {
  return String(s || '').replace(/[​-‍﻿]/g, '').replace(/[ \t]+/g, ' ').trim();
}

function cleanName(raw) {
  let s = normalizeSpaces(raw)
    .replace(/^[\s"'“”‘’(\[]+|[\s"'“”‘’)\].,!?;:|–-]+$/gu, '')
    .replace(/\s*[|•·]\s*.*$/, '')
    .replace(/\s+(?:in|on|near|for|located|and they|and we|with|this|today|tonight|where|because|which|who|that)\b.*$/i, '')
    .replace(/[#@].*$/, '')
    .replace(/\p{Extended_Pictographic}.*$/u, '')
    .trim();
  s = s.replace(LEAD_TRIM, '').trim();
  if (s.length < 2 || s.length > 60) return '';
  if (STOP_NAMES.has(s.toLowerCase())) return '';
  if (/^\d+$/.test(s)) return '';
  if (!/\p{L}/u.test(s)) return '';
  return s;
}

// "@bensChiliBowl" / "@joes_pizza_nyc" -> "bens Chili Bowl" / "joes pizza nyc"
export function handleToWords(handle) {
  return String(handle || '')
    .replace(/^@/, '')
    .replace(/[._]+/g, ' ')
    .replace(/([a-z])([A-Z])/g, '$1 $2')
    .replace(/([A-Za-z])(\d)/g, '$1 $2')
    .trim();
}

function findFoodTerms(text) {
  const lower = ' ' + text.toLowerCase().replace(/[^\p{L}\p{N}&' -]+/gu, ' ') + ' ';
  const dishes = [];
  const cuisineScore = {};
  let masked = lower;
  for (const t of FOOD_TERMS) {
    let hits = 0;
    for (const variant of [t.term + 'es', t.term + 's', t.term]) {
      const needle = ' ' + variant + ' ';
      let idx = masked.indexOf(needle);
      while (idx !== -1) {
        hits++;
        masked = masked.slice(0, idx + 1) + ' '.repeat(variant.length) + masked.slice(idx + 1 + variant.length);
        idx = masked.indexOf(needle);
      }
    }
    if (hits) {
      cuisineScore[t.cuisine] = (cuisineScore[t.cuisine] || 0) + hits * (t.kind === 'dish' ? 2 : 3);
      if (t.kind === 'dish' && !dishes.some((d) => d.includes(t.term))) dishes.push(t.term);
    }
  }
  const ranked = Object.entries(cuisineScore).sort((a, b) => b[1] - a[1]);
  return { dishes, cuisine: ranked.length ? ranked[0][0] : null, cuisineScore };
}

function foodScore(text, terms) {
  const lower = text.toLowerCase();
  let s = 0;
  for (const w of FOOD_SIGNALS) if (lower.includes(w)) s += 1;
  s += terms.dishes.length * 2;
  s += Object.keys(terms.cuisineScore).length;
  return Math.min(1, s / 6);
}

function splitNameAndPlace(text) {
  // "Ben's Chili Bowl, Washington DC" | "Ben's Chili Bowl - DC" | "Houston, TX"
  const t = normalizeSpaces(text);
  const street = t.match(STREET_RE);
  const parts = t.split(/\s*(?:,|\s-\s|\s–\s|\s\|\s|\s@\s|\sin\s)\s*/).map((p) => p.trim()).filter(Boolean);
  let name = parts[0] || '';
  let city = null;
  let region = '';
  for (let i = 1; i < parts.length; i++) {
    const p = parts[i].replace(/\s+\d{5}(?:-\d{4})?$/, '');
    const st = p.match(/^([A-Z]{2})$/);
    if (st && US_STATES[st[1]]) { region = st[1]; continue; }
    const c = lookupCity(p, region || (parts[i + 1] && parts[i + 1].match(/^[A-Z]{2}$/) ? parts[i + 1] : ''));
    if (c && !city) city = c;
  }
  // The whole pin line might just be a city ("📍 Houston, TX").
  const whole = lookupCity(parts[0], parts[1] && /^[A-Z]{2}$/.test(parts[1]) ? parts[1] : '');
  if (whole && parts.length <= 2) return { name: '', city: whole, region, address: '' };
  if (street && street.index === 0) name = '';
  const full=sourceAddress(t);
  if(full){city=lookupCity(full.city,full.region)||city;region=full.region;}
  return { name: cleanName(name), city, region, address: full?.address || (street ? normalizeSpaces(street[0]) : '') };
}

// Recipe steps ("2. Heat oil in a skillet") are numbered too, but they are instructions, not places.
const STEP_RE = /^(?:prepare|prep|heat|preheat|add|stir|mix|combine|sprinkle|cover|place|remove|wrap|top|drizzle|ladle|grill|steam|assemble|bake|boil|chop|slice|dice|mince|season|whisk|simmer|pour|serve|cook|fry|roast|melt|bring|let|set|cut|marinate|toss|fold|beat|spread|sear|brown|saute|sauté|garnish|transfer|repeat|enjoy|line|brush|rinse|drain|peel|shred|knead|roll|flip|reduce|adjust|alternatively|make|blend|soak|rest|chill|refrigerate|freeze|layer|fill|stuff|crack|squeeze|pat|rub|coat|dip|dust|lower|increase|turn|allow|use|start|finish|optional|note|tip)\b/i;
const QTY_RE = /\b\d+(?:[/.]\d+)?\s*(?:cups?|tbsp|tsp|tablespoons?|teaspoons?|lbs?|pounds?|oz|ounces?|grams?|g|kg|ml|cloves?|minutes?|mins?|hours?|°f|°c|degrees)\b/i;

// "DC's Iconic Half-Smoke", "America's Best Wings": a place or the world owning a dish, not a restaurant name.
const NOT_OWNERS = new Set(['america', 'americas', 'world', 'city', 'town', 'today', 'everyone', 'everybody', 'nobody', 'mom', 'grandma', 'dad', 'its', 'it', 'that', 'this', 'there', 'here', 'who', 'what', 'let', 'year', 'week', 'tonight', 'mother', 'father', 'valentine', 'valentines', 'new year']);
function isPlaceOwner(phrase) {
  const owner = String(phrase || '').split(/['’]/)[0].trim();
  return NOT_OWNERS.has(owner.toLowerCase()) || !!lookupCity(owner) || (/^[A-Z]{2,4}$/.test(owner) && (US_STATES[owner] || ['DC', 'NYC', 'LA', 'ATL', 'DMV', 'USA', 'UK', 'NOLA'].includes(owner)));
}

// A location tag can be a restaurant ("Ben's Chili Bowl, 1213 U St NW") or just a city or state ("Houston, Texas").
const STATE_NAMES = new Set(Object.values(US_STATES).map((x) => x.toLowerCase()));
function tagIsVenue(location) {
  const first = String(location || '').split(',')[0].trim();
  if (!first) return false;
  const l = first.toLowerCase();
  return !lookupCity(first) && !STATE_NAMES.has(l) && !/^(united states|usa|us|canada|mexico|united kingdom|uk)$/.test(l);
}

// A short name-like line: 1 to 5 words, capitalized, not just food words or filler.
const TITLE_FILLER = /^(must|try|trying|best|the|this|is|a|an|of|in|at|my|our|new|worth|it|review|honest|part|day|vs|or|and|half|full|guide|top|\d+)$/i;
function looksLikeTitle(line) {
  const words = line.split(/\s+/).filter(Boolean);
  if (words.length < 1 || words.length > 5 || line.length < 4 || line.length > 48) return false;
  if (!words.every((w) => /^[\p{Lu}\d&]/u.test(w) || /^(of|the|and|de|la|el|on|n)$/i.test(w))) return false;
  const meaningful = words.filter((w) => !TITLE_FILLER.test(w) && !isFoodTerm(w));
  return meaningful.length >= 1 && !words.every((w) => isFoodTerm(w) || TITLE_FILLER.test(w));
}

function isFoodTerm(x) {
  const k = String(x || '').toLowerCase();
  return FOOD_TERM_SET.has(k) || FOOD_TERM_SET.has(k.replace(/s$/, '')) || FOOD_TERM_SET.has(k.replace(/es$/, ''));
}

// "Ben's Chili Bowl Half Smokes" -> "Ben's Chili Bowl"; "Astro Doughnuts DC" -> "Astro Doughnuts" (+ city).
function trimPhrase(phrase) {
  let words = normalizeSpaces(phrase).split(' ');
  let city = null;
  while (words.length && LEAD_NOISE.test(words[0] + ' ')) words = words.slice(1);
  for (let guard = 0; guard < 4 && words.length > 1; guard++) {
    const last = words[words.length - 1];
    const lastTwo = words.slice(-2).join(' ');
    const c = lookupCity(last) || (/^[A-Z]{2}$/.test(last) && US_STATES[last] ? { state: last } : null);
    if (c) { if (c.name) city = city || c; words = words.slice(0, -1); continue; }
    if (endsWithVenueWord(words.join(' '))) break;
    if (isFoodTerm(lastTwo) && words.length > 3) { words = words.slice(0, -2); continue; }
    if (isFoodTerm(last) && !endsWithVenueWord(words.join(' ')) && words.length > 2) { words = words.slice(0, -1); continue; }
    break;
  }
  return { name: words.join(' '), city };
}

function endsWithVenueWord(s) {
  const l = s.toLowerCase();
  return VENUE_SUFFIXES.some((w) => l.endsWith(' ' + w) || l === w);
}

// Address labels may appear mid-sentence; never treat the label or a dish as a venue.
const INLINE_ADDRESS_RE = /\b(?:address|addy|located at)\s*:?\s*(?=\d{1,6}\s)([^\n]{1,260})/ig;
const HANDLE_VENUE_RE = /(?:kitchen|grill|bbq|pizza|taco|burger|cafe|coffee|bakery|restaurant|diner|bistro|seafood|deli|jerk|sushi|ramen|noodle|creamery|donut|chicken|wings?)/i;
function addressedHandleName(handle){
  const h=handleToWords(handle);
  // Only strip a clear regional suffix when a venue word immediately precedes it.
  const bare=h.replace(/(kitchen|grill|bbq|pizza|tacos?|burgers?|cafe|coffee|bakery|restaurant|diner|bistro|seafood|deli|jerk|sushi|ramen|noodle|creamery|donuts?|chicken|wings?)(?:dmv|dc|nyc|rva)$/i,'$1');
  const spaced=bare.replace(/([a-z0-9])(kitchen|grill|bbq|pizza|tacos?|burgers?|cafe|coffee|bakery|restaurant|diner|bistro|seafood|deli|jerk|sushi|ramen|noodle|creamery|donuts?|chicken|wings?)$/i,'$1 $2');
  return spaced.replace(/\b[a-z]/g,c=>c.toUpperCase());
}
const RECIPE_RE = /\b(copy ?cat|recipe|recipes|at home|homemade|home-made|how to make|make (?:it|them|this|these) at home|diy|from scratch|ingredients)\b/i;

export function analyzeText({ caption = '', sharedText = '', ocr = '', author = '', handle = '', hint = '', location = '', pageText = '' } = {}) {
  const sources = [
    { kind: 'hint', text: hint, weight: 1.0 },
    // The venue tagged on the post (Instagram location), as strong as a 📍 line.
    { kind: 'tag', text: location ? '📍 ' + location : '', weight: 1.0 },
    { kind: 'shared', text: sharedText, weight: 0.9 },
    { kind: 'caption', text: caption, weight: 0.85 },
    { kind: 'screen', text: ocr, weight: 0.7 },
    { kind: 'page', text: pageText, weight: 0.6 },
  ].filter((s) => s.text && s.text.trim())
    // Captions are often one line: put each location pin on its own line.
    .map((s) => ({ ...s, text: s.text.replace(/\s*(📍|📌)/gu, '\n$1') }));
  const all = sources.map((s) => s.text).join('\n');
  const terms = findFoodTerms(all);
  const authorKey = String(handle || author || '').toLowerCase().replace(/[^a-z0-9]/g, '');

  const cands = new Map();
  const cityVotes = new Map();
  const voteCity = (c, w) => { if (c) cityVotes.set(c, (cityVotes.get(c) || 0) + w); };
  const add = (name, conf, evidence, extra = {}) => {
    name = titleCase(cleanName(name));
    if (!name) return;
    const asCity = lookupCity(name);
    if (asCity) { voteCity(asCity, 1); return; }
    if (FOOD_TERM_SET.has(name.toLowerCase())) return;
    const k = name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
    if (!k || k === authorKey) return;
    const prev = cands.get(k);
    if (prev) {
      prev.confidence = Math.min(1, Math.max(prev.confidence, conf) + 0.08);
      if (!prev.address && extra.address) prev.address = extra.address;
      if (!prev.city && extra.city) prev.city = extra.city;
      return;
    }
    cands.set(k, { name, confidence: conf, evidence: normalizeSpaces(evidence).slice(0, 600), city: extra.city || null, address: extra.address || '', fromHandle: !!extra.fromHandle });
  };

  const addresses = [];

  // Covers and signs: "Restaurant Name" right above or below "Washington DC" is the classic food-video title card.
  for (const src of sources.filter((x) => x.kind === 'screen')) {
    const lines = src.text.split(/\r?\n/).map((l) => normalizeSpaces(l.replace(/[^\p{L}\p{N}&'’ .-]/gu, ' '))).filter(Boolean);
    lines.forEach((line, i) => {
      const nearCity = [lines[i - 1], lines[i + 1]].some((x) => x && lookupCity(x));
      if (!nearCity || lookupCity(line) || !looksLikeTitle(line)) return;
      const tp = trimPhrase(line);
      voteCity(tp.city, 1);
      add(tp.name, 0.62 * src.weight + 0.08, line);
    });
  }

  for (const src of sources) {
    for (const rawLine of src.text.split(/\r?\n/)) {
      const line = normalizeSpaces(rawLine);
      if (!line) continue;
      let m;
      if ((m = line.match(LABEL_RE))) {
        const k = m[1].toLowerCase();
        const v = m[2];
        if (['restaurant', 'spot', 'place', 'name'].includes(k)) {
          const sp = splitNameAndPlace(v);
          add(sp.name || v, 0.92 * src.weight + 0.05, line, sp);
          voteCity(sp.city, 3);
        } else if (['location', 'where', 'address', 'addy', 'city'].includes(k)) {
          const sp = splitNameAndPlace(v);
          if (sp.address) addresses.push(sp.address);
          voteCity(sp.city, 3);
          if (sp.name && !sp.address && !sp.city && k !== 'city') add(sp.name, 0.7 * src.weight, line, sp);
        }
        continue;
      }
      if ((m = line.match(PIN_RE))) {
        const sp = splitNameAndPlace(m[1]);
        if (sp.name) add(sp.name, 0.9 * src.weight + 0.05, line, sp);
        if (sp.address) addresses.push(sp.address);
        voteCity(sp.city, 3);
        continue;
      }
      const street = line.match(STREET_RE);
      if (street) addresses.push(normalizeSpaces(street[0]));
      // Title Case captions ("Trying Half Smoke At Ben's Chili Bowl"): treat the connector words as lowercase.
      const atLine = line.replace(LOWER_KEYWORDS, (m) => m.toLowerCase());
      for (const am of atLine.matchAll(AT_RE)) {
        const name = am[1];
        if (/^(?:\d|the\s+(?:end|moment|time))/i.test(name)) continue;
        const tp = trimPhrase(name);
        voteCity(tp.city, 2);
        add(tp.name, (endsWithVenueWord(cleanName(tp.name)) ? 0.72 : 0.62) * src.weight, line);
      }
      // Numbered lists: "1. Harbor Crab House 2. Dock Street Crabs".
      for (const lm of line.matchAll(LIST_RE)) {
        if (STEP_RE.test(lm[1].trim()) || QTY_RE.test(lm[1])) continue;
        const tp = trimPhrase(lm[1]);
        voteCity(tp.city, 1);
        add(tp.name, (endsWithVenueWord(tp.name) ? 0.7 : 0.6) * src.weight, line);
      }
      // Possessive names: "Ben's Chili Bowl", "Mama Lou's", "JOE'S PIZZA".
      for (const pm of line.matchAll(POSSESSIVE_RE)) {
        if (isPlaceOwner(pm[1])) continue;
        const tp = trimPhrase(pm[1]);
        voteCity(tp.city, 1.5);
        if (tp.name.split(' ').length >= 2) add(tp.name, 0.55 * src.weight, line);
      }
      // Capitalized names that end like a business: "Joe's Pizza", "Mama Lou's Kitchen".
      for (const cm of line.matchAll(CAP_SEQ_RE)) {
        const tp = trimPhrase(cm[1]);
        voteCity(tp.city, 1);
        if (tp.name.split(/\s+/).length >= 2 && endsWithVenueWord(tp.name)) add(tp.name, 0.6 * src.weight, line);
      }
      if (src.kind === 'screen' || src.kind === 'hint') {
        // Signs and overlays: "SMOKE & EMBER BBQ"
        const s = cleanName(line.replace(/[^\p{L}\p{N}&'’ .-]/gu, ' '));
        if (s && s.split(' ').length <= 6 && endsWithVenueWord(s)) add(titleCase(s), 0.62 * src.weight + (src.kind === 'hint' ? 0.2 : 0), line);
        else if (src.kind === 'hint' && s && s.split(' ').length <= 6 && !lookupCity(s)) add(s, 0.75, line);
      }
      for (const cm of line.matchAll(IN_CITY_RE)) {
        // "in Washington DC At Ben's" -> try "Washington DC At Ben's", "Washington DC", "Washington".
        const words = cm[1].split(/\s+/);
        for (let n = words.length; n >= 1; n--) {
          const c = lookupCity(words.slice(0, n).join(' '), n === words.length ? cm[2] || '' : '');
          if (c) { voteCity(c, 2); break; }
        }
      }
      for (const cm of line.matchAll(CITY_ST_RE)) voteCity(lookupCity(cm[1], cm[2]), 2);
      for (const mm of line.matchAll(MENTION_RE)) {
        const h = mm[2].replace(/\.$/, '');
        if (NOT_A_PLACE_HANDLES.has(h.toLowerCase()) || h.toLowerCase() === authorKey) continue;
        const words = handleToWords(h);
        const looksVenue = /(eat|food|kitchen|grill|bbq|pizza|taco|burger|cafe|coffee|bakery|bar|house|smoke|ramen|sushi|wing|chicken|crab|seafood|deli|diner|bistro|truck|restaurant|tavern|brew|creamery|donut|soul|jerk|pho|noodle)/i.test(h);
        const pinned = /📍|📌|\bat\s+@/u.test(line);
        add(words, (pinned ? 0.8 : looksVenue ? 0.6 : 0.4) * src.weight, line, { fromHandle: true });
      }
      for (const hm of line.matchAll(HASHTAG_RE)) voteCity(cityFromHashtag(hm[1]), 1.5);
    }
  }

  // Bind a labeled address to a single unambiguous restaurant mention in the
  // same caption. Do not propagate a shared address across a restaurant roundup.
  const bindings=[];
  for(const src of sources.filter(s=>['caption','shared','hint'].includes(s.kind))){
    const labels=[...src.text.matchAll(INLINE_ADDRESS_RE)];
    if(labels.length!==1)continue;
    const label=labels[0], tail=label[1];
    const full=sourceAddress(tail);
    const street=tail.match(STREET_RE);
    if(!full&&!street)continue;
    const mentions=[...new Set([...src.text.matchAll(MENTION_RE)].map(m=>m[2].replace(/\.$/,'').toLowerCase()).filter(h=>h!==authorKey&&!NOT_A_PLACE_HANDLES.has(h)&&HANDLE_VENUE_RE.test(h)))];
    if(mentions.length!==1||/\b(?:restaurants|spots|stops|places)\b|\b[2-9]\s+(?:restaurants|spots|places)\b/i.test(src.text)||[...src.text.matchAll(new RegExp(LIST_RE.source,LIST_RE.flags))].length>1)continue;
    const handle=mentions[0],key=handle.replace(/[^\p{L}\p{N}]+/gu,'');
    const candidate=cands.get(key);
    if(!candidate)continue;
    // Independently named venues should not be discarded or inherit this address.
    const others=[...cands.values()].filter(c=>c!==candidate&&c.confidence>=0.72&&c.evidence!==candidate.evidence);
    if(others.length||[...cands.values()].some(c=>c!==candidate&&c.address&&c.address!==candidate.address))continue;
    bindings.push({key,candidate,handle,full,address:full?.address||normalizeSpaces(street[0]),evidence:normalizeSpaces(src.text).slice(0,600)});
  }
  if(bindings.length&&new Set(bindings.map(b=>b.key+'|'+b.address.toLowerCase())).size===1){
    const b=bindings[0],c=b.candidate;
    c.name=addressedHandleName(b.handle);c.confidence=Math.max(c.confidence,0.94);
    c.address=b.address;c.evidence=b.evidence;c.addressLocality=b.full;
    c.addressIncomplete=!b.full;c.socialHandle=b.handle;
    if(b.full)c.city=lookupCity(b.full.city,b.full.region)||null;
    else c.city=null;
    // Weak phrases extracted from the same one-venue caption are not separate venues.
    for(const [k,d] of cands)if(k!==b.key&&d.confidence<0.72&&!d.address)cands.delete(k);
  }

  // Plain city mentions anywhere ("... dc food ...") as a weak vote.
  for (const word of all.toLowerCase().match(/\b[a-z][a-z.]{1,15}\b/g) || []) {
    if (['dc', 'nyc', 'atl', 'htx', 'nola', 'philly', 'dmv', 'rva', 'chi', 'bmore'].includes(word)) voteCity(lookupCity(word), 1);
  }

  const cityRank = [...cityVotes.entries()].sort((a, b) => b[1] - a[1]);
  const city = cityRank.length ? cityRank[0][0] : null;
  // "Lou's Kitchen" inside "Mama Lou's Kitchen": keep the full name only.
  const keyOf = (c) => c.name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
  const all6 = [...cands.values()];
  const inside = (c) => all6.find((d) => d !== c && keyOf(d).length > keyOf(c).length && keyOf(d).includes(keyOf(c)) && d.confidence >= c.confidence - 0.1);
  for (const c of all6) { const d = inside(c); if (d) d.confidence = Math.max(d.confidence, c.confidence); }
  const list = all6.filter((c) => !inside(c)).sort((a, b) => b.confidence - a.confidence).slice(0, 6);
  for (const c of list) {
    if (!c.city && !c.addressLocality && !c.addressIncomplete) c.city = city;
    if (!c.address && addresses.length && list.length === 1) c.address = addresses[0];
  }
  return {
    isFood: foodScore(all, terms),
    // A home recipe or copycat post names a restaurant without being a visit to it.
    recipe: !tagIsVenue(location) && !hint && RECIPE_RE.test([caption, sharedText, pageText].join(' ')),
    places: list.map((c) => ({
      name: c.name,
      city: c.addressLocality?.city || (c.city ? c.city.name : ''),
      region: c.addressLocality?.region || (c.city ? c.city.region : ''),
      country: c.addressLocality?.country || (c.city ? c.city.country : ''),
      cityRef: c.city || null,
      address: c.address,
      dishes: [],
      cuisine: terms.cuisine,
      evidence: c.evidence,
      confidence: Math.round(c.confidence * 100) / 100,
      fromHandle: c.fromHandle, socialHandle:c.socialHandle, addressIncomplete:!!c.addressIncomplete,
    })),
    city,
    addresses,
    dishes: terms.dishes.slice(0, 8),
    cuisine: terms.cuisine,
    cuisineLabel: terms.cuisine ? cuisineById(terms.cuisine).label : '',
  };
}

function titleCase(s) {
  if (!s || s !== s.toUpperCase() || !/\p{Lu}{2}/u.test(s) || /^[A-Z]{2,5}$/.test(s)) return s;
  return s.toLowerCase().replace(/(^|[\s-])(\p{L})/gu, (m, a, c) => a + c.toUpperCase());
}
