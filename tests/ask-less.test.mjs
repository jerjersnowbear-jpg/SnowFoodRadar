// "Ask me less" (default on): pin the most likely match and keep the runners-up
// for a one-tap Change, instead of stopping to ask. Careful mode still asks.
import test from 'node:test';
import assert from 'node:assert/strict';

const W = '../app/src/main/assets/www/js';
const { decide, decideRelaxed } = await import(`${W}/engine/match.js`);
const { createStore } = await import(`${W}/store.js`);
const { createGeo } = await import(`${W}/engine/geo.js`);
const { createIngest } = await import(`${W}/engine/ingest.js`);
const { createAi } = await import(`${W}/engine/ai.js`);

const DC = { lat: 38.9072, lng: -77.0369 };
const opt = (name, lat, lng, { score = 0.8, sim = 0.9, food = true, osm } = {}) =>
  ({ place: { name, lat, lng, isFood: food, osm: osm || `N${Math.round(lat * 1000)}${Math.round(lng * 1000)}`, kind: food ? 'amenity:restaurant' : 'shop:yes' }, score, raw: score, sim, reasons: ['name matches'] });

test('two equally good matches far apart: careful asks, ask-less pins the one nearest you and keeps the other', () => {
  // Richmond and Silver Spring: same name, about 160 km apart (too far to be one local chain).
  const scored = [opt('Golden Wok', 37.54, -77.43, { score: 0.83 }), opt('Golden Wok', 38.99, -77.03, { score: 0.81 })];
  assert.equal(decide(scored).auto, false);
  const d = decideRelaxed(scored, DC);
  assert.equal(d.auto, true);
  assert.equal(d.guess, true);
  assert.equal(d.best.place.lat, 38.99, 'nearest to the user area wins the tie');
  assert.equal(d.branches.length, 1, 'runner-up kept for one-tap Change');
});

test('a low-confidence but plausible match is pinned as a best guess', () => {
  const scored = [opt('Mama Chuy', 38.92, -77.04, { score: 0.6, sim: 0.7 })];
  assert.equal(decide(scored).auto, false);
  const d = decideRelaxed(scored, DC);
  assert.equal(d.auto, true);
  assert.match(d.why, /best guess/);
});

test('a strong name match that the map does not tag as food is still pinned', () => {
  const d = decideRelaxed([opt("Ben's Chili Bowl", 38.917, -77.029, { food: false, sim: 0.95 })], DC);
  assert.equal(d.auto, true);
});

test('it still asks when nothing returned looks like the restaurant', () => {
  const scored = [opt('Bank of America', 38.9, -77.0, { score: 0.4, sim: 0.2, food: false }), opt('Joe Pizza', 38.9, -77.01, { score: 0.45, sim: 0.4 })];
  assert.equal(decideRelaxed(scored, DC).auto, false);
});

test('a clear match is unchanged (no "best guess" label)', () => {
  const d = decideRelaxed([opt('Astro Doughnuts', 38.8968, -77.0466, { score: 0.92, sim: 0.97 })], DC);
  assert.equal(d.auto, true);
  assert.equal(d.guess, undefined);
});

// ---- end to end: a typed partial address with no city ----
const addrFeat = (lat, lng, city, state) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] },
  properties: { name: '1213', housenumber: '1213', street: 'U Street Northwest', osm_type: 'N', osm_id: Math.round(Math.abs(lat * 1e5)), osm_key: 'place', osm_value: 'house', city, state, countrycode: 'US' } });

function setup({ askLess, userLoc, only = null, mode = null }) {
  let saved = '';
  const http = async (req) => {
    if (req.url.startsWith('https://photon.test/api/')) {
      const q = new URL(req.url).searchParams.get('q');
      const all = [addrFeat(38.5816, -121.4944, 'Sacramento', 'California'), addrFeat(38.91696, -77.02874, 'Washington', 'District of Columbia')];
      if (/1213 U St/i.test(q)) return { ok: true, status: 200, url: req.url, body: JSON.stringify({ features: only ? all.filter((f) => f.properties.city === only) : all }) };
      return { ok: true, status: 200, url: req.url, body: JSON.stringify({ features: [] }) };
    }
    return { ok: false, status: 404, url: req.url, body: '' };
  };
  const native = { available: false, http, loadData: () => saved, saveData: (s) => { saved = s; return true; }, haptic() {}, getSecret: () => '', releaseMedia() {}, renderPage: null,
    ocrImage: async () => ({ ok: true, text: '' }), ocrMedia: async () => ({ ok: true, text: '' }), saveThumb: async () => ({ ok: false }), mediaThumb: async () => ({ ok: false }) };
  const store = createStore(native);
  store.load();
  store.setSetting('photonUrl', 'https://photon.test');
  store.setSetting('askLess', askLess);
  if(mode) store.setSetting('matchMode',mode);
  const geo = createGeo({ http, settings: () => store.settings, spacingMs: 0 });
  const ai = createAi({ http, native, settings: () => store.settings, getKey: () => '' });
  const ingest = createIngest({ store, geo, ai, native, userLoc: () => userLoc, hasAiKey: () => false });
  const idle = () => new Promise((resolve) => { const t = setInterval(() => { if (!ingest.busy) { clearInterval(t); resolve(); } }, 5); });
  return { store, ingest, idle };
}

test('typing "1213 U St NW" pins the one near you without asking', async () => {
  const { store, ingest, idle } = setup({ askLess: true, userLoc: DC });
  await ingest.handleShare({ text: '1213 U St NW' });
  await idle();
  const s = store.db.sources[0];
  assert.equal(s.status, 'pinned');
  const p = store.db.places[0];
  assert.ok(Math.abs(p.lat - 38.91696) < 1e-4 && Math.abs(p.lng + 77.02874) < 1e-4, 'the DC one, not Sacramento');
  assert.equal(p.match.guess, true, 'marked as a best guess');
});

test('balanced mode asks about an ambiguous partial address', async () => {
  const { store, ingest, idle } = setup({ askLess: false, userLoc: DC });
  await ingest.handleShare({ text: '1213 U St NW' });
  await idle();
  assert.equal(store.db.places.length,0);
  assert.equal(store.db.sources[0].status,'review');
  assert.ok(store.db.sources[0].review[0].options.some(o=>o.address&&o.lat===null));
});
test('verify mode holds even an exact geocoded address until the user approves', async()=>{
  const {store,ingest,idle}=setup({askLess:true,userLoc:DC,only:'Washington',mode:'verify'});
  await ingest.handleShare({text:'1213 U St NW'});
  await idle();
  const src=store.db.sources[0];
  assert.equal(src.status,'review');
  assert.equal(store.db.places.length,0);
  assert.equal(src.review[0].options.length,1);
  const p=ingest.choose(src.id,0,src.review[0].options[0]);
  assert.ok(p.lat!==null);
  assert.equal(src.status,'pinned');
});

test('a travel video with a unique address far from you still finds it', async () => {
  const { store, ingest, idle } = setup({ askLess: true, userLoc: DC, only: 'Sacramento' });
  await ingest.handleShare({ text: '1213 U St NW' });
  await idle();
  const p = store.db.places[0];
  assert.ok(Math.abs(p.lat - 38.5816) < 1e-4, 'found the only match, in Sacramento');
  assert.equal(store.db.sources[0].status, 'pinned');
});

test('ask-less is on by default', () => {
  const store = createStore({ loadData: () => '', saveData: () => true });
  store.load();
  assert.equal(store.settings.askLess, true);
});
