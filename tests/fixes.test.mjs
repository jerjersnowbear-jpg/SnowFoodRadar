// 0.5.1 fixes: recipes, Instagram location tags, browser-rendered captions,
// Facebook embeds, captured pages, and video + already-saved link.
import test from 'node:test';
import assert from 'node:assert/strict';

const W = '../app/src/main/assets/www/js';
const { createStore } = await import(`${W}/store.js`);
const { createGeo } = await import(`${W}/engine/geo.js`);
const { createIngest } = await import(`${W}/engine/ingest.js`);
const { createAi } = await import(`${W}/engine/ai.js`);
const { analyzeText } = await import(`${W}/engine/extract.js`);
const { instagramLocation, cleanPageText, parseInstagramEmbed } = await import(`${W}/engine/meta.js`);

const feat = (name, lat, lng, p = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] },
  properties: { name, osm_type: 'N', osm_id: Math.round(Math.abs(lat * 1e5 + lng * 1e2)), osm_key: 'amenity', osm_value: 'fast_food', city: 'Washington', state: 'District of Columbia', countrycode: 'US', ...p } });

function setup({ routes = {}, render = null, available = false, extra = {} } = {}) {
  let saved = '';
  const calls = { render: [], http: [], released: [] };
  const http = async (req) => {
    calls.http.push(req.url);
    for (const [prefix, fn] of Object.entries(routes)) if (req.url.startsWith(prefix)) return fn(req);
    if (req.url.startsWith('https://photon.test/api/')) {
      const q = new URL(req.url).searchParams.get('q');
      if (/Ben/i.test(q)) return { ok: true, status: 200, url: req.url, body: JSON.stringify({ features: [feat("Ben's Chili Bowl", 38.91696, -77.02874, {street:'U Street Northwest',housenumber:'1213',postcode:'20009'})] }) };
      if (/Astro/i.test(q)) return { ok: true, status: 200, url: req.url, body: JSON.stringify({ features: [feat('Astro Doughnuts & Fried Chicken', 38.8968, -77.0466, { osm_key: 'shop', osm_value: 'bakery' })] }) };
      return { ok: true, status: 200, url: req.url, body: JSON.stringify({ features: [] }) };
    }
    return { ok: false, status: 404, url: req.url, body: '' };
  };
  const native = {
    available, http, loadData: () => saved, saveData: (s) => { saved = s; return true; }, haptic() {}, getSecret: () => '',
    releaseMedia: (t) => calls.released.push(t),
    renderPage: render ? async (u, o) => { calls.render.push(u); return render(u, o); } : null,
    ocrImage: async () => ({ ok: true, text: '' }), ocrMedia: async () => ({ ok: true, text: 'BEN\'S CHILI BOWL' }),
    saveThumb: async () => ({ ok: false }), mediaThumb: async () => ({ ok: false }),
    ...extra,
  };
  const store = createStore(native);
  store.load();
  store.setSetting('photonUrl', 'https://photon.test');
  const geo = createGeo({ http, settings: () => store.settings, spacingMs: 0 });
  const ai = createAi({ http, native, settings: () => store.settings, getKey: () => '' });
  const ingest = createIngest({ store, geo, ai, native, userLoc: () => null, hasAiKey: () => false });
  const idle = () => new Promise((resolve) => { const t = setInterval(() => { if (!ingest.busy) { clearInterval(t); resolve(); } }, 5); });
  return { store, ingest, idle, calls };
}

const tiktok = (title) => ({ 'https://www.tiktok.com/oembed': () => ({ ok: true, status: 200, url: '', body: JSON.stringify({ title, author_name: 'Creator' }) }) });

test('copycat recipe is not auto-pinned', async () => {
  const r = analyzeText({ caption: "Copycat Ben's Chili Bowl Half Smokes 🌭 You need this for game day. Get my recipe below" });
  assert.equal(r.recipe, true);
  const { store, ingest, idle } = setup({ routes: tiktok("Copycat Ben's Chili Bowl Half Smokes 🌭 You need this for game day. Get my recipe below ⬇") });
  await ingest.handleShare({ text: 'https://www.tiktok.com/@uncledibbz/video/7460533553625910574' });
  await idle();
  const s = store.db.sources[0];
  assert.equal(s.status, 'review');
  assert.equal(store.db.places.length, 0);
  assert.match(s.review[0].why, /recipe/);
  assert.ok(s.review[0].options.length >= 1, 'still offers the restaurant if you want it');
});

test('a real visit with a unique complete address still pins', async () => {
  const { store, ingest, idle } = setup({ routes: tiktok('Trying Half Smoke in Washington DC At Ben’s Chili Bowl\nAddress: 1213 U St NW, Washington, DC 20009') });
  await ingest.handleShare({ text: 'https://www.tiktok.com/@bilaldawson/video/7601262793374829844' });
  await idle();
  assert.equal(store.db.sources[0].status, 'pinned', JSON.stringify(store.db.sources[0].review));
  assert.equal(store.db.places[0].name, "Ben's Chili Bowl");
  assert.ok(store.db.places[0].dishes.some((d) => /half smoke/i.test(d.name)));
});

test('Instagram location tag is read from page data', () => {
  assert.equal(instagramLocation('..."location":{"id":"123","has_public_page":true,"name":"Astro Doughnuts \\u0026 Fried Chicken","slug":"astro"}...'), 'Astro Doughnuts & Fried Chicken');
  const r = analyzeText({ caption: 'so good omg', location: 'Astro Doughnuts & Fried Chicken' });
  assert.equal(r.places[0].name, 'Astro Doughnuts & Fried Chicken');
  assert.ok(r.places[0].confidence >= 0.9);
  const cityTag = analyzeText({ caption: 'tacos!', location: 'Washington, D.C.' });
  assert.equal(cityTag.places.length, 0);
  assert.equal(parseInstagramEmbed('"location":{"name":"Ben\'s Chili Bowl"}').location, "Ben's Chili Bowl");
});

test('Instagram caption hidden from plain fetch is read by the browser view', async () => {
  const { store, ingest, idle, calls } = setup({
    available: true,
    routes: { 'https://www.instagram.com/': () => ({ ok: true, status: 200, url: '', body: '<meta property="og:title" content="Instagram">' }) },
    render: async (u) => (u.includes('/embed/captioned/')
      ? { ok: true, caption: 'Late night run 🍩 Astro Doughnuts DC never misses', author: 'dcnomster', location: '' }
      : { ok: false }),
  });
  await ingest.handleShare({ text: 'https://www.instagram.com/p/BbuvUAFF4b5/?hl=en' });
  await idle();
  const s = store.db.sources[0];
  assert.equal(calls.render.length, 1);
  assert.match(s.caption, /Astro Doughnuts/);
  assert.equal(s.status, 'review', JSON.stringify({ notes: s.notes, review: s.review }));
  assert.equal(store.db.places.length, 0);
  assert.ok(s.review.some(r=>r.options.some(o=>o.name==='Astro Doughnuts & Fried Chicken')));
});

test('Facebook post text comes from the public embed', async () => {
  const { store, ingest, idle, calls } = setup({
    available: true,
    routes: { 'https://www.facebook.com/': () => ({ ok: true, status: 200, url: '', body: '<title>Log in to Facebook</title><meta property="og:title" content="Log in or sign up to view">' }) },
    render: async (u) => (u.includes('/plugins/video.php')
      ? { ok: true, caption: '', text: "Log in\nHalf smoke heaven at Ben's Chili Bowl on U Street 🌭 #dcfood\nWatch on Facebook\n12 likes" }
      : { ok: false }),
  });
  await ingest.handleShare({ text: 'https://www.facebook.com/reel/1234567890123' });
  await idle();
  const s = store.db.sources[0];
  assert.ok(calls.render[0].includes('show_text=true'));
  assert.match(s.caption, /Half smoke heaven/);
  assert.doesNotMatch(s.caption, /Watch on Facebook|likes/);
  assert.equal(s.status, 'review', JSON.stringify(s.notes));
  assert.ok(s.review.some(r=>r.options.some(o=>/Ben/.test(o.name))));
});

test('a page captured in the viewer re-runs the search', async () => {
  const { store, ingest, idle } = setup({ routes: { 'https://www.instagram.com/': () => ({ ok: true, status: 200, url: '', body: '' }) } });
  await ingest.handleShare({ text: 'https://www.instagram.com/reel/CwHIDDEN1/' });
  await idle();
  const s = store.db.sources[0];
  assert.notEqual(s.status, 'pinned');
  await ingest.retry(s.id, { caption: 'the half smoke here is elite', pageText: '', location: "Ben's Chili Bowl" });
  await idle();
  assert.equal(store.source(s.id).status, 'review');
  const review=store.source(s.id).review[0];
  const option=review.options.find(o=>o.name==="Ben's Chili Bowl");assert.ok(option);
  ingest.choose(s.id,0,option);
  assert.equal(store.source(s.id).status, 'pinned');
  assert.equal(store.db.places[0].name, "Ben's Chili Bowl");
});

test('video shared with an already-saved link gets read and released', async () => {
  const { store, ingest, idle, calls } = setup({ available: true, routes: tiktok('so good 🔥') });
  await ingest.handleShare({ text: 'https://www.tiktok.com/@a/video/7399999999999999999' });
  await idle();
  const s = store.db.sources[0];
  assert.notEqual(s.status, 'pinned');
  const token = '123e4567-e89b-12d3-a456-426614174999';
  const r = await ingest.handleShare({ text: 'https://www.tiktok.com/@a/video/7399999999999999999', media: [{ token, mime: 'video/mp4' }] });
  assert.equal(r.created[0].duplicate, true);
  await idle();
  assert.deepEqual(calls.released, [token]);
  assert.equal(store.source(s.id).status, 'review', 'sign text identifies a candidate, not a verified branch');
  assert.ok(store.source(s.id).review.some(r=>r.options.some(o=>/Ben/.test(o.name))));
});

test('page text cleanup drops buttons and menus', () => {
  const t = cleanPageText('Log in\nSign up\nBest crab cakes in Bmore 🦀\nLike\nReply\n1,204 likes\nBest crab cakes in Bmore 🦀\nMore posts from tastyeats\nOther restaurant spam');
  assert.equal(t, 'Best crab cakes in Bmore 🦀');
});

test('numbered top-N lists give every place', () => {
  const r = analyzeText({ caption: 'Top 3 crab spots in Annapolis 🦀 1. Harbor Crab House 2. Dock Street Crabs' });
  assert.deepEqual(r.places.map((p) => p.name), ['Harbor Crab House', 'Dock Street Crabs']);
  assert.equal(r.places[0].city, 'Annapolis');
});

test('Title Case titles and possessive names', () => {
  const a = analyzeText({ caption: 'Trying Half Smoke in Washington DC At Ben’s Chili Bowl' });
  assert.equal(a.places[0].name, 'Ben’s Chili Bowl');
  assert.equal(a.places[0].city, 'Washington');
  const b = analyzeText({ ocr: "BEN'S CHILI BOWL\nSINCE 1958" });
  assert.equal(b.places[0].name, "Ben's Chili Bowl");
});

test('street name alone cannot authorize a chain branch pin', async () => {
  const { scoreCandidate, featureToPlace, decide } = await import(`${W}/engine/match.js`);
  const { lookupCity } = await import(`${W}/data/cities.js`);
  const F = (lat, street, hn) => featureToPlace({ geometry: { coordinates: [-77.02, lat] }, properties: { name: "Ben's Chili Bowl", osm_type: 'N', osm_id: Math.round(lat * 1e5), osm_key: 'amenity', osm_value: 'fast_food', city: 'Washington', countrycode: 'US', street, housenumber: hn } });
  const opts = [F(38.873, 'N Street Southeast', '1500'), F(38.917, 'U Street Northwest', '1213')];
  const run = (text) => decide(opts.map((p) => ({ place: p, ...scoreCandidate({ name: "Ben's Chili Bowl" }, p, { cityRef: lookupCity('DC'), text }) })));
  const named = run("Half smoke at Ben's Chili Bowl on U Street");
  assert.equal(named.auto, false);
  assert.ok(named.list.some(x=>/U Street/.test(x.place.street)));
  const guess = run("Ben's Chili Bowl half smoke");
  assert.equal(guess.auto, false, 'no street named: requires confirmation');
  assert.equal(named.branchGuess, undefined, 'a named street is not a guess');
});

test('TikTok page data gives the caption when the preview is empty', async () => {
  const { parseTikTokHtml, parseTikTokText } = await import(`${W}/engine/meta.js`);
  assert.equal(parseTikTokHtml('{"itemStruct":{"desc":"Trying Half Smoke At Ben\\u2019s Chili Bowl #dc","author":{"nickname":"Bilal"}}}').caption, 'Trying Half Smoke At Ben’s Chili Bowl #dc');
  assert.equal(parseTikTokText({ ogDesc: '54.3K Likes, 420 Comments. TikTok video from Bilal Dawson (@bilaldawson): "Trying Half Smoke At Ben’s Chili Bowl". Half Smoke original sound' }), 'Trying Half Smoke At Ben’s Chili Bowl');
  const { store, ingest, idle } = setup({ routes: {
    'https://www.tiktok.com/oembed': () => ({ ok: true, status: 200, url: '', body: '{"code":400,"status_msg":"Something went wrong"}' }),
    'https://www.tiktok.com/@': () => ({ ok: true, status: 200, url: '', body: '<script>{"itemStruct":{"desc":"Trying Half Smoke in Washington DC At Ben\\u2019s Chili Bowl"}}</script>' }),
  } });
  await ingest.handleShare({ text: 'https://www.tiktok.com/@bilaldawson/video/7601262793374829844' });
  await idle();
  const s = store.db.sources[0];
  assert.match(s.caption, /Chili Bowl/);
  assert.equal(s.status, 'review', JSON.stringify(s.notes));
  assert.ok(s.review.some(r=>r.options.some(o=>/Ben/.test(o.name))));
  assert.ok(s.notes.some((n) => /no caption \(Something went wrong\)/.test(n)));
});

test('an unreadable post asks for help instead of saying not food', async () => {
  const { store, ingest, idle } = setup({ routes: { 'https://www.instagram.com/': () => ({ ok: true, status: 200, url: '', body: '' }) } });
  await ingest.handleShare({ text: 'https://www.instagram.com/reel/CwNOTHING/' });
  await idle();
  const s = store.db.sources[0];
  assert.equal(s.status, 'review');
  assert.match(s.review[0].why, /Could not read/);
});
