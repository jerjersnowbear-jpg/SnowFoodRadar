// The pipeline: shared video -> post details -> restaurant names -> map match -> pin.
// Runs one item at a time so place search and AI stay within free-tier limits.

import { findUrls, platformOf, contentKey, canonicalUrl, isShortLink, parseMapUrl, parseMapShareText } from './links.js';
import { fetchPostMeta, BROWSER_UA, isWallText } from './meta.js';
import { analyzeText, normalizeSpaces } from './extract.js';
import { decide, findSamePlace, haversine } from './match.js';
import { CITIES, cityLabel } from '../data/cities.js';
import { emojiFor } from '../data/food.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createIngest({ store, geo, ai, native, userLoc, hasAiKey, log = () => {} }) {
  const queue = [];
  let running = false;
  let lastAi = 0;
  const listeners = new Set();
  // When the user taps "Find it in Google Maps" on a review, the next shared map
  // link fixes that review instead of creating a new pin.
  let mapFixTarget = null;

  const emit = (e) => { for (const l of listeners) { try { l(e); } catch (err) { console.error(err); } } };

  function step(source, label) {
    store.updateSource(source.id, { step: label });
    emit({ type: 'step', id: source.id, label });
  }

  async function resolve(url) {
    const r = await native.http({ url, method: 'GET', headers: { 'User-Agent': BROWSER_UA }, maxBytes: 200000, timeoutMs: 15000, followRedirects: true });
    return r && r.url ? r.url : url;
  }

  // ---------- entry points ----------

  async function handleShare({ text = '', subject = '', media = [] } = {}) {
    const raw = [subject, text].filter(Boolean).join('\n');
    const urls = findUrls(raw);
    const sharedText = normalizeSpaces(urls.reduce((t, u) => t.split(u).join(' '), raw)).replace(/\s*\n\s*/g, '\n');
    const mapUrls = urls.filter((u) => ['gmaps', 'applemaps'].includes(platformOf(u)));
    const postUrls = urls.filter((u) => !mapUrls.includes(u));
    const created = [];

    if (mapUrls.length && !postUrls.length && !media.length) {
      const r = await handleMapShare(mapUrls[0], raw);
      return { kind: 'map', ...r };
    }
    for (const u of postUrls) created.push(addLink(u, { sharedText }));
    let mediaAttached = false;
    for (const m of media) {
      const link = created.find((c) => c.source);
      // The first file goes with the link it was shared with; extra files get their own entries.
      if (link && !mediaAttached) {
        mediaAttached = true;
        store.updateSource(link.source.id, { mediaToken: m.token, mediaMime: m.mime });
        // Already processed before: scan it again so the new video actually gets read.
        if (link.duplicate) retry(link.source.id);
      } else {
        const s = store.addSource({ platform: 'media', url: '', key: null, sharedText, mediaToken: m.token, mediaMime: m.mime, title: m.name || 'Shared ' + (m.mime || '').split('/')[0] });
        created.push({ source: s, duplicate: false });
        enqueue(s.id);
      }
    }
    if (!created.length && sharedText) {
      const s = store.addSource({ platform: 'manual', url: '', key: null, hint: sharedText, title: sharedText.slice(0, 80) });
      created.push({ source: s, duplicate: false });
      enqueue(s.id);
    }
    return { kind: 'posts', created };
  }

  function addLink(url, { sharedText = '', hint = '' } = {}) {
    const key = isShortLink(url) ? null : contentKey(url);
    const dup = store.sourceByKey(key);
    if (dup) {
      if (sharedText && !dup.sharedText) store.updateSource(dup.id, { sharedText });
      return { source: dup, duplicate: true };
    }
    const s = store.addSource({ url: canonicalUrl(url), originalUrl: url, platform: platformOf(url), key, sharedText, hint });
    enqueue(s.id);
    return { source: s, duplicate: false };
  }

  // "Rescue old saves": paste a pile of links.
  function bulkImport(text) {
    const urls = findUrls(text).filter((u) => !['gmaps', 'applemaps'].includes(platformOf(u)));
    let added = 0; let dupes = 0;
    for (const u of urls) { const r = addLink(u); if (r.duplicate) dupes++; else added++; }
    return { added, dupes, total: urls.length };
  }

  function enqueue(id) {
    if (!queue.includes(id)) queue.push(id);
    pump();
  }

  function resumePending() {
    for (const s of store.db.sources) if (s.status === 'queued' || s.status === 'working') enqueue(s.id);
  }

  async function pump() {
    if (running) return;
    running = true;
    try {
      while (queue.length) {
        const id = queue.shift();
        const s = store.source(id);
        if (!s) continue;
        try { await process(s); } catch (e) {
          console.error(e);
          store.updateSource(id, { status: 'failed', step: '', error: String(e && e.message || e) });
          emit({ type: 'done', id, status: 'failed' });
        }
      }
    } finally { running = false; }
  }

  // ---------- the pipeline ----------

  async function process(source) {
    store.updateSource(source.id, { status: 'working', error: '', notes: [] });
    emit({ type: 'start', id: source.id });
    const notes = [];
    const loc = userLoc();

    // 1. Resolve share links (vm.tiktok.com, fb.watch, instagram.com/share/...).
    if (source.url && isShortLink(source.url)) {
      step(source, 'Opening the link');
      const finalUrl = await resolve(source.url);
      const key = contentKey(finalUrl);
      const dup = store.sourceByKey(key);
      if (dup && dup.id !== source.id) {
        store.removeSource(source.id);
        emit({ type: 'duplicate', id: source.id, of: dup.id });
        return;
      }
      store.updateSource(source.id, { url: canonicalUrl(finalUrl), platform: platformOf(finalUrl), key });
    }

    // 2. Public post details.
    let meta = { caption: source.caption || '', author: source.author || '', thumb: source.thumb || '' };
    if (source.url && !source.caption) {
      step(source, 'Reading the post');
      meta = await fetchPostMeta(native.http, source.url, source.platform, {
        render: native.renderPage ? (u, o) => native.renderPage(u, o) : null,
        onStep: (label) => step(source, label),
      });
      notes.push(...(meta.notes || []));
      store.updateSource(source.id, {
        caption: meta.caption, title: meta.title || source.title, author: meta.author, authorUrl: meta.authorUrl || '',
        thumbRemote: meta.thumb || '', thumb: meta.thumb || '',
        location: meta.location || source.location || '', pageText: meta.pageText || source.pageText || '',
      });
    }

    // 3. Cover image: keep a local copy (social CDN links expire) and read its text.
    let coverB64 = null;
    let coverMime = 'image/jpeg';
    if (meta.thumb && native.available) {
      const r = await native.http({ url: meta.thumb, as: 'base64', maxBytes: 2500000, timeoutMs: 15000, headers: { 'User-Agent': BROWSER_UA } });
      if (r && r.ok && r.body && !r.truncated) {
        coverB64 = r.body;
        const ct = String(r.contentType || '').split(';')[0].trim().toLowerCase();
        if (/^image\/(jpeg|png|webp|heic|heif)$/.test(ct)) coverMime = ct;
        const saved = await native.saveThumb(source.id, coverB64);
        if (saved && saved.ok) store.updateSource(source.id, { thumb: saved.url });
      }
    }
    if (source.mediaToken && native.available && !store.source(source.id).thumb) {
      const t = await native.mediaThumb(source.mediaToken);
      if (t && t.ok) store.updateSource(source.id, { thumb: t.url });
    }

    let ocr = source.ocr || '';
    const useAi = hasAiKey() && store.settings.useAi;
    if (!useAi && native.available) {
      if (coverB64) {
        step(source, 'Reading text on the cover');
        const o = await native.ocrImage(coverB64);
        if (o && o.ok && o.text) ocr += (ocr ? '\n' : '') + o.text;
        else if (o && o.error) notes.push(o.error);
      }
      if (source.mediaToken) {
        step(source, 'Reading signs in the video');
        const o = await native.ocrMedia(source.mediaToken);
        if (o && o.ok && o.text) ocr += (ocr ? '\n' : '') + o.text;
        else if (o && o.error) notes.push(o.error);
      }
      if (ocr) store.updateSource(source.id, { ocr: ocr.slice(0, 4000) });
    }

    // 4. Work out which restaurant(s) this is.
    const fresh = store.source(source.id);
    const ctx = {
      platform: fresh.platform, url: fresh.url, author: fresh.author, caption: fresh.caption, sharedText: fresh.sharedText,
      ocr, hint: fresh.hint, userCity: nearestCityLabel(loc), location: fresh.location || '', pageText: fresh.pageText || '',
    };
    const free = analyzeText({ caption: ctx.caption, sharedText: ctx.sharedText, ocr: ctx.ocr, author: ctx.author, handle: meta.handle, hint: ctx.hint, location: ctx.location, pageText: ctx.pageText });
    let analysis = free;
    let by = 'free';
    if (useAi) {
      step(source, fresh.mediaToken ? 'AI is watching the video' : 'AI is reading the post');
      const gap = 4200 - (Date.now() - lastAi);
      if (gap > 0) await sleep(gap);
      try {
        lastAi = Date.now();
        const a = fresh.mediaToken && /^(video|image)\//.test(fresh.mediaMime || '')
          ? await ai.understandMedia(fresh.mediaToken, fresh.mediaMime, ctx)
          : await ai.understand(ctx, coverB64, coverMime);
        if (a.places.length || !free.places.length) { analysis = a; by = 'ai'; }
        if (!a.places.length && free.places.length) notes.push('AI found no restaurant; used text clues instead');
      } catch (e) {
        notes.push(String(e.message || e) + ' (used the free reader)');
        if (fresh.mediaToken && native.available) {
          const o = await native.ocrMedia(fresh.mediaToken);
          if (o && o.ok && o.text) {
            ctx.ocr = (ctx.ocr ? ctx.ocr + '\n' : '') + o.text;
            analysis = analyzeText({ caption: ctx.caption, sharedText: ctx.sharedText, ocr: ctx.ocr, author: ctx.author, hint: ctx.hint, location: ctx.location, pageText: ctx.pageText });
          }
        }
      }
    }
    if (fresh.mediaToken) { native.releaseMedia(fresh.mediaToken); store.updateSource(source.id, { mediaToken: null }); }

    const recipe = by === 'ai' ? !!analysis.recipe : !!free.recipe;
    const storedAnalysis = {
      by, summary: analysis.summary || '', isFood: analysis.isFood, recipe, cuisine: analysis.cuisine, dishes: analysis.dishes || [],
      city: analysis.city ? cityLabel(analysis.city) : '',
      places: analysis.places.map(stripRefs),
    };
    store.updateSource(source.id, { analysis: storedAnalysis });

    if (!analysis.places.length) {
      // Only call it "not food" when we could actually read it. An unreadable post waits for help.
      const hadText = !!((fresh.caption && !isWallText(fresh.caption)) || (fresh.pageText && !isWallText(fresh.pageText)) || ctx.ocr || fresh.location || fresh.hint);
      const status = hadText && analysis.isFood < 0.15 && !fresh.hint ? 'notfood' : 'review';
      const why = hadText ? 'No restaurant name found in the post' : 'Could not read this post. Try Read it from the post, or type the name';
      store.updateSource(source.id, { status, step: '', notes, review: status === 'review' ? [{ want: { name: '', city: storedAnalysis.city, dishes: storedAnalysis.dishes }, options: [], why }] : [] });
      emit({ type: 'done', id: source.id, status });
      return;
    }

    // 5. Find each restaurant on the map.
    step(source, 'Finding it on the map');
    const reviews = [];
    const pinned = [];
    const wants = analysis.places.slice(0, 6);
    for (const want of wants) {
      want.dishes = want.dishes && want.dishes.length ? want.dishes : (wants.length === 1 ? analysis.dishes || [] : []);
      want.cuisine = want.cuisine || analysis.cuisine;
      try {
        const text = [fresh.location, fresh.caption, fresh.pageText, fresh.sharedText, fresh.hint, ctx.ocr].filter(Boolean).join('\n');
        const res = await locate(want, { cityRef: want.cityRef || analysis.city || null, userLoc: loc, recipe, text }, fresh);
        if (res.placeId) pinned.push(res.placeId); else reviews.push(res.review);
      } catch (e) {
        notes.push(String(e.message || e));
        reviews.push({ want: stripRefs(want), options: [], why: String(e.message || e) });
      }
      // For a single-place post, stop once a confident pin is found.
      if (pinned.length && wants.length > 1 && want.confidence < 0.5) break;
    }
    // Low-confidence leftovers from the free reader are noise once something pinned, or once
    // another name from the same post found real matches.
    let keepReviews = pinned.length ? reviews.filter((r) => r.want.confidence >= 0.6 || by === 'ai') : reviews;
    if (keepReviews.some((r) => r.options.length)) keepReviews = keepReviews.filter((r) => r.options.length || r.want.confidence >= 0.6 || by === 'ai');
    // A recipe that names several things asks once, with every option together.
    if (recipe && keepReviews.length > 1) {
      const options = keepReviews.flatMap((r) => r.options).slice(0, 6);
      keepReviews = [{ ...keepReviews[0], options }];
    }
    const status = keepReviews.length ? 'review' : 'pinned';
    store.updateSource(source.id, { status, step: '', review: keepReviews, notes });
    emit({ type: 'done', id: source.id, status, placeIds: pinned });
    if (pinned.length) native.haptic('success');
  }

  async function locate(want, ctx, source) {
    // Never auto-pin a home recipe: it names a restaurant without being a visit there.
    const auto = store.settings.autoPin && !ctx.recipe;
    const scored = await geo.findRestaurant(want, ctx);
    const d = decide(scored);
    if (ctx.recipe) d.why = 'This looks like a home recipe, not a visit. Pin it anyway?';
    if (d.auto && auto) {
      // A chain already on the map (maybe switched to another branch): add this video to that pin.
      if (d.branchGuess) {
        const found = [d.best, ...d.branches].map((b) => findSamePlace(store.db.places, b.place)).filter(Boolean);
        const known = found.find((x) => !(x.match && x.match.branchGuess)) || found[0];
        if (known) { const p = pin(known, want, source.id, {}); return { placeId: p.id }; }
      }
      const p = pin(d.best.place, want, source.id, { by: 'osm', score: Math.round(d.best.score * 100) / 100, why: d.why, branchGuess: !!d.branchGuess });
      if (d.branchGuess && !p.branches) store.updatePlace(p.id, { branches: d.branches.map((b) => slimBranch(b.place)) });
      return { placeId: p.id };
    }
    if (want.address && (!d.best || !d.best.place.isFood || d.best.sim < 0.68)) {
      const addr = await geo.findAddress(want.address, ctx);
      if (addr) {
        const option = { place: { ...addr, name: want.name, isFood: true, kind: 'address' }, score: 0.75, sim: 1, reasons: ['street address from the post'] };
        if (auto && want.confidence >= 0.6) {
          const p = pin(option.place, want, source.id, { by: 'address', score: 0.75, why: 'street address from the post' });
          return { placeId: p.id };
        }
        d.list.unshift(option);
      }
    }
    // Schools, offices and streets that share a word with the name are noise in the picker.
    const options = d.list.filter((o) => o.place.isFood || o.sim >= 0.8 || o.place.kind === 'address');
    return { review: { want: stripRefs(want), options: options.slice(0, 6).map(slimOption), why: d.why } };
  }

  function slimBranch(pl) {
    return { name: pl.name, address: pl.address || '', lat: pl.lat, lng: pl.lng, osm: pl.osm || '', city: pl.city || '', region: pl.region || '' };
  }

  function pin(place, want, sourceId, match) {
    const existing = findSamePlace(store.db.places, place);
    if (existing) {
      store.link(existing.id, sourceId, want.dishes || []);
      if (!existing.cuisine && want.cuisine) store.updatePlace(existing.id, { cuisine: want.cuisine });
      return existing;
    }
    const p = store.addPlace({
      name: place.kind === 'address' || !place.name ? want.name : place.name,
      lat: place.lat, lng: place.lng,
      address: place.address || want.address || '',
      city: place.city || want.city || '', region: place.region || want.region || '', country: place.country || want.country || '',
      osm: place.osm || '', kind: place.kind || '',
      cuisine: want.cuisine || null, cuisineText: want.cuisineText || '', emoji: emojiFor(want.cuisine || want.cuisineText),
      price: want.price || '', status: 'want', match,
    });
    store.link(p.id, sourceId, want.dishes || []);
    return p;
  }

  // ---------- review actions ----------

  function choose(sourceId, reviewIndex, option) {
    const s = store.source(sourceId);
    if (!s) return null;
    const r = s.review[reviewIndex];
    const want = { ...(r ? r.want : {}), name: option.name || r?.want?.name };
    const p = pin(option, want, sourceId, { by: option.by || 'picked', why: 'you picked it' });
    const review = s.review.filter((_, i) => i !== reviewIndex);
    store.updateSource(sourceId, { review, status: review.length ? 'review' : 'pinned' });
    native.haptic('success');
    return p;
  }

  function dismiss(sourceId, reviewIndex) {
    const s = store.source(sourceId);
    if (!s) return;
    const review = s.review.filter((_, i) => i !== reviewIndex);
    store.updateSource(sourceId, { review, status: review.length ? 'review' : s.placeIds.length ? 'pinned' : 'dismissed' });
  }

  async function retry(sourceId, { hint, pageText, location, caption } = {}) {
    const s = store.source(sourceId);
    if (!s) return;
    store.updateSource(sourceId, {
      hint: hint != null ? hint : s.hint,
      pageText: pageText != null ? String(pageText).slice(0, 3000) : s.pageText,
      location: location != null ? location : s.location,
      caption: caption != null ? caption : s.caption,
      status: 'queued', review: [],
    });
    enqueue(sourceId);
  }

  function setMapFixTarget(target) { mapFixTarget = target; }

  // A Google/Apple Maps link: exact coordinates, so no guessing needed.
  async function handleMapShare(url, text) {
    let finalUrl = url;
    if (isShortLink(url)) finalUrl = await resolve(url);
    const parsed = parseMapUrl(finalUrl) || {};
    const share = parseMapShareText(text) || {};
    const name = share.name || parsed.name || parsed.query || 'Pinned place';
    let place = null;
    if (parsed.lat != null) {
      place = { name, lat: parsed.lat, lng: parsed.lng, address: share.address || '', isFood: true, kind: 'maps-link' };
      try {
        const near = await geo.search(name, { lat: parsed.lat, lng: parsed.lng, limit: 5, zoom: 16 });
        const same = near.find((n) => haversine(n, parsed) < 120 && n.isFood);
        if (same) place = { ...same, name, address: share.address || same.address };
        else if (!place.address) { const rev = await geo.reverse(parsed.lat, parsed.lng); if (rev) place.address = rev.address; }
      } catch { /* coordinates are enough */ }
    } else {
      const q = [name, share.address].filter(Boolean).join(' ');
      const results = await geo.search(q, { lat: userLoc()?.lat, lng: userLoc()?.lng, limit: 5 });
      if (results.length) place = { ...results[0], name };
    }
    if (!place) return { ok: false, error: 'Could not read a location from that map link' };

    if (mapFixTarget && store.source(mapFixTarget.sourceId)) {
      const t = mapFixTarget;
      mapFixTarget = null;
      const p = choose(t.sourceId, t.reviewIndex, { ...place, by: 'maps-link' });
      return { ok: true, fixed: true, placeId: p.id, sourceId: t.sourceId };
    }
    const s = store.addSource({ platform: 'gmaps', url: canonicalUrl(finalUrl), key: 'map:' + place.lat.toFixed(5) + ',' + place.lng.toFixed(5), title: name, caption: share.address || '', status: 'pinned' });
    const p = pin(place, { name, dishes: [] }, s.id, { by: 'maps-link', why: 'shared map link' });
    store.updateSource(s.id, { status: 'pinned' });
    return { ok: true, placeId: p.id, sourceId: s.id };
  }

  function nearestCityLabel(loc) {
    if (!loc) return '';
    let best = null;
    for (const c of CITIES) {
      const d = haversine(loc, c);
      if (!best || d < best.d) best = { c, d };
    }
    return best && best.d < 80000 ? cityLabel(best.c) : '';
  }

  return {
    handleShare, addLink, bulkImport, retry, choose, dismiss, setMapFixTarget, resumePending,
    on(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    get busy() { return running || queue.length > 0; },
    get queued() { return queue.length + (running ? 1 : 0); },
  };
}

function stripRefs(w) {
  const { cityRef, ...rest } = w;
  return { ...rest, city: rest.city || (cityRef ? cityRef.name : ''), region: rest.region || (cityRef ? cityRef.region : '') };
}

function slimOption(o) {
  const p = o.place;
  return { name: p.name, lat: p.lat, lng: p.lng, address: p.address, city: p.city, region: p.region, country: p.country, osm: p.osm, kind: p.kind, isFood: p.isFood, score: Math.round(o.score * 100) / 100, reasons: o.reasons || [] };
}
