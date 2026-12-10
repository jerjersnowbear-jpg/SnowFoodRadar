// End-to-end: share -> resolve -> post details -> extract -> place search -> pin,
// with every network call answered by fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';

const W = '../app/src/main/assets/www/js';
const { createStore } = await import(`${W}/store.js`);
const { createGeo } = await import(`${W}/engine/geo.js`);
const { createIngest } = await import(`${W}/engine/ingest.js`);
const { createAi } = await import(`${W}/engine/ai.js`);

const feat = (name, lat, lng, p = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] },
  properties: { name, osm_type: 'N', osm_id: Math.round(Math.abs(lat * 1e5 + lng * 1e2)), osm_key: 'amenity', osm_value: 'restaurant', city: 'Houston', state: 'Texas', countrycode: 'US', ...p } });

const TT = '7311111111111111111';
function makeHttp(log) {
  return async (req) => {
    const u = req.url;
    log.push(u);
    const ok = (body, url = u) => ({ ok: true, status: 200, url, body: typeof body === 'string' ? body : JSON.stringify(body) });
    if (u.startsWith('https://vm.tiktok.com/ZMabc')) return ok('', `https://www.tiktok.com/@foodguy/video/${TT}?is_from_webapp=1`);
    if (u.startsWith('https://vm.tiktok.com/ZMdup')) return ok('', `https://www.tiktok.com/@foodguy/video/${TT}?lang=en`);
    if (u.startsWith('https://www.tiktok.com/oembed')) {
      if (u.includes(TT)) return ok({ title: 'Best birria tacos in Houston 🔥 📍 Tacos El Rey, 100 Main St, Houston, TX #houstonfood #birria', author_name: 'Food Guy', author_url: 'https://www.tiktok.com/@foodguy', thumbnail_url: 'https://cdn.example/c.jpg' });
      if (u.includes('7322222222222222222')) return ok({ title: 'Round two at Tacos El Rey, 100 Main St, Houston, TX, the consome is elite #houston', author_name: 'Taco Queen', author_url: 'https://www.tiktok.com/@tacoqueen' });
      if (u.includes('733333333333333333')) return ok({ title: "Joe's Pizza hits different 🍕 #nycfood", author_name: 'Slice Life' });
      return { ok: false, status: 404, url: u, body: '' };
    }
    if (u.startsWith('https://www.instagram.com/reel/CwALLED/embed')) return ok('<html><body>Log in to see</body></html>');
    if (u.startsWith('https://www.instagram.com/reel/CwALLED')) return ok('<meta property="og:title" content="Instagram"><meta property="og:description" content="Log in to see photos">');
    if (u.startsWith('https://maps.app.goo.gl/bens')) return ok('', "https://www.google.com/maps/place/Ben's+Chili+Bowl/@38.9172,-77.0293,17z/data=!4m6!3m5!8m2!3d38.91696!4d-77.02874");
    if (u.startsWith('https://photon.test/api/')) {
      const q = new URL(u).searchParams.get('q');
      if (/Tacos El Rey/i.test(q)) return ok({ features: [feat('Tacos El Rey', 29.7601, -95.3701, { osm_key: 'amenity', osm_value: 'fast_food', street: 'Main St', housenumber: '100', postcode: '77002' }), feat('El Rey Car Wash', 29.70, -95.30, { osm_key: 'shop', osm_value: 'car_repair' })] });
      if (/Joe/i.test(q)) return ok({ features: [feat("Joe's Pizza", 40.7306, -73.9895, { city: 'New York', state: 'New York' }), feat("Joe's Pizza", 40.7547, -73.9870, { city: 'New York', state: 'New York' })] });
      if (/Ben/i.test(q)) return ok({ features: [feat("Ben's Chili Bowl", 38.91695, -77.02875, { city: 'Washington', state: 'District of Columbia', street:'U Street NW',housenumber:'1213',postcode:'20009' })] });
      return ok({ features: [] });
    }
    if (u.startsWith('https://photon.test/reverse')) return ok({ features: [feat('', 38.9, -77.0, { street: 'U Street NW', housenumber: '1213', city: 'Washington', osm_key: 'place', osm_value: 'house' })] });
    return { ok: false, status: 0, url: u, error: 'unexpected ' + u };
  };
}

function setup() {
  let saved = '';
  const log = [];
  const http = makeHttp(log);
  const native = { available: false, http, loadData: () => saved, saveData: (s) => { saved = s; return true; }, haptic() {}, releaseMedia() {}, getSecret: () => '' };
  const store = createStore(native);
  store.load();
  store.setSetting('photonUrl', 'https://photon.test');
  const geo = createGeo({ http, settings: () => store.settings, spacingMs: 0 });
  const ai = createAi({ http, native, settings: () => store.settings, getKey: () => '' });
  const ingest = createIngest({ store, geo, ai, native, userLoc: () => null, hasAiKey: () => false });
  const idle = () => new Promise((resolve) => { const t = setInterval(() => { if (!ingest.busy) { clearInterval(t); resolve(); } }, 5); });
  return { store, ingest, idle, log, flushSaved: () => saved };
}

test('TikTok share link becomes a pin with dishes', async () => {
  const { store, ingest, idle } = setup();
  await ingest.handleShare({ text: "Check out Food Guy's video! https://vm.tiktok.com/ZMabc/ #food" });
  await idle();
  const s = store.db.sources[0];
  assert.equal(s.status, 'pinned', JSON.stringify({ review: s.review, notes: s.notes, error: s.error }));
  assert.equal(s.key, 'tiktok:' + TT);
  assert.equal(s.author, 'Food Guy');
  assert.equal(store.db.places.length, 1);
  const p = store.db.places[0];
  assert.equal(p.name, 'Tacos El Rey');
  assert.equal(p.emoji, '🌮');
  assert.ok(p.dishes.some((d) => /birria/i.test(d.name)));
  assert.deepEqual(p.sourceIds, [s.id]);
});

test('same video twice is one record; second video joins the same pin', async () => {
  const { store, ingest, idle } = setup();
  await ingest.handleShare({ text: 'https://vm.tiktok.com/ZMabc/' });
  await idle();
  await ingest.handleShare({ text: 'https://vm.tiktok.com/ZMdup/' });
  await idle();
  assert.equal(store.db.sources.length, 1, 'duplicate short link collapses into the existing record');
  const again = await ingest.handleShare({ text: `https://www.tiktok.com/@foodguy/video/${TT}` });
  assert.equal(again.created[0].duplicate, true);
  await ingest.handleShare({ text: 'https://www.tiktok.com/@tacoqueen/video/7322222222222222222' });
  await idle();
  assert.equal(store.db.places.length, 1);
  assert.equal(store.db.places[0].sourceIds.length, 2);
});

test('chain with two branches requires explicit user confirmation', async () => {
  const { store, ingest, idle } = setup();
  await ingest.handleShare({ text: 'https://www.tiktok.com/@slicelife/video/7333333333333333333' });
  await idle();
  const s = store.db.sources[0];
  assert.equal(s.status, 'review', JSON.stringify(s.review));
  assert.equal(store.db.places.length, 0);
  assert.ok(s.review[0].options.length >= 2);
  const selected=s.review[0].options[0];
  ingest.choose(s.id,0,selected);
  assert.equal(store.db.places.length,1);
  assert.equal(store.db.places[0].osm,selected.osm);
  await ingest.handleShare({ text: 'https://www.tiktok.com/@slicelife/video/7333333333333333334' });
  await idle();
  const second=store.db.sources.find(x=>x.id!==s.id);
  assert.equal(second.status,'review');
  assert.equal(store.db.places[0].sourceIds.length,1);
});

test('Instagram login wall keeps the link and asks for help', async () => {
  const { store, ingest, idle } = setup();
  await ingest.handleShare({ text: 'https://www.instagram.com/reel/CwALLED/?igsh=abc' });
  await idle();
  const s = store.db.sources[0];
  assert.equal(s.platform, 'instagram');
  assert.ok(['review', 'notfood'].includes(s.status));
  assert.ok(s.notes.some((n) => /Instagram/.test(n)));
  // User types a hint; candidates appear, then explicit confirmation pins.
  await ingest.retry(s.id, { hint: "Ben's Chili Bowl, DC" });
  await idle();
  assert.equal(store.source(s.id).status, 'review');
  const o=store.source(s.id).review[0].options.find(o=>/Ben/.test(o.name));assert.ok(o);ingest.choose(s.id,0,o);
  assert.equal(store.source(s.id).status, 'pinned');
  assert.equal(store.db.places[0].name, "Ben's Chili Bowl");
});

test('Google Maps share pins exact coordinates and can fix a review', async () => {
  const { store, ingest, idle } = setup();
  const r = await ingest.handleShare({ text: "Ben's Chili Bowl\n1213 U St NW, Washington, DC 20009\nhttps://maps.app.goo.gl/bens" });
  assert.equal(r.kind, 'map');
  assert.ok(r.ok);
  const p = store.place(r.placeId);
  assert.ok(Math.abs(p.lat - 38.91695) < 0.001);
  // Fix flow: a walled post + "find it in Google Maps".
  await ingest.handleShare({ text: 'https://www.instagram.com/reel/CwALLED/' });
  await idle();
  const s = store.db.sources.find((x) => x.platform === 'instagram');
  ingest.setMapFixTarget({ sourceId: s.id, reviewIndex: 0 });
  const fixed = await ingest.handleShare({ text: "Ben's Chili Bowl\n1213 U St NW, Washington, DC 20009\nhttps://maps.app.goo.gl/bens" });
  assert.ok(fixed.reviewReady);
  const draft=store.source(s.id).review[0].mapDraft;
  assert.ok(draft.precise);
  const saved=ingest.editReviewDetails(s.id,0,{name:"Ben's Chili Bowl",address:draft.address});
  assert.ok(saved.place);
  assert.equal(store.source(s.id).status, 'pinned');
  assert.equal(store.db.places.length, 1, 'joined the existing pin');
  assert.equal(store.db.places[0].sourceIds.length, 2);
});

test('bulk rescue imports many links, skipping duplicates', async () => {
  const { store, ingest, idle } = setup();
  const res = ingest.bulkImport(`https://www.tiktok.com/@a/video/${TT}\nhttps://www.tiktok.com/@a/video/${TT}?x=1\nhttps://www.tiktok.com/@b/video/7322222222222222222 and https://maps.app.goo.gl/bens`);
  assert.deepEqual(res, { added: 2, dupes: 1, total: 3 });
  await idle();
  assert.equal(store.db.places.length, 1);
  assert.equal(store.db.sources.filter((s) => s.status === 'pinned').length, 2);
});

test('data survives a reload', async () => {
  const { store, ingest, idle, flushSaved } = setup();
  await ingest.handleShare({ text: 'https://vm.tiktok.com/ZMabc/' });
  await idle();
  store.flush();
  const native2 = { loadData: () => flushSaved(), saveData: () => true };
  const store2 = createStore(native2);
  store2.load();
  assert.equal(store2.db.places[0].name, 'Tacos El Rey');
  assert.equal(store2.db.sources[0].status, 'pinned');
});

// ---------- AI (Gemini) paths ----------
function geminiReply(obj) {
  return JSON.stringify({ candidates: [{ content: { parts: [{ text: JSON.stringify(obj) }] } }] });
}

function setupAi({ geminiStatus = 200, gemini, nativeExtra = {} } = {}) {
  let saved = '';
  const calls = [];
  const base = makeHttp([]);
  const http = async (req) => {
    if (req.url.startsWith('https://generativelanguage.googleapis.com/')) {
      calls.push({ url: req.url, body: req.body ? JSON.parse(req.body) : null, key: req.headers['x-goog-api-key'] });
      if (geminiStatus !== 200) return { ok: false, status: geminiStatus, url: req.url, body: JSON.stringify({ error: { code: geminiStatus, message: 'Resource exhausted' } }) };
      return { ok: true, status: 200, url: req.url, body: geminiReply(gemini) };
    }
    if (req.url.startsWith('https://photon.test/api/')) {
      const q = new URL(req.url).searchParams.get('q');
      const f = (name, lat, lng) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: { name, osm_type: 'N', osm_id: Math.round(lat * 1e4), osm_key: 'amenity', osm_value: 'restaurant', city: 'Annapolis', state: 'Maryland', countrycode: 'US' } });
      if (/Harbor Crab/i.test(q)) return { ok: true, status: 200, url: req.url, body: JSON.stringify({ features: [f('Harbor Crab House', 38.9766, -76.4870)] }) };
      if (/Dock Street/i.test(q)) return { ok: true, status: 200, url: req.url, body: JSON.stringify({ features: [f('Dock Street Crabs', 38.9772, -76.4856)] }) };
    }
    if (req.url.startsWith('https://www.tiktok.com/oembed') && req.url.includes('7344444444444444444')) {
      return { ok: true, status: 200, url: req.url, body: JSON.stringify({ title: 'crab crawl part 2 🦀', author_name: 'Bay Eats', thumbnail_url: 'https://cdn.example/c3.jpg' }) };
    }
    if (req.url.startsWith('https://cdn.example/')) return { ok: true, status: 200, url: req.url, body: 'aGVsbG8=' };
    return base(req);
  };
  const native = { available: false, http, loadData: () => saved, saveData: (s) => { saved = s; return true; }, haptic() {}, releaseMedia() {}, getSecret: () => 'KEY123', ...nativeExtra };
  const store = createStore(native);
  store.load();
  store.setSetting('photonUrl', 'https://photon.test');
  const geo = createGeo({ http, settings: () => store.settings, spacingMs: 0 });
  const ai = createAi({ http, native, settings: () => store.settings, getKey: () => 'KEY123' });
  const ingest = createIngest({ store, geo, ai, native, userLoc: () => null, hasAiKey: () => true });
  const idle = () => new Promise((resolve) => { const t = setInterval(() => { if (!ingest.busy) { clearInterval(t); resolve(); } }, 5); });
  return { store, ingest, idle, calls };
}

test('AI reads a multi-restaurant post and proposes both for confirmation', { timeout: 20000 }, async () => {
  const { store, ingest, idle, calls } = setupAi({ gemini: { is_food: true, summary: 'Two crab spots', places: [
    { name: 'Harbor Crab House', city: 'Annapolis', region: 'MD', dishes: ['steamed crabs'], cuisine: 'Seafood', confidence: 0.9 },
    { name: 'Dock Street Crabs', city: 'Annapolis', region: 'MD', dishes: ['crab cakes'], cuisine: 'Seafood', confidence: 0.85 },
  ] } });
  await ingest.handleShare({ text: 'https://www.tiktok.com/@bayeats/video/7344444444444444444' });
  await idle();
  const s = store.db.sources[0];
  assert.equal(s.status, 'review', JSON.stringify(s.notes));
  assert.equal(s.analysis.by, 'ai');
  assert.equal(store.db.places.length, 0);
  assert.equal(s.review.length,2);
  for(let i=s.review.length-1;i>=0;i--){const r=s.review[i];const o=r.options.find(x=>x.name===r.want.name);assert.ok(o);ingest.choose(s.id,i,o);}
  assert.equal(store.db.places.length,2);
  assert.deepEqual(store.db.places.map((p) => p.emoji), ['🦀', '🦀']);
  assert.equal(calls[0].key, 'KEY123');
  assert.match(calls[0].body.contents[0].parts[0].text, /crab crawl part 2/);
  assert.equal(calls[0].body.generationConfig.responseMimeType, 'application/json');
  assert.equal(calls[0].body.generationConfig.temperature, undefined, 'no deprecated sampling params');
});

test('AI rate limit falls back to the free reader', { timeout: 20000 }, async () => {
  // Use an unstructured caption that still takes the optional AI path.
  // Explicit tagged addresses now deliberately skip AI to save time.
  const { store, ingest, idle, calls } = setupAi({ geminiStatus: 429 });
  await ingest.handleShare({ text: 'https://www.tiktok.com/@tacoqueen/video/7322222222222222222' });
  await idle();
  const s = store.db.sources[0];
  assert.equal(s.status, 'pinned');
  assert.equal(s.analysis.by, 'free');
  assert.ok(calls.length>0, 'rate-limited AI was actually called');
  assert.ok(s.notes.some((n) => /rate limit/i.test(n)));
});

test('shared video file goes to Gemini through the phone', { timeout: 20000 }, async () => {
  const uploads = [];
  const nativeExtra = {
    available: true,
    saveThumb: async () => ({ ok: true, url: 'https://appassets.androidplatform.net/local/thumbs/x.jpg' }),
    mediaThumb: async () => ({ ok: true, url: 'https://appassets.androidplatform.net/local/thumbs/m.jpg' }),
    ocrImage: async () => ({ ok: true, text: '' }),
    ocrMedia: async () => ({ ok: true, text: '' }),
    uploadMedia: async (req) => {
      uploads.push(req);
      const body = JSON.parse(req.prefix + 'QUJD' + req.suffix);
      assert.equal(body.contents[0].parts[1].inline_data.mime_type, 'video/mp4');
      return { ok: true, status: 200, body: geminiReply({ is_food: true, places: [{ name: 'Dock Street Crabs', city: 'Annapolis', region: 'MD', dishes: ['crab cakes'], confidence: 0.9 }] }) };
    },
  };
  const { store, ingest, idle } = setupAi({ nativeExtra, gemini: {} });
  await ingest.handleShare({ media: [{ token: '123e4567-e89b-12d3-a456-426614174000', mime: 'video/mp4', name: 'crab.mp4', size: 1000 }] });
  await idle();
  const s = store.db.sources[0];
  assert.equal(uploads.length, 1);
  assert.equal(s.status, 'review', JSON.stringify(s.notes));
  assert.equal(store.db.places.length,0);
  assert.ok(s.review.some(r=>r.options.some(o=>o.name==='Dock Street Crabs')));
  assert.equal(s.thumb, 'https://appassets.androidplatform.net/local/thumbs/m.jpg');
});
