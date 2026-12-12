// Fixes from the second emulator run: TikTok location tags, sign-in walls,
// recipe steps, "DC's ..." possessives, and local chains.
import test from 'node:test';
import assert from 'node:assert/strict';

const W = '../app/src/main/assets/www/js';
const { createStore } = await import(`${W}/store.js`);
const { createGeo } = await import(`${W}/engine/geo.js`);
const { createIngest } = await import(`${W}/engine/ingest.js`);
const { createAi } = await import(`${W}/engine/ai.js`);
const { analyzeText } = await import(`${W}/engine/extract.js`);
const { tiktokPoi, parseTikTokHtml, isWallText, fetchPostMeta } = await import(`${W}/engine/meta.js`);

const feat = (name, lat, lng, p = {}) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] },
  properties: { name, osm_type: 'N', osm_id: Math.round(Math.abs(lat * 1e5 + lng * 1e2)), osm_key: 'amenity', osm_value: 'fast_food', city: 'Washington', state: 'District of Columbia', countrycode: 'US', ...p } });
const BENS = [
  feat("Ben's Chili Bowl", 38.91696, -77.02874, { street: 'U Street Northwest', housenumber: '1213' }),
  feat("Ben's Chili Bowl", 38.9007, -77.0187, { street: 'Mount Vernon Place Northwest', housenumber: '801' }),
  feat("Ben's Chili Bowl", 38.9001, -76.9926, { street: 'H Street Northeast', housenumber: '1003' }),
];

function setup({ routes = {}, render = null } = {}) {
  let saved = '';
  const http = async (req) => {
    for (const [prefix, fn] of Object.entries(routes)) if (req.url.startsWith(prefix)) return fn(req);
    if (req.url.startsWith('https://photon.test/api/')) {
      const q = new URL(req.url).searchParams.get('q');
      if (/Ben/i.test(q)) return { ok: true, status: 200, url: req.url, body: JSON.stringify({ features: BENS }) };
      if (/Prepar/i.test(q)) return { ok: true, status: 200, url: req.url, body: JSON.stringify({ features: [feat("Children's Preparatory School", 40.8, -73.9, { osm_key: 'amenity', osm_value: 'school' })] }) };
      return { ok: true, status: 200, url: req.url, body: JSON.stringify({ features: [] }) };
    }
    return { ok: false, status: 404, url: req.url, body: '' };
  };
  const native = { available: false, http, loadData: () => saved, saveData: (s) => { saved = s; return true; }, haptic() {}, getSecret: () => '', releaseMedia() {},
    renderPage: render ? async (u, o) => render(u, o) : null };
  const store = createStore(native);
  store.load();
  store.setSetting('photonUrl', 'https://photon.test');
  const geo = createGeo({ http, settings: () => store.settings, spacingMs: 0 });
  const ai = createAi({ http, native, settings: () => store.settings, getKey: () => '' });
  const ingest = createIngest({ store, geo, ai, native, userLoc: () => null, hasAiKey: () => false });
  const idle = () => new Promise((resolve) => { const t = setInterval(() => { if (!ingest.busy) { clearInterval(t); resolve(); } }, 5); });
  return { store, ingest, idle };
}

test('TikTok location tag is read from the page data', () => {
  const html = '<script>{"itemStruct":{"desc":"This Was The WORST","poi":{"id":"221","name":"Ben\\u2019s Chili Bowl","address":"1213 U St NW, Washington, DC 20009","city":"Washington","type":1}}}</script>';
  assert.equal(tiktokPoi(html), 'Ben’s Chili Bowl, 1213 U St NW, Washington, DC 20009');
  assert.equal(parseTikTokHtml(html).location, 'Ben’s Chili Bowl, 1213 U St NW, Washington, DC 20009');
  assert.equal(tiktokPoi('{"poi":{"name":"Astro Doughnuts","city":"Washington","province":"DC"}}'), 'Astro Doughnuts, Washington, DC');
  assert.equal(tiktokPoi('{"desc":"no tag"}'), '');
});

test('a TikTok with no name in the caption pins from its location tag', async () => {
  const { store, ingest, idle } = setup({ routes: {
    'https://www.tiktok.com/oembed': () => ({ ok: true, status: 200, url: '', body: JSON.stringify({ title: 'This Was The WORST ‼️🤬 #ncfoodie #washingtondc #dmvfood', author_name: 'Mr. Chime Time' }) }),
    'https://www.tiktok.com/@': () => ({ ok: true, status: 200, url: '', body: '{"poi":{"name":"Ben\'s Chili Bowl","address":"1213 U St NW, Washington, DC 20009"}}' }),
  } });
  await ingest.handleShare({ text: 'https://www.tiktok.com/@mr.chimetime/video/7296235137312836895' });
  await idle();
  const s = store.db.sources[0];
  assert.match(s.location, /Ben's Chili Bowl/);
  assert.equal(s.status, 'pinned', JSON.stringify(s.review));
  assert.equal(store.db.places[0].address, '1213 U St NW, Washington, DC 20009');
  assert.equal(store.db.places[0].lat, 38.91696);
});

test('Ben\'s Chili Bowl with no branch named pins one branch and keeps the others', async () => {
  const { store, ingest, idle } = setup({ routes: {
    'https://www.tiktok.com/oembed': () => ({ ok: true, status: 200, url: '', body: JSON.stringify({ title: "Ben's Chili Bowl - Washington DC #hotdog #dcfoodie", author_name: 'Tony' }) }),
  } });
  await ingest.handleShare({ text: 'https://www.tiktok.com/@tonycufoodtravel/video/7510251536283405610' });
  await idle();
  const s = store.db.sources[0];
  assert.equal(s.status, 'pinned', JSON.stringify(s.review));
  const p = store.db.places[0];
  assert.match(p.address, /1213 U Street/);
  assert.equal(p.branches.length, 2);
});

test('sign-in walls are never treated as the caption', async () => {
  assert.ok(isWallText('Facebook - log in or sign up\nCreate an account or log into Facebook.'));
  assert.ok(isWallText("Sorry, this page isn't available.\nThe link you followed may be broken"));
  assert.ok(isWallText('See this post in the app by following iamnoaaa\nOpen Instagram'));
  assert.ok(!isWallText("Trying the half smoke at Ben's Chili Bowl"));
  const wall = async () => ({ url: 'x', ogTitle: 'Facebook - log in or sign up', ogDesc: 'Create an account or log into Facebook. Connect with friends, family and other people you know.', caption: '', text: 'Get Facebook for Android and browse faster.\nMobile number or email\nPassword', headings: [] });
  const meta = await fetchPostMeta(async (r) => ({ ok: true, status: 200, url: r.url, body: '<title>Facebook</title>' }), 'https://www.facebook.com/rerendc', 'facebook', { render: wall });
  assert.equal(meta.caption, '');
  assert.equal(meta.pageText, '');
  assert.ok(meta.notes.some((n) => /asked to sign in|did not share/.test(n)), JSON.stringify(meta.notes));
});

test('a walled Instagram or Facebook post asks for help instead of saying not food', async () => {
  const { store, ingest, idle } = setup({
    routes: { 'https://www.instagram.com/': () => ({ ok: true, status: 200, url: '', body: '<meta property="og:title" content="Instagram">' }) },
    render: async () => ({ url: 'x', ogTitle: 'Instagram', ogDesc: '', caption: '', text: "Sorry, this page isn't available.\nThe link you followed may be broken, or the page may have been removed.\nOpen Instagram", headings: [] }),
  });
  await ingest.handleShare({ text: 'https://www.instagram.com/p/BcJMfH7BlFi/' });
  await idle();
  const s = store.db.sources[0];
  assert.equal(s.status, 'review');
  assert.match(s.review[0].why, /Could not read/);
});

test('recipe steps are not restaurants; a copycat recipe asks once about the real place', async () => {
  const caption = "Copycat Ben’s Chili Bowl Half Smokes 🌭 Get my recipe below Ingredients For the Chili Sauce: • 2 lbs ground beef Instructions 1. Prepare the Chili Sauce 1. Heat oil in a large skillet over medium heat. 2. Add the chopped onion 2. Grill the Sausages 3. Remove from the griddle and set aside. #BensChiliBowl #DCFoodie";
  const a = analyzeText({ caption });
  assert.equal(a.recipe, true);
  assert.deepEqual(a.places.map((p) => p.name), ['Ben’s Chili Bowl']);
  const { store, ingest, idle } = setup({ routes: {
    'https://www.tiktok.com/oembed': () => ({ ok: true, status: 200, url: '', body: JSON.stringify({ title: caption, author_name: 'Uncle Dibbz' }) }),
  } });
  await ingest.handleShare({ text: 'https://www.tiktok.com/@uncledibbz/video/7460533553625910574' });
  await idle();
  const s = store.db.sources[0];
  assert.equal(s.status, 'review');
  assert.equal(s.review.length, 1);
  assert.match(s.review[0].why, /home recipe/);
  assert.ok(s.review[0].options.every((o) => /Ben/.test(o.name)), JSON.stringify(s.review[0].options));
  assert.equal(store.db.places.length, 0);
});

test('"DC\'s Iconic Half-Smoke" is a city owning a dish, not a restaurant', () => {
  const a = analyzeText({ caption: "Ben's Chili Bowl: DC's Iconic Half-Smoke or Overrated? #shorts" });
  assert.deepEqual(a.places.map((p) => p.name), ["Ben's Chili Bowl"]);
  assert.deepEqual(analyzeText({ caption: "America's Best Wings and NYC's Favorite Bagel" }).places, []);
  assert.deepEqual(analyzeText({ caption: "Dinner at Mama Lou's Kitchen" }).places.map((p) => p.name), ["Mama Lou's Kitchen"]);
});

test('a TikTok tagged at one branch pins that branch, next to an earlier guess', async () => {
  const { store, ingest, idle } = setup({ routes: {
    'https://www.tiktok.com/oembed': (r) => ({ ok: true, status: 200, url: '', body: JSON.stringify({ title: /bilal/.test(r.url) ? "Trying Half Smoke At Ben's Chili Bowl" : "Ben's Chili Bowl - Washington DC #hotdog", author_name: 'x' }) }),
    'https://www.tiktok.com/@tony': () => ({ ok: true, status: 200, url: '', body: '{"poi":{"name":"Ben\'s Chili Bowl","address":"1001 H St NE, Washington, DC 20002, USA"},"cover":"https:\\/\\/p16.tiktokcdn.com\\/c.jpeg"}' }),
  } });
  await ingest.handleShare({ text: 'https://www.tiktok.com/@bilal/video/7601262793374829844' });
  await idle();
  await ingest.handleShare({ text: 'https://www.tiktok.com/@tony/video/7510251536283405610' });
  await idle();
  const tony = store.db.sources.find((s) => /tony/.test(s.url));
  assert.equal(tony.status, 'pinned', JSON.stringify(tony.review));
  assert.equal(tony.thumbRemote, 'https://p16.tiktokcdn.com/c.jpeg');
  const h = store.db.places.find((p) => /1001 H St NE/.test(p.address));
  assert.ok(h, JSON.stringify(store.db.places.map((p) => p.address)));
  assert.equal(h.lat, 38.9001);
  assert.ok(!h.match.branchGuess);
  assert.deepEqual(h.sourceIds, [tony.id]);
  // A third, untagged video joins the sure pin, not the guess.
  await ingest.handleShare({ text: 'https://www.tiktok.com/@bilal/video/7601262793374829845' });
  await idle();
  assert.equal(store.db.places.find((p) => /1001 H St NE/.test(p.address)).sourceIds.length, 2);
});

test('a recipe tagged with a city is still a recipe; one tagged at a venue is a visit', () => {
  const caption = "Copycat Ben's Chili Bowl Half Smokes. Get my recipe below";
  assert.equal(analyzeText({ caption, location: 'Houston, Texas, United States' }).recipe, true);
  assert.equal(analyzeText({ caption, location: 'Texas' }).recipe, true);
  assert.equal(analyzeText({ caption: 'Best homemade-style pie at Grandma Kitchen', location: "Grandma's Kitchen, 12 Main St, Austin, TX" }).recipe, false);
});

test('a cover title card ("Bens Chili Bowl" over "Washington DC") names the restaurant', () => {
  const a = analyzeText({ caption: 'This Was The WORST ‼️🤬 #ncfoodie #washingtondc #dmvfood', ocr: 'Bens Chili Bowl\nWashington DC' });
  assert.deepEqual(a.places.map((p) => p.name), ['Bens Chili Bowl']);
  assert.equal(a.places[0].city, 'Washington');
  // Food words and filler over a city are not a name.
  assert.deepEqual(analyzeText({ caption: 'Best tacos', ocr: 'Must Try\nWashington DC\nHalf Smoke' }).places, []);
  assert.deepEqual(analyzeText({ caption: 'x', ocr: 'This Is A Must Have\n"DC" Half Smoke' }).places, []);
});

test('address-first: different map name does not require a confirmation', async () => {
  const { store, ingest, idle } = setup({ routes: {
    'https://photon.test/api/': () => ({ ok: true, status: 200, body: JSON.stringify({ features: [
      feat('Unrelated place', 38.9, -77.01, { street: 'Other Street', housenumber: '1213' }),
      feat('Address record', 38.91696, -77.02874, { street: 'U Street Northwest', housenumber: '1213', osm_key: 'place', osm_value: 'house' }),
    ] }) }),
  } });
  await ingest.handleShare({ text: "Restaurant: Ben's Chili Bowl\nAddress: 1213 U St NW, Washington, DC" });
  await idle();
  assert.equal(store.db.sources[0].status, 'pinned', JSON.stringify(store.db.sources[0].review));
  assert.equal(store.db.places[0].name, "Ben's Chili Bowl");
  assert.equal(store.db.places[0].lat, 38.91696);
});

test('known address is saved without confirmation even when geocoder is unavailable', async () => {
  const { store, ingest, idle } = setup({ routes: {
    'https://photon.test/api/': () => ({ ok: false, status: 503, body: '' }),
  } });
  await ingest.handleShare({ text: "Restaurant: Ben's Chili Bowl\nAddress: 1213 U St NW, Washington, DC" });
  await idle();
  assert.equal(store.db.sources[0].status, 'pinned');
  assert.equal(store.db.sources[0].review.length, 0);
  assert.equal(store.db.places[0].lat, null);
  assert.equal(store.db.places[0].match.by, 'address-pending');
  assert.match(store.db.places[0].address, /1213 U St NW/);
});

test('Petersburg bakery remains at its actual supplied address when provider returns Scotland',async()=>{
  const scotland=feat('The Buttery',55.7,-3.9,{city:'Crossford',state:'Scotland',countrycode:'GB',street:'Lanark Road',housenumber:'28',osm_value:'cafe'});
  const {store,ingest,idle}=setup({routes:{'https://photon.test/api/':()=>({ok:true,status:200,body:JSON.stringify({features:[scotland]})})}});
  await ingest.handleShare({text:'Restaurant: Buttery Baking House\nAddress: 28 W Old St, Petersburg, VA 23803'});
  await idle();
  const p=store.db.places[0];
  assert.equal(store.db.sources[0].status,'pinned');
  assert.equal(p.name,'Buttery Baking House');
  assert.equal(p.address,'28 W Old St, Petersburg, VA 23803');
  assert.equal(p.lat,null);
  assert.equal(p.match.by,'address-pending');
  assert.equal(p.country,'US');
});
test('previous Scotland mispin is repaired in place without deleting user history',async()=>{
  const {store,ingest,idle}=setup({routes:{'https://photon.test/api/':()=>({ok:true,status:200,body:'{"features":[]}'})}});
  const address='28 W Old St, Petersburg, VA 23803';
  const source=store.addSource({status:'pinned',analysis:{places:[{name:'Buttery Baking House',address}]}});
  const place=store.addPlace({name:'The Buttery',address:'Lanark Road, Crossford, Scotland, ML8 5NR',lat:55.7,lng:-3.9,city:'Crossford',region:'Scotland',country:'GB',notes:'Keep this note',rating:5,match:{guess:true,sourceAddress:address}});
  store.link(place.id,source.id,['French toast']);
  ingest.resumePending();await idle();
  const p=store.place(place.id);
  assert.equal(p.name,'Buttery Baking House');assert.equal(p.address,address);assert.equal(p.lat,null);assert.equal(p.notes,'Keep this note');assert.equal(p.rating,5);assert.equal(p.dishes[0].name,'French toast');assert.ok(p.sourceIds.includes(source.id));
});
