// The pipeline: shared video -> post details -> restaurant names -> map match -> pin.
// Runs one item at a time so place search and AI stay within free-tier limits.

import { findUrls, platformOf, contentKey, canonicalUrl, isShortLink, parseMapUrl, parseMapShareText } from './links.js';
import { fetchPostMeta, BROWSER_UA, isWallText } from './meta.js';
import { analyzeText, normalizeSpaces } from './extract.js';
import { decide, decideRelaxed, findSamePlace, haversine, addressMatches, nameSimilarity, normName } from './match.js';
import { CITIES, cityLabel } from '../data/cities.js';
import { emojiFor } from '../data/food.js';
import { matchMode, hasFullAddress, allowAutomatic } from './policy.js';
import { geographicConflict, addressRegion, repairPatch } from './geography.js';
import { readEvidence, combineAiEvidence, localMatches, mappedLocal, mergeCandidates, uniqueAddressHint, rememberCorrection, wordmarkEvidence } from './recognition.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createIngest({ store, geo, ai, native, userLoc, hasAiKey, catalog = async () => [], log = () => {} }) {
  const queue = [];
  let running = false;
  let lastAi = 0;
  const listeners = new Set();
  // When the user taps "Find it in Google Maps" on a review, the next shared map
  // link fixes that review instead of creating a new pin.
  let mapFixTarget = null;
  const recovered = new Set();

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

  // "Add old saves": paste a pile of links.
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
    // Repair only previous automated guesses that contradict their own source address.
    // Preserve IDs, notes, dishes, ratings, source links and visit history.
    for(const p of store.db.places){const patch=repairPatch(p,(p.sourceIds||[]).map(id=>store.source(id)));if(patch)store.updatePlace(p.id,patch);}
    store.flush();
    for (const s of store.db.sources) {
      if (s.status === 'queued' || s.status === 'working') enqueue(s.id);
      else if (matchMode(store.settings) !== 'verify' && !s.analysis?.recipe && !recovered.has(s.id) &&
        ((s.status === 'review' && s.review.some(r => r.want?.address)) ||
         (s.status === 'pinned' && s.placeIds.some(id => store.place(id)?.match?.by === 'address-pending')))) {
        recovered.add(s.id);
        enqueue(s.id);
      }
    }
  }

  async function pump() {
    if (running) return;
    running = true;
    try {
      while (queue.length) {
        const id = queue.shift();
        const s = store.source(id);
        if (!s) continue;
        try { if (s.status === 'review' || s.status === 'pinned') await recoverKnown(s); else await process(s); } catch (e) {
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

    const initial = analyzeText({caption:meta.caption||source.caption,sharedText:source.sharedText,hint:source.hint,location:meta.location||source.location,pageText:meta.pageText});
    const fast = !source.mediaToken && !(hasAiKey()&&store.settings.useAi) && initial.places.length===1 && hasFullAddress(initial.places[0].address) && initial.places[0].confidence>=0.7 && !initial.recipe;

    // 3. Read up to three distinct, public cover URLs supplied by the exact post.
    // A valid image is retained even if OCR finds nothing; another cover may contain a sign.
    let coverB64 = null;
    let coverMime = 'image/jpeg';
    let ocr = source.ocr || '';
    let transcript = source.transcript || '';
    const useAi = hasAiKey() && store.settings.useAi;
    const coverUrls = [...new Set([meta.thumb, ...(meta.thumbAlternates || [])]
      .filter(u => typeof u === 'string' && /^https:\/\//i.test(u)))].slice(0, 3);
    if (native.available) {
      for (const url of coverUrls) {
        try {
          const r = await native.http({ url, as: 'base64', maxBytes: 2500000, timeoutMs: 15000, headers: { 'User-Agent': BROWSER_UA } });
          const ct = String(r?.contentType || '').split(';')[0].trim().toLowerCase();
          if (!r?.ok || !r.body || r.truncated || (ct && !/^image\/(jpeg|png|webp|heic|heif|gif|avif|bmp)$/.test(ct) && ct !== 'application/octet-stream')) continue;
          if (!coverB64) {
            coverB64 = r.body;
            if (/^image\/(jpeg|png|webp|heic|heif)$/.test(ct)) coverMime = ct;
            const saved = await native.saveThumb(source.id, coverB64);
            if (saved?.ok) store.updateSource(source.id, { thumb: saved.url });
          }
          if (fast) break;
          step(source, 'Reading text on the cover');
          const o = await native.ocrImage(r.body);
          if (o?.ok && o.text?.trim()) {
            ocr += (ocr ? '\n' : '') + o.text;
            // A complete name clue is enough; avoid downloading extra images.
            if (readEvidence({caption:meta.caption,ocr,location:meta.location}).places.length) break;
          } else if (o?.error) notes.push(o.error);
        } catch (e) { notes.push('Could not read a public cover image'); }
      }
      if (coverUrls.length && !coverB64) notes.push('Public thumbnail unavailable; attach a screenshot or video for recognition');
    }
    if (source.mediaToken && native.available && !store.source(source.id).thumb) {
      const t = await native.mediaThumb(source.mediaToken);
      if (t && t.ok) store.updateSource(source.id, { thumb: t.url });
    }
    if (!fast && native.available) {
      if (source.mediaToken && !useAi) {
        step(source, 'Reading signs in the video');
        const o = await native.ocrMedia(source.mediaToken);
        if (o && o.ok && o.text) ocr += (ocr ? '\n' : '') + o.text;
        else if (o && o.error) notes.push(o.error);
      }
      if (ocr) store.updateSource(source.id, { ocr: ocr.slice(0, 6000) });
      if (source.mediaToken && /^video\//.test(source.mediaMime||'') && store.settings.offlineSpeech!==false && native.speechReady?.() && native.transcribeMedia) {
        step(source, 'Listening to the video on your phone');
        try {const hearing=await native.transcribeMedia(source.mediaToken);if(hearing?.ok&&hearing.text) {transcript=hearing.text.slice(0,8000);store.updateSource(source.id,{transcript});} else if(hearing?.error)notes.push(hearing.error);}catch(e){notes.push('Offline audio reader unavailable');}
      }
    }

    // 4. Work out which restaurant(s) this is.
    const fresh = store.source(source.id);
    const ctx = {
      platform: fresh.platform, url: fresh.url, author: fresh.author, caption: fresh.caption, sharedText: fresh.sharedText,
      ocr, transcript, hint: fresh.hint, userCity: nearestCityLabel(loc), location: fresh.location || '', pageText: fresh.pageText || '',
    };
    const free = readEvidence({...ctx,handle:meta.handle});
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
        if (a.places.length || !free.places.length) { analysis = combineAiEvidence(free,a); by = 'ai'; }
        if (!a.places.length && free.places.length) notes.push('AI found no restaurant; used text clues instead');
        if(!a.places.length&&fresh.mediaToken&&native.available){const o=await native.ocrMedia(fresh.mediaToken);if(o?.ok&&o.text){ctx.ocr=[ctx.ocr,o.text].filter(Boolean).join('\n');store.updateSource(source.id,{ocr:ctx.ocr.slice(0,6000)});analysis=readEvidence(ctx);by='free';}}
      } catch (e) {
        notes.push(String(e.message || e) + ' (used the free reader)');
        if (fresh.mediaToken && native.available) {
          const o = await native.ocrMedia(fresh.mediaToken);
          if (o && o.ok && o.text) {
            ctx.ocr = (ctx.ocr ? ctx.ocr + '\n' : '') + o.text;
            analysis = readEvidence(ctx);
          }
        }
      }
    }
    if (fresh.mediaToken) { native.releaseMedia(fresh.mediaToken); store.updateSource(source.id, { mediaToken: null }); }

    const recipe = !!analysis.recipe || !!free.recipe;
    if (!recipe && !analysis.places.length && ctx.ocr && store.settings.placeSearch!=='off') {
      try { analysis=wordmarkEvidence(ctx,analysis,store,await catalog()); } catch (_) { /* offline catalog optional */ }
    }
    // A single explicit address is useful even when the name reader found no
    // usable name. Do not turn recipes or unrelated text into restaurant pins.
    const addresses = [...new Set((free.addresses || []).map(a => a.trim()).filter(Boolean))];
    if (!recipe && addresses.length === 1) {
      if (!analysis.places.length && (free.isFood >= 0.15 || fresh.platform === 'manual' || fresh.hint)) {
        analysis.places.push({ name: '', address: addresses[0], cityRef: free.city, confidence: 0.75 });
      } else if (analysis.places.length === 1 && !analysis.places[0].address) {
        analysis.places[0].address = addresses[0];
      }
    }
    const storedAnalysis = {
      by, summary: analysis.summary || '', isFood: analysis.isFood, recipe, engine:'2.1', signals:{caption:!!ctx.caption,screen:!!ctx.ocr,voiceover:!!ctx.transcript,locationTag:!!ctx.location}, cuisine: analysis.cuisine, dishes: analysis.dishes || [],
      city: analysis.city ? cityLabel(analysis.city) : '',
      places: analysis.places.map(stripRefs),
    };
    store.updateSource(source.id, { analysis: storedAnalysis });

    if (!analysis.places.length) {
      // Only call it "not food" when we could actually read it. An unreadable post waits for help.
      const hadText = !!(ctx.transcript || (fresh.caption && !isWallText(fresh.caption)) || (fresh.pageText && !isWallText(fresh.pageText)) || ctx.ocr || fresh.location || fresh.hint);
      const status = hadText && analysis.isFood < 0.15 && !fresh.hint ? 'notfood' : 'review';
      const why = hadText ? 'No restaurant name found in the post' : 'Could not read this post. Attach a screenshot or video, read it from the post, or type the name';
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
        const text = [fresh.location, fresh.caption, fresh.pageText, fresh.sharedText, fresh.hint, ctx.ocr, ctx.transcript].filter(Boolean).join('\n');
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
    // A single address-backed venue beats unlocated, speculative name fragments.
    if (pinned.some(id => ['address', 'address-pending'].includes(store.place(id)?.match?.by)) && !recipe && by === 'free')
      keepReviews = keepReviews.filter(r => r.want.address || r.want.confidence >= 0.85);
    if (matchMode(store.settings) !== 'verify' && keepReviews.some((r) => r.options.length)) keepReviews = keepReviews.filter((r) => r.options.length || r.want.confidence >= 0.6 || by === 'ai');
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

  // Retry previously saved addresses and old address-backed reviews without
  // making the user re-share the post or re-enter the address.
  async function recoverKnown(source) {
    if (matchMode(store.settings) === 'verify' || source.analysis?.recipe) return;
    const ctx = { userLoc: userLoc(), recipe: false, text: source.caption || '' };
    for (const id of source.placeIds.slice()) {
      const p = store.place(id);
      if (!p || p.match?.by !== 'address-pending') continue;
      try {
        const a = await geo.findAddress(p.address, ctx, { loose: askLess() });
        if (a && !geographicConflict({address:p.address},a)) store.updatePlace(id, { lat: a.lat, lng: a.lng, address: p.match.sourceAddress || p.address, city:a.city||p.city,region:a.region||p.region,country:a.country||p.country,match: { by: 'address', sourceAddress:p.match.sourceAddress||p.address, why: a.guess ? 'best guess for the address' : 'street address from the post', ...(a.guess ? { guess: true } : {}) } });
      } catch { /* keep the saved address; retry next session */ }
    }
    if (source.status !== 'review') return;
    const remaining = [], ids = [];
    for (const r of source.review) {
      if (!r.want?.address) { remaining.push(r); continue; }
      try {
        const res = await locate(r.want, ctx, source);
        if (res.placeId) ids.push(res.placeId); else remaining.push(res.review);
      } catch { remaining.push(r); }
    }
    const status = remaining.length ? 'review' : 'pinned';
    store.updateSource(source.id, { review: remaining, status, step: '' });
    if (ids.length) emit({ type: 'done', id: source.id, status, placeIds: ids });
  }

  // "Ask me less" (default on): pin the most likely match instead of asking,
  // and keep the runners-up for a one-tap "Change" on the spot's page.
  function askLess() { return matchMode(store.settings) === 'best'; }

  async function locate(want, ctx, source) {
    const mode = matchMode(store.settings);
    const auto = mode !== 'verify' && !ctx.recipe;
    const loose = mode === 'best';
    const near = ctx.cityRef || ctx.userLoc || null;
    // A confirmed local address is a fast path; no network or current-position guess.
    let local = [];
    if (!ctx.recipe && want.name && store.settings.placeSearch!=='off') {
      local = localMatches(want,ctx,store);
      if(!local.some(c=>c.exactAddress&&c.place.provider==='your confirmed restaurants'&&c.place.lat!=null)) {
        try {local=localMatches(want,ctx,store,await catalog());}catch{/* local data optional */}
      }
    }
    const exactLocal = mappedLocal(local).filter(c=>c.exactAddress&&hasFullAddress(want.address));
    if(auto&&exactLocal.length&&exactLocal.every(c=>haversine(c.place,exactLocal[0].place)<80)){
      const p=pin(exactLocal[0].place,want,source.id,{by:'address',why:exactLocal[0].place.provider+'; explicit address matches',sourceAddress:want.address});return {placeId:p.id};
    }
    // Address is stronger evidence than the spelling of a restaurant name.
    // Retain the post address even if a map provider cannot locate it today.
    if (!ctx.recipe && want.address && /^\s*\d{1,6}\s+\S/.test(want.address)) {
      let addr = null;
      try { addr = await geo.findAddress(want.address, ctx, { loose }); } catch { /* save anyway */ }
      if (addr && geographicConflict(want,addr,{cityRef:addressRegion(want.address)?null:ctx.cityRef})) addr=null;
      if (addr && mode === 'verify') {
        const candidate = { ...addr, name: want.name || addr.name || 'Restaurant at ' + want.address, kind:'address', isFood:true };
        return { review: { want:stripRefs(want), options:[slimOption({place:candidate,score:1,reasons:['street address from the post']})], why:'Verify every match is on' } };
      }
      if (addr && auto) {
        const name = want.name || (addr.isFood ? addr.name : '') || 'Restaurant at ' + want.address;
        const p = pin({ ...addr, name, address:addressRegion(want.address)?want.address:addr.address, osm: '', kind: 'address' }, { ...want, name }, source.id,
          { by: 'address', why: addr.guess ? 'best guess for the address' : 'street address from the post', sourceAddress: want.address, ...(addr.guess ? { guess: true } : {}) });
        return { placeId: p.id };
      }
      // A provider may index a business but not its street address. Accept a
      // unique same-street result (small adjacent number differences only).
      let scored = [];
      if (want.name) try { scored = await geo.findRestaurant(want, ctx); } catch { /* save anyway */ }
      scored=mergeCandidates(scored,mappedLocal(local));
      scored=scored.filter(o=>!geographicConflict(want,o.place,{cityRef:addressRegion(want.address)?null:ctx.cityRef}));
      const near = scored.filter(o => o.place.isFood && o.sim >= 0.68 && addressMatches(want.address, o.place, 2));
      if (auto && near.length && near.every(o => haversine(near[0].place, o.place) < 120) && (loose || near.every(o => addressMatches(want.address,o.place)))) {
        const best = near[0];
        const p = pin({...best.place,address:addressRegion(want.address)?want.address:best.place.address}, want, source.id, { by: 'address', why: 'restaurant on the street from the post', sourceAddress: want.address });
        return { placeId: p.id };
      }
      if (loose && scored.length && !addressRegion(want.address) && !hasFullAddress(want.address)) {
        // The address could not be placed, but the restaurant's name can: use the best guess.
        const g = decideRelaxed(scored, ctx.cityRef || ctx.userLoc || null);
        if (g.auto) {
          const p = pin(g.best.place, want, source.id, { by: 'osm', score: Math.round(g.best.score * 100) / 100, why: 'best guess from the name; the address could not be placed', sourceAddress: want.address, guess: true });
          if (g.branches.length && !p.branches) store.updatePlace(p.id, { branches: g.branches.map((b) => slimBranch(b.place)) });
          return { placeId: p.id };
        }
      }
      const name = want.name || 'Restaurant at ' + want.address;
      const address = want.address;
      if (mode === 'verify' || (mode === 'balanced' && !hasFullAddress(address))) {
        const options = scored.filter(o=>o.place.isFood || o.sim>=0.8).slice(0,5).map(slimOption);
        options.push({name,address,lat:null,lng:null,kind:'address',isFood:true,score:0.5,reasons:['Save this supplied address without a map pin']});
        return {review:{want:stripRefs(want),options,why:mode==='verify'?'Verify every match is on':'Street address needs a city or state to be certain'}};
      }
      const p = pin({ name, address, ...(addressRegion(address)||{}), lat: null, lng: null, kind: 'address' }, { ...want, name }, source.id,
        { by: 'address-pending', why: 'address saved; map coordinates not available yet', sourceAddress: address });
      recovered.add(source.id);
      return { placeId: p.id };
    }

    let remote=[];
    try {remote=await geo.findRestaurant(want,ctx);}catch(e){if(!local.length)throw e;}
    let scored=mergeCandidates(remote,mappedLocal(local)).filter(o=>!geographicConflict(want,o.place,ctx));
    if(!scored.length && local.length && !ctx.recipe){
      const hint=uniqueAddressHint(local);
      let verified=null;if(hint)try{verified=await geo.findAddress(hint,ctx,{loose:false});}catch{}
      if(verified&&loose&&auto&&!geographicConflict(want,verified,ctx)){const p=pin({...verified,name:want.name,address:hint},want,source.id,{by:'catalog',why:'catalog name and city; matched street address',guess:true});return {placeId:p.id};}
      return {review:{want:stripRefs(want),options:local.slice(0,6).map(slimOption),why:'Local catalog matches; confirm the branch'}};
    }
    const d = loose ? decideRelaxed(scored, near) : decide(scored);
    if(d.auto&&d.best?.place.provider&&!d.best.exactAddress&&!remote.some(c=>haversine(c.place,d.best.place)<80)){d.guess=true;d.why+='; local-only branch candidate';}
    if (ctx.recipe) d.why = 'This looks like a home recipe, not a visit. Pin it anyway?';
    if (auto && allowAutomatic(mode,d)) {
      if (d.branchGuess && !d.guess) {
        const found = [d.best, ...d.branches].map((b) => findSamePlace(store.db.places, b.place)).filter(Boolean);
        const known = found.find((x) => !(x.match && x.match.branchGuess)) || found[0];
        if (known) { const p = pin(known, want, source.id, {}); return { placeId: p.id }; }
      }
      const p = pin(d.best.place, want, source.id, { by: d.best.place.provider?'catalog':'osm', score: Math.round(d.best.score * 100) / 100, why: d.why, branchGuess: !!d.branchGuess, ...(d.guess ? { guess: true } : {}) });
      if (d.branchGuess && !p.branches) store.updatePlace(p.id, { branches: d.branches.map((b) => slimBranch(b.place)) });
      return { placeId: p.id };
    }
    const options = d.list.filter((o) => o.place.isFood || o.sim >= 0.8 || o.place.kind === 'address');
    return { review: { want: stripRefs(want), options: options.slice(0, 6).map(slimOption), why: mode === 'verify' && !ctx.recipe ? 'Verify every match is on' : d.branchGuess && mode==='balanced' ? 'Several branches match' : d.why } };
  }

  function slimBranch(pl) {
    return { name: pl.name, address: pl.address || '', lat: pl.lat, lng: pl.lng, osm: pl.osm || '', city: pl.city || '', region: pl.region || '' };
  }

  function pin(place, want, sourceId, match) {
    const addrKey = normName(match.sourceAddress || place.address);
    const existing = findSamePlace(store.db.places, place) || (addrKey && store.db.places.find(p =>
      (p.lat == null || place.lat == null) &&
      normName(p.match?.sourceAddress || p.address) === addrKey &&
      (nameSimilarity(p.name, want.name || place.name) >= 0.75 || p.name.startsWith('Restaurant at '))));
    if (existing) {
      if (existing.lat == null && place.lat != null) {
        store.updatePlace(existing.id, { lat: place.lat, lng: place.lng, address: place.address || existing.address, match });
      }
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
    const p = pin(option, want, sourceId, { by: option.lat == null && option.address ? 'address-pending' : option.by || 'picked', why: 'you picked it', ...(option.address ? {sourceAddress:option.address}: {}) });
    const review = s.review.filter((_, i) => i !== reviewIndex);
    rememberCorrection(store,p,[r?.want?.name]);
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

  async function retry(sourceId, { hint, pageText, location, caption, media } = {}) {
    const s = store.source(sourceId);
    if (!s) return;
    store.updateSource(sourceId, {
      ...(media?.token ? {mediaToken:media.token,mediaMime:media.mime,ocr:'',transcript:''} : {}),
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
        const near = await geo.search(name, { lat: parsed.lat, lng: parsed.lng, limit: 5, zoom: 16, precise: true });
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
