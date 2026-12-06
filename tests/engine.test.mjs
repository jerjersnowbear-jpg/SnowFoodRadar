// Run: node --test tests/
import test from 'node:test';
import assert from 'node:assert/strict';

const W = '../app/src/main/assets/www/js';
const { findUrls, contentKey, isShortLink, platformOf, parseMapUrl, parseMapShareText, canonicalUrl } = await import(`${W}/engine/links.js`);
const { analyzeText, handleToWords } = await import(`${W}/engine/extract.js`);
const { nameSimilarity, decide, findSamePlace, scoreCandidate, featureToPlace } = await import(`${W}/engine/match.js`);
const { parseMeta, parseInstagramEmbed, parseInstagramOg, decodeEntities } = await import(`${W}/engine/meta.js`);
const { parseGemini, normalizeAi, buildPrompt } = await import(`${W}/engine/ai.js`);
const { cityFromHashtag, lookupCity } = await import(`${W}/data/cities.js`);
const { emojiFor } = await import(`${W}/data/food.js`);

test('finds share links and strips trailing punctuation', () => {
  assert.deepEqual(findUrls('Check out Food Guy\'s video! https://vm.tiktok.com/ZMabc123/ #food'), ['https://vm.tiktok.com/ZMabc123/']);
  assert.deepEqual(findUrls('look (https://www.instagram.com/reel/C1aBcDeF/?igsh=xyz).'), ['https://www.instagram.com/reel/C1aBcDeF/?igsh=xyz']);
  assert.deepEqual(findUrls('no links here'), []);
});

test('platform detection and stable keys', () => {
  assert.equal(platformOf('https://www.tiktok.com/@a/video/7311111111111111111'), 'tiktok');
  assert.equal(platformOf('https://fb.watch/abc123/'), 'facebook');
  assert.equal(platformOf('https://maps.app.goo.gl/AbCd'), 'gmaps');
  assert.equal(platformOf('https://www.google.com/maps/place/X/@1,2,3z'), 'gmaps');
  assert.equal(contentKey('https://www.tiktok.com/@a/video/7311111111111111111?is_from_webapp=1&sender_device=pc'), 'tiktok:7311111111111111111');
  assert.equal(contentKey('https://www.instagram.com/reel/C1aBcDeF/?igsh=xyz'), 'instagram:C1aBcDeF');
  assert.equal(contentKey('https://instagram.com/reels/C1aBcDeF'), 'instagram:C1aBcDeF');
  assert.equal(contentKey('https://www.youtube.com/shorts/abcDEF12345'), 'youtube:abcDEF12345');
  assert.equal(contentKey('https://youtu.be/abcDEF12345?si=zz'), 'youtube:abcDEF12345');
  assert.equal(contentKey('https://www.facebook.com/reel/1234567890123'), 'facebook:1234567890123');
  assert.equal(contentKey('https://www.facebook.com/watch/?v=998877665544'), 'facebook:998877665544');
  assert.ok(isShortLink('https://vm.tiktok.com/ZMabc123/'));
  assert.ok(isShortLink('https://www.tiktok.com/t/ZT8abc/'));
  assert.ok(isShortLink('https://www.facebook.com/share/r/1AbC/'));
  assert.ok(isShortLink('https://www.instagram.com/share/reel/BAabc'));
  assert.ok(!isShortLink('https://www.instagram.com/reel/C1aBcDeF/'));
  assert.equal(canonicalUrl('https://www.instagram.com/reel/C1aBcDeF/?igsh=xyz&utm_source=ig_web'), 'https://www.instagram.com/reel/C1aBcDeF/');
});

test('reads coordinates from map links', () => {
  const g = parseMapUrl("https://www.google.com/maps/place/Ben's+Chili+Bowl/@38.9172,-77.0293,17z/data=!3m1!4b1!4m6!3m5!1s0x89b7b7e8!8m2!3d38.91696!4d-77.02874!16s");
  assert.equal(g.name, "Ben's Chili Bowl");
  assert.equal(g.lat, 38.91696);
  assert.equal(g.lng, -77.02874);
  assert.ok(g.precise);
  const q = parseMapUrl('https://maps.google.com/?q=38.9,-77.03');
  assert.equal(q.lat, 38.9);
  const a = parseMapUrl('https://maps.apple.com/?ll=38.8,-77.0&q=Some%20Diner');
  assert.equal(a.lat, 38.8);
  assert.equal(a.name, 'Some Diner');
  const none = parseMapUrl('https://www.google.com/maps/search/tacos');
  assert.equal(none.lat, null);
  const t = parseMapShareText('Golden Wok\n1234 Main St, Silver Spring, MD 20910\nhttps://maps.app.goo.gl/AbCd');
  assert.deepEqual(t, { name: 'Golden Wok', address: '1234 Main St, Silver Spring, MD 20910' });
});

test('city hints from hashtags and text', () => {
  assert.equal(cityFromHashtag('dmvfoodie').name, 'Washington');
  assert.equal(cityFromHashtag('houstonfood').name, 'Houston');
  assert.equal(cityFromHashtag('nyceats').name, 'New York');
  assert.equal(cityFromHashtag('foodie'), null);
  assert.equal(cityFromHashtag('birria'), null);
  assert.equal(lookupCity('Columbia', 'SC').region, 'SC');
});

test('free reader: location pin caption', () => {
  const r = analyzeText({ caption: 'Best birria tacos in Houston 🔥\n📍 Tacos El Rey, Houston TX\n#houstonfood #birria #foodtok' });
  assert.equal(r.places[0].name, 'Tacos El Rey');
  assert.equal(r.places[0].city, 'Houston');
  assert.ok(r.dishes.includes('birria tacos'));
  assert.equal(r.cuisine, 'mexican');
  assert.ok(r.isFood > 0.5);
});

test('free reader: "ate at X in City"', () => {
  const r = analyzeText({ caption: 'We ate at Smoke & Ember BBQ in Richmond, VA and the brisket was insane. Burnt ends too!' });
  assert.equal(r.places[0].name, 'Smoke & Ember BBQ');
  assert.equal(r.places[0].city, 'Richmond');
  assert.ok(r.dishes.includes('brisket') && r.dishes.includes('burnt ends'));
  assert.equal(r.cuisine, 'bbq');
});

test('free reader: labeled lines with address', () => {
  const r = analyzeText({ caption: 'Restaurant: Golden Wok\nAddress: 1234 Main St, Silver Spring, MD 20910\nDish: soup dumplings' });
  assert.equal(r.places[0].name, 'Golden Wok');
  assert.match(r.places[0].address, /^1234 Main St/);
  assert.equal(r.places[0].city, 'Silver Spring');
  assert.ok(r.dishes.includes('soup dumplings'));
});

test('free reader: business handle, not the creator', () => {
  const r = analyzeText({ caption: "Run don't walk to @joespizzadc for the jumbo slice 🍕 #dcfood", author: 'Food Guy', handle: 'foodguy' });
  assert.equal(r.places[0].name, 'joespizzadc');
  assert.equal(r.places[0].city, 'Washington');
  const r2 = analyzeText({ caption: 'follow @foodguy for more! Lunch at Mama Lou\'s Kitchen', handle: 'foodguy' });
  assert.ok(!r2.places.some((p) => p.name === 'foodguy'));
  assert.equal(r2.places[0].name, "Mama Lou's Kitchen");
  assert.equal(handleToWords('bensChiliBowl'), 'bens Chili Bowl');
});

test('free reader: sign text and non-food posts', () => {
  const r = analyzeText({ ocr: "MAMA'S SOUL KITCHEN\nOPEN 11-9\nOXTAILS $24" });
  assert.equal(r.places[0].name, "Mama's Soul Kitchen");
  assert.ok(r.dishes.includes('oxtails'));
  const cat = analyzeText({ caption: 'My cat doing a backflip #pets #funny' });
  assert.equal(cat.places.length, 0);
  assert.ok(cat.isFood < 0.2);
  const cityOnly = analyzeText({ caption: '📍 Houston, TX\nthese tacos were unreal' });
  assert.equal(cityOnly.places.length, 0);
  assert.equal(cityOnly.city.name, 'Houston');
});

test('name similarity', () => {
  assert.equal(nameSimilarity("Ben's Chili Bowl", "Ben's Chili Bowl"), 1);
  assert.ok(nameSimilarity('Bens Chili Bowl', "Ben's Chili Bowl") > 0.95);
  assert.ok(nameSimilarity('joespizzadc', "Joe's Pizza") > 0.85);
  assert.ok(nameSimilarity('Smoke & Ember BBQ', 'Smoke and Ember Barbecue') > 0.95);
  assert.ok(nameSimilarity('Golden Wok', 'Golden Corral') < 0.68);
  assert.ok(nameSimilarity('Tacos El Rey', 'Tacos Del Rey Market') < 0.68);
});

const F = (name, lat, lng, extra = {}) => featureToPlace({ type: 'Feature', geometry: { type: 'Point', coordinates: [lng, lat] }, properties: { name, osm_type: 'N', osm_id: Math.floor(lat * 1e6 + lng * 1e3), osm_key: 'amenity', osm_value: 'restaurant', city: 'Houston', state: 'Texas', countrycode: 'US', ...extra } });

test('decide: unique complete source address pins', () => {
  const houston = lookupCity('Houston');
  const want = { name: 'Tacos El Rey', address: '100 Main St, Houston, TX' };
  const list = [F('Tacos El Rey', 29.76, -95.37, {street:'Main Street',housenumber:'100'}), F('El Rey Burgers', 29.7, -95.3)].map((p) => ({ place: p, ...scoreCandidate(want, p, { cityRef: houston, text: 'Tacos El Rey at 100 Main St, Houston, TX' }) }));
  const d = decide(list);
  assert.ok(d.auto, d.why);
  assert.equal(d.best.place.name, 'Tacos El Rey');
});

test('decide: all ambiguous chains require confirmation', () => {
  const want = { name: 'Joe\'s Pizza' };
  const ny = lookupCity('New York');
  const list = [F("Joe's Pizza", 40.73, -73.99, { city: 'New York', state: 'New York' }), F("Joe's Pizza", 40.76, -73.98, { city: 'New York', state: 'New York' })].map((p) => ({ place: p, ...scoreCandidate(want, p, { cityRef: ny }) }));
  const d = decide(list);
  assert.equal(d.auto, false);
  assert.equal(d.list.length, 2);
  assert.match(d.why, /multiple possible branches/);
  // Same name 300 km apart with no city to go on: ask.
  const spread = [F("Joe's Pizza", 40.73, -73.99), F("Joe's Pizza", 42.36, -71.06)].map((p) => ({ place: p, ...scoreCandidate(want, p, {}) }));
  const d2 = decide(spread);
  assert.equal(d2.auto, false);
  assert.match(d2.why, /branches|evidence|confidence/);
});

test('decide: non-food and far-away results do not pin', () => {
  const want = { name: 'Tacos El Rey' };
  const dc = lookupCity('DC');
  const far = [F('Tacos El Rey', 29.76, -95.37)].map((p) => ({ place: p, ...scoreCandidate(want, p, { cityRef: dc }) }));
  assert.equal(decide(far).auto, false);
  const street = [F('El Rey Street', 29.76, -95.37, { osm_key: 'highway', osm_value: 'residential' })].map((p) => ({ place: p, ...scoreCandidate(want, p, {}) }));
  assert.equal(decide(street).auto, false);
});

test('same restaurant detection', () => {
  const places = [{ id: 'a', name: "Ben's Chili Bowl", lat: 38.91696, lng: -77.02874, osm: 'N1' }];
  assert.equal(findSamePlace(places, { name: 'Bens Chili Bowl', lat: 38.9170, lng: -77.0288 }), null);
  assert.equal(findSamePlace(places, { name: 'Bens Chili Bowl', lat: 38.9170, lng: -77.0288, osm:'N1' }).id, 'a');
  assert.equal(findSamePlace(places, { name: 'Other', lat: 38.9170, lng: -77.0288, osm: 'N1' }), null);
  assert.equal(findSamePlace(places, { name: "Ben's Chili Bowl", lat: 38.88, lng: -77.10 }), null);
});

test('page metadata parsers', () => {
  const html = '<html><head><title>x</title><meta property="og:title" content="Taco Night &amp; More"><meta content="Tacos in &quot;DC&quot;" property="og:description"><meta property="og:image" content="https://cdn/x.jpg"></head></html>';
  const m = parseMeta(html);
  assert.equal(m.title, 'Taco Night & More');
  assert.equal(m.description, 'Tacos in "DC"');
  assert.equal(m.image, 'https://cdn/x.jpg');
  const embed = '<div class="Caption"><a class="CaptionUsername" href="/tastyeats/">tastyeats</a><br /><br />Best oxtails in Bmore 📍 Mama Lou&#39;s Kitchen <a href="/explore/tags/baltimore/">#baltimore</a><div class="CaptionComments">x</div></div><img class="EmbeddedMediaImage" alt="" src="https://cdn/ig.jpg">';
  const e = parseInstagramEmbed(embed);
  assert.equal(e.author, 'tastyeats');
  assert.match(e.caption, /Mama Lou's Kitchen/);
  assert.equal(e.image, 'https://cdn/ig.jpg');
  const og = parseInstagramOg({ description: '1,234 likes, 56 comments - tastyeats on May 2, 2025: "Best oxtails 📍 Mama Lou\'s Kitchen".' });
  assert.equal(og.author, 'tastyeats');
  assert.match(og.caption, /^Best oxtails/);
  assert.equal(decodeEntities('&#x1F32E; &amp;'), '🌮 &');
});

test('AI response handling', () => {
  const body = JSON.stringify({ candidates: [{ content: { parts: [{ text: 'thinking...', thought: true }, { text: '{"is_food":true,"summary":"Two spots","places":[{"name":"Tacos El Rey","city":"Houston","region":"TX","dishes":["birria tacos"],"cuisine":"Mexican","confidence":0.9},{"name":"  ","city":"","confidence":0.1}]}' }] } }] });
  const p = parseGemini(body);
  assert.ok(p.json);
  const n = normalizeAi(p.json);
  assert.equal(n.places.length, 1);
  assert.equal(n.places[0].cityRef.name, 'Houston');
  assert.equal(n.places[0].cuisine, 'mexican');
  assert.equal(n.by, 'ai');
  assert.match(parseGemini('{"error":{"code":429,"message":"quota"}}').error, /quota/);
  assert.match(buildPrompt({ caption: 'cap', platform: 'tiktok' }), /Caption:\ncap/);
  assert.equal(emojiFor('mexican'), '🌮');
  assert.equal(emojiFor('Korean BBQ'), '🥢');
});
