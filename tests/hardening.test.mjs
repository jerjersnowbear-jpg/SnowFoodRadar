// 1.0.0 hardening: escaped IDs, checked backups, no eval, CSP, rough-area place
// search, formula-safe CSV and version strings that stay in step.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const WWW = join(ROOT, 'app/src/main/assets/www');
const W = '../app/src/main/assets/www/js';
const { createStore } = await import(`${W}/store.js`);
const { createGeo } = await import(`${W}/engine/geo.js`);
const { APP_UA } = await import(`${W}/engine/meta.js`);
const { parseBackup, sanitizeBackup, backupJson, csv, kml } = await import(`${W}/ui/exports.js`);
const { loadSamples } = await import(`${W}/ui/sample.js`);
const { esc } = await import(`${W}/ui/dom.js`);

function memoryStore() {
  let saved = '';
  const native = { available: false, loadData: () => saved, saveData: (s) => { saved = s; return true; } };
  const store = createStore(native);
  store.load();
  return store;
}

function jsFiles(dir) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...jsFiles(p));
    else if (p.endsWith('.js')) out.push(p);
  }
  return out;
}

const EVIL = '"><img src=x onerror="SnowNative.getSecret(\'gemini\')">';

test('a tampered backup cannot carry markup in IDs, links, statuses or settings', () => {
  const file = JSON.stringify({
    settings: { photonUrl: 'https://evil.example', placeSearch: 'photon' },
    lists: [{ id: 'l-ok', name: 'Fine', emoji: '⭐' }, { id: EVIL, name: 'Bad' }],
    places: [
      { id: 'p-good1', name: 'Good <b>Spot</b>', lat: '38.9', lng: -77.03, status: 'been', cuisine: 'pizza', lists: ['l-ok', EVIL], sourceIds: ['s-good1'], dishes: [{ name: 'Slice', tried: 'yes' }], rating: 5 },
      { id: EVIL, name: 'Injected', lat: 1, lng: 1 },
      { id: 'p-weird', name: 'Weird', lat: 200, lng: 10, status: '<script>', cuisine: 'not-a-cuisine', rating: 99, verdict: 'x' },
    ],
    sources: [
      { id: 's-good1', url: 'https://www.tiktok.com/@a/video/1234567890', status: 'pinned', placeIds: ['p-good1'], thumb: 'https://cdn.example/a.jpg', platform: 'tiktok' },
      { id: 's-bad1', url: 'javascript:alert(1)', thumb: 'http://plain.example/x.jpg', status: 'working', platform: '__proto__', mediaToken: 'tok' },
      { id: EVIL, url: 'https://x.example' },
    ],
  });
  const b = parseBackup(file);
  assert.equal(b.settings, undefined, 'settings are never restored from a file');
  assert.deepEqual(b.places.map((p) => p.id), ['p-good1', 'p-weird']);
  assert.deepEqual(b.sources.map((s) => s.id), ['s-good1', 's-bad1']);
  assert.deepEqual(b.lists.map((l) => l.id), ['l-ok']);
  const good = b.places[0];
  assert.equal(good.lat, 38.9);
  assert.deepEqual(good.lists, ['l-ok']);
  assert.equal(good.dishes[0].tried, false);
  const weird = b.places[1];
  assert.equal(weird.lat, null);
  assert.equal(weird.lng, null);
  assert.equal(weird.status, 'want');
  assert.equal(weird.cuisine, null);
  assert.equal(weird.rating, null);
  assert.equal(weird.verdict, null);
  const bad = b.sources[1];
  assert.equal(bad.url, '');
  assert.equal(bad.thumb, '');
  assert.equal(bad.platform, 'web');
  assert.equal(bad.status, 'queued');
  assert.equal(bad.mediaToken, null);
});

test('not a backup is refused', () => {
  assert.throws(() => parseBackup('nope'), /not a SnowFood Radar backup/);
  assert.throws(() => parseBackup('{"places":1}'), /not a SnowFood Radar backup/);
});

test('a real backup survives the check unchanged in substance', () => {
  const store = memoryStore();
  loadSamples(store);
  const before = store.db;
  const after = parseBackup(backupJson(before, { version: '1.0.0' }));
  assert.equal(after.places.length, before.places.length);
  assert.equal(after.sources.length, before.sources.length);
  assert.deepEqual(after.places.map((p) => [p.id, p.name, p.lat, p.lng, p.status, p.cuisine]), before.places.map((p) => [p.id, p.name, p.lat, p.lng, p.status, p.cuisine]));
  assert.deepEqual(after.places.map((p) => p.sourceIds), before.places.map((p) => p.sourceIds));
  assert.deepEqual(after.lists.map((l) => l.id), before.lists.map((l) => l.id));
});

test('restoring a backup keeps this phone\'s settings', () => {
  const store = memoryStore();
  store.setSetting('units', 'km');
  store.setSetting('photonUrl', '');
  store.replaceAll(sanitizeBackup({ places: [], sources: [], lists: [] }));
  assert.equal(store.settings.units, 'km');
  assert.equal(store.settings.photonUrl, '');
});

test('merging a backup brings over lists the phone does not have', () => {
  const store = memoryStore();
  const added = store.mergeBackup(sanitizeBackup({ places: [{ id: 'p-m1', name: 'M', lat: 1, lng: 1, lists: ['l-new'] }], sources: [], lists: [{ id: 'l-new', name: 'New list', emoji: '🍜' }] }));
  assert.equal(added, 1);
  assert.ok(store.db.lists.some((l) => l.id === 'l-new'));
});

test('every data-id / data-v value in the interface is escaped', () => {
  const offenders = [];
  for (const f of jsFiles(join(WWW, 'js'))) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/data-(?:id|v|lat|lng|url|q)="\$\{([^}]*)\}"/g)) {
      if (!m[1].trim().startsWith('esc(')) offenders.push(`${f.replace(ROOT + '/', '')}: ${m[0]}`);
    }
  }
  // Values that come only from constants in the code are fine.
  const allowed = [/data-v="\$\{(r|c|m|v|n)\}"/];
  const real = offenders.filter((o) => !allowed.some((re) => re.test(o)));
  assert.deepEqual(real, []);
  assert.equal(esc(EVIL).includes('"'), false);
});

test('the page never evals strings', () => {
  for (const f of jsFiles(join(WWW, 'js'))) {
    const src = readFileSync(f, 'utf8');
    assert.ok(!/\beval\s*\(/.test(src) && !/new Function\s*\(/.test(src), `${f} uses eval`);
  }
});

test('index.html has a strict Content-Security-Policy', () => {
  const html = readFileSync(join(WWW, 'index.html'), 'utf8');
  const m = html.match(/http-equiv="Content-Security-Policy" content="([^"]+)"/);
  assert.ok(m, 'CSP meta tag present');
  const csp = Object.fromEntries(m[1].split(';').map((d) => d.trim().split(/\s+/)).filter((d) => d[0]).map(([k, ...v]) => [k, v]));
  assert.deepEqual(csp['script-src'], ["'self'"]);
  assert.ok(!m[1].includes('unsafe-eval'));
  assert.deepEqual(csp['object-src'], ["'none'"]);
  assert.ok(csp['connect-src'].includes('https://tiles.openfreemap.org'));
  assert.ok(csp['worker-src'].includes('blob:'), 'MapLibre workers');
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>/i.test(html), 'no inline scripts');
});

test('place search gets a rough area by default and exact coordinates only when asked', async () => {
  const urls = [];
  const http = async (req) => { urls.push(req.url); return { ok: true, status: 200, body: '{"features":[]}' }; };
  const geo = createGeo({ http, settings: () => ({ placeSearch: 'photon', photonUrl: '' }), spacingMs: 0 });
  await geo.search('tacos', { lat: 38.897676, lng: -77.036530 });
  await geo.search('tacos here', { lat: 38.897676, lng: -77.036530, precise: true });
  await geo.findRestaurant({ name: 'Taco Spot', confidence: 0.8 }, { userLoc: { lat: 38.897676, lng: -77.036530 } });
  assert.match(urls[0], /lat=38\.90&lon=-77\.04/);
  assert.match(urls[1], /lat=38\.8977&lon=-77\.0365/);
  for (const u of urls.slice(2)) assert.ok(!/38\.89\d\d/.test(u), `user position leaked: ${u}`);
});

test('spreadsheet export neutralizes formulas but keeps numbers', () => {
  const db = { places: [{ id: 'p-1', name: '=HYPERLINK("http://x","click")', status: 'want', address: '+1 Main', city: '@home', lat: 38.9, lng: -77.03, dishes: [], sourceIds: [], notes: '-note' }], sources: [] };
  const out = csv(db).split('\n')[1];
  assert.ok(out.startsWith('"\'=HYPERLINK'));
  assert.ok(out.includes("'+1 Main"));
  assert.ok(out.includes("'@home"));
  assert.ok(out.includes(',-77.03,'), 'negative longitude stays a number');
});

test('map export only writes known styles and numeric coordinates', () => {
  const db = { places: [{ id: 'p-1', name: 'A', status: 'been', lat: 1, lng: 2, dishes: [], sourceIds: [] }], sources: [] };
  const k = kml(db);
  assert.ok(k.includes('<styleUrl>#been</styleUrl>'));
  assert.ok(k.includes('<coordinates>2,1,0</coordinates>'));
});

test('the place-search user agent matches the app version', () => {
  const gradle = readFileSync(join(ROOT, 'app/build.gradle'), 'utf8');
  const version = gradle.match(/versionName '([^']+)'/)[1];
  assert.ok(APP_UA.startsWith(`SnowFoodRadar/${version} `), `${APP_UA} vs ${version}`);
});

test('no signing key or password lives in the repository', () => {
  const gradle = readFileSync(join(ROOT, 'app/build.gradle'), 'utf8');
  assert.ok(!/storePassword\s+'[^']*'/.test(gradle), 'no literal store password');
  assert.ok(!gradle.includes('snowfood-shared.jks'));
  assert.throws(() => statSync(join(ROOT, 'keystore/snowfood-shared.jks')));
});

test('backups keep food tour stops and tour progress, and drop junk', () => {
  const ref = { tourId: 'T002', tour: 'Washington, DC Signature Bites', number: 4, name: 'Spot', address: '1 Main St, Washington, DC', dish: 'Half-smoke', operating: 'https://example.com/a', menu: 'javascript:alert(1)' };
  const file = JSON.stringify({
    settings: { tourVisited: { 'T002:4': true, 'T001:1': true, 'bad key': true, 'T003:2': 'yes' }, photonUrl: 'https://evil.example' },
    places: [{ id: 'p-t1', name: 'Spot', lat: null, lng: null, tourRefs: [ref, { tourId: '<x>', name: 'n' }] }],
    sources: [], lists: [],
  });
  const b = parseBackup(file);
  assert.deepEqual(b.tourVisited, { 'T002:4': true, 'T001:1': true });
  assert.equal(b.places[0].tourRefs.length, 1);
  assert.equal(b.places[0].tourRefs[0].menu, '');
  assert.equal(b.places[0].tourRefs[0].operating, 'https://example.com/a');

  const store = memoryStore();
  store.setSetting('tourVisited', { 'T009:1': true });
  store.setSetting('units', 'km');
  store.mergeBackup(b);
  assert.deepEqual(store.settings.tourVisited, { 'T009:1': true, 'T002:4': true, 'T001:1': true });
  store.replaceAll(b);
  assert.deepEqual(store.settings.tourVisited, { 'T002:4': true, 'T001:1': true });
  assert.equal(store.settings.units, 'km');
  assert.equal(store.settings.photonUrl, '');
  assert.equal(store.db.tourVisited, undefined);
});
