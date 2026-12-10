// The pipeline: shared video -> post details -> restaurant names -> map match -> pin.
// Runs one item at a time so place search and AI stay within free-tier limits.

import { findUrls, platformOf, contentKey, canonicalUrl, isShortLink, parseMapUrl, parseMapShareText } from './links.js';
import { fetchPostMeta, BROWSER_UA, isWallText } from './meta.js';
import { analyzeText, normalizeSpaces } from './extract.js';
import { tiktokAddressEvidence, partialTikTokMatches } from './tiktok-evidence.js';
import { decide, findSamePlace, haversine, nameSimilarity, addressMatches, validPlaceCoords, sourceAddress, exactSourceAddress, normName, stateAbbr } from './match.js';
import { CITIES, cityLabel } from '../data/cities.js';
import { emojiFor } from '../data/food.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createIngest({ store, geo, ai, native, userLoc, hasAiKey, log = () => {} }) {
  const queue = [];
  let running = false;
  let activeId = null;
  let lastAi = 0;
  const listeners = new Set();
  const addressResolving=new Set();
  let recoveryRunning=false;
  const retryDelays=[60000,300000,1800000,21600000];
  // When the user taps "Find it in Google Maps" on a review, the next shared map
  // link fixes that review instead of creating a new pin.
  const MAP_RETURN_TTL=30*60*1000;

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

    // Maps often sends a preview image alongside the place link. Process the
    // place first; never turn a map-only share into an unrelated media record.
    if (mapUrls.length && !postUrls.some(u=>['tiktok','instagram','facebook','youtube','yelp'].includes(platformOf(u)))) {
      const r = await handleMapShare(mapUrls[0], raw);
      if((r.ok||r.reviewReady||r.savedPending)&&store.flush()!==false){
        for(const m of media){if(m.token)try{native.releaseMedia(m.token);}catch{}}
      }
      return { kind: 'map', ...r };
    }
    for (const u of postUrls) created.push(addLink(u, { sharedText, defer: true }));
    let mediaAttached = false;
    for (const m of media) {
      const link = created.find((c) => c.source);
      // The first file goes with the link it was shared with; extra files get their own entries.
      if (link && !mediaAttached && activeId !== link.source.id && !link.source.mediaToken) {
        mediaAttached = true;
        store.updateSource(link.source.id, { mediaToken: m.token, mediaMime: m.mime });
        // Already processed before: scan it again so the new video actually gets read.
        if (link.duplicate && activeId !== link.source.id) retry(link.source.id);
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
    for (const c of created) if (!c.duplicate && c.source) enqueue(c.source.id);
    return { kind: 'posts', created };
  }

  function addLink(url, { sharedText = '', hint = '', defer = false } = {}) {
    const key = isShortLink(url) ? null : contentKey(url);
    const dup = store.sourceByKey(key);
    if (dup) {
      if (sharedText && !dup.sharedText) store.updateSource(dup.id, { sharedText });
      return { source: dup, duplicate: true };
    }
    const s = store.addSource({ url: canonicalUrl(url), originalUrl: url, platform: platformOf(url), key, sharedText, hint });
    if (!defer) enqueue(s.id);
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
    if (id === activeId || queue.includes(id)) return;
    const s = store.source(id);
    if (!s) return;
    store.updateSource(id, {status:'queued'});
    if (store.flush() === false) { store.updateSource(id,{status:'failed',error:'Could not save the processing queue. Retry after checking available storage.'}); emit({type:'done',id,status:'failed'}); return; }
    queue.push(id);
    // Microtask lets a share batch attach all media before processing begins.
    Promise.resolve().then(pump);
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
        if (s.status !== 'queued' && s.status !== 'working') continue;
        activeId = id;
        try { await process(s); } catch (e) {
          console.error(e);
          store.updateSource(id, { status: 'failed', step: '', error: String(e && e.message || e) });
          emit({ type: 'done', id, status: 'failed' });
        } finally { activeId = null; store.flush(); }
      }
    } finally { running = false; }
  }

  // ---------- the pipeline ----------

  async function process(source) {
    store.updateSource(source.id, { status: 'working', error: '', notes: [], attempts: (source.attempts || 0) + 1 });
    if (store.flush() === false) throw new Error('Could not save processing checkpoint');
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
        if (!source.mediaToken && !source.transcript && !source.sharedText && !source.hint) {
          store.removeSource(source.id);
          emit({ type: 'duplicate', id: source.id, of: dup.id });
          return;
        }
        // Keep a separate evidence record when this share contains new material.
        store.updateSource(source.id, {url:canonicalUrl(finalUrl),platform:platformOf(finalUrl),key:null});
      }
      store.updateSource(source.id, { url: canonicalUrl(finalUrl), platform: platformOf(finalUrl), key: dup && dup.id!==source.id ? null : key });
    }

    // 2. Public post details.
    let meta = { caption: source.caption || '', author: source.author || '', thumb: source.thumb || '' };
    if (source.url && !source.caption && !source.transcript) {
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

    // 3. Do not hold up a complete, explicit TikTok address for cover OCR or
    // optional AI. Preserve the original link and the remote cover reference.
    const earlyInput={caption:source.caption,sharedText:source.sharedText,location:source.location,author:source.author};
    const early=source.platform==='tiktok'?analyzeText(earlyInput):null;
    const fastTikTok=!!(early&&!early.recipe&&tiktokAddressEvidence(earlyInput,early).some(p=>sourceAddress(p.address))&&!source.mediaToken&&!source.transcript);
    let coverB64 = null;
    let coverMime = 'image/jpeg';
    if (meta.thumb && native.available && !fastTikTok) {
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
    const transcript = String(source.transcript || '').slice(0, 30000);
    const evidenceText = [source.sharedText, transcript].filter(Boolean).join('\n');
    const useAi = !fastTikTok && !transcript && hasAiKey() && store.settings.useAi;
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
      platform: fresh.platform, url: fresh.url, author: fresh.author, caption: fresh.caption, sharedText: evidenceText,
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

    const recipe = by === 'ai' ? !!analysis.recipe : !!free.recipe;
    if(fresh.platform==='tiktok'&&!recipe&&!fresh.acceptedAddressCarry?.some(r=>r.manualDetails)){
      const explicit=tiktokAddressEvidence(ctx,free);
      if(explicit.length)analysis={...analysis,places:explicit};
    }
    const storedAnalysis = {
      by, summary: analysis.summary || '', isFood: analysis.isFood, recipe, cuisine: analysis.cuisine, dishes: analysis.dishes || [],
      city: analysis.city ? cityLabel(analysis.city) : '',
      places: analysis.places.map(stripRefs),
    };
    store.updateSource(source.id, { analysis: storedAnalysis });
    if (store.flush() === false) throw new Error('Could not save extracted evidence');

    if (!analysis.places.length) {
      // Only call it "not food" when we could actually read it. An unreadable post waits for help.
      const hadText = !!((fresh.caption && !isWallText(fresh.caption)) || (fresh.pageText && !isWallText(fresh.pageText)) || ctx.ocr || fresh.location || fresh.hint || transcript);
      const status = hadText && analysis.isFood < 0.15 && !fresh.hint && !transcript ? 'notfood' : 'review';
      const why = hadText ? 'No restaurant name found in the post' : 'Could not read this post. Try Read it from the post, or type the name';
      const carry=Array.isArray(fresh.acceptedAddressCarry)?fresh.acceptedAddressCarry:[];
      const address=fresh.platform==='tiktok'?[fresh.location,fresh.caption,fresh.sharedText,fresh.hint,ctx.ocr].map(sourceAddress).find(Boolean):null;
      store.updateSource(source.id, { status:carry.length||address?'review':status, step: '', notes, review: carry.length?carry:status === 'review'||address ? [{ want: { name: '', address:address?.address||'', city:address?.city||storedAnalysis.city, region:address?.region||'', dishes: storedAnalysis.dishes }, options: [], why }] : [],acceptedAddressCarry:[] });
      finishMedia(source.id);
      emit({ type: 'done', id: source.id, status });
      return;
    }

    // 5. Find each restaurant on the map.
    step(source, 'Finding it on the map');
    const reviews = [];
    const pinned = [];
    const wants = dedupeWants(analysis.places).slice(0, 6);
    const manual=(fresh.acceptedAddressCarry||[]).filter(r=>r.manualDetails);
    for (const want of (manual.length===1&&manual[0].singleVenue&&wants.length===1?[]:wants)) {
      want.dishes = want.dishes && want.dishes.length ? want.dishes : (wants.length === 1 ? analysis.dishes || [] : []);
      want.cuisine = want.cuisine || analysis.cuisine;
      try {
        const text = [fresh.location, fresh.caption, fresh.pageText, fresh.sharedText, transcript, fresh.hint, ctx.ocr].filter(Boolean).join('\n');
        // User corrections outrank fresh extraction. Match only the same venue
        // name, and never assign one correction across several same-name branches.
        const fixes=(fresh.addressCorrections||[]).filter(c=>normName(c.name)===normName(want.name));
        const sameNames=wants.filter(w=>normName(w.name)===normName(want.name)).length;
        let res;
        if(fixes.length){
          const f=fixes.length===1&&sameNames===1?fixes[0]:fixes.find(c=>c.originalAddress&&sourceAddress(c.originalAddress)?.query===sourceAddress(want.address)?.query);
          if(f){
            const a=sourceAddress(f.address);
            const corrected={...stripRefs(want),address:f.address,city:a?.city||'',region:a?.region||'',country:a?.country||'',addressIncomplete:false};
            const linked=(fresh.placeIds||[]).map(id=>store.place(id)).find(p=>p&&normName(p.name)===normName(want.name)&&sourceAddress(p.address)?.address.toLowerCase()===a?.address.toLowerCase());
            res=linked?{placeId:linked.id}:{review:{want:corrected,addressAccepted:true,userCorrected:true,originalAddress:f.originalAddress,acceptedAt:f.updatedAt,options:[],why:'Your corrected address is saved; recheck its coordinates'}};
          }else res={review:{want:stripRefs(want),options:[],why:'Multiple same-name locations; confirm the correct address'}};
        }else res=await locate(want, { cityRef: want.cityRef || analysis.city || null, userLoc: loc, recipe, text }, fresh);
        if (res.placeId) pinned.push(res.placeId); else reviews.push(res.review);
      } catch (e) {
        notes.push(String(e.message || e));
        reviews.push({ want: stripRefs(want), options: [], why: String(e.message || e) });
      }
      // Every extracted restaurant gets considered; do not silently skip later branches.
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
    for(const old of (fresh.acceptedAddressCarry||[])){
      const key=sourceAddress(old.want?.address)?.query.toLowerCase();
      if(!key){if(old.manualDetails||old.mapDraft){const n=keepReviews.findIndex(r=>normName(r.want?.name)===normName(old.want?.name));if(n>=0)keepReviews[n]=old;else keepReviews.unshift(old);}continue;}
      const already=pinned.some(id=>{const p=store.place(id);return p&&sourceAddress(p.address)?.query.toLowerCase()===key&&nameSimilarity(p.name,old.want.name)>=0.9;});
      if(already)continue;
      const n=keepReviews.findIndex(r=>sourceAddress(r.want?.address)?.query.toLowerCase()===key&&nameSimilarity(r.want.name,old.want.name)>=0.9);
      if(n>=0)keepReviews[n]={...keepReviews[n],...(old.userCorrected?{userCorrected:true,originalAddress:old.originalAddress,want:old.want,options:[]}:{}),addressAccepted:true,acceptedAt:old.acceptedAt,why:'Address confirmed by you. Saved to your collection.'};
      else keepReviews.unshift(old);
    }
    keepReviews=dedupeReviews(keepReviews);
    const status = keepReviews.length || !pinned.length ? 'review' : 'pinned';
    store.updateSource(source.id, { status, step: '', review: keepReviews, notes, acceptedAddressCarry:[] });
    finishMedia(source.id);
    emit({ type: 'done', id: source.id, status, placeIds: pinned });
    if (pinned.length) native.haptic('success');
  }

  function finishMedia(id) {
    const s=store.source(id);
    if (!s || store.flush() === false) return;
    if (s.mediaToken) {
      const token=s.mediaToken;
      store.updateSource(id,{mediaToken:null});
      if (store.flush() !== false) native.releaseMedia(token);
    }
  }

  async function locate(want, ctx, source) {
    // Never auto-pin a home recipe: it names a restaurant without being a visit there.
    const auto = store.settings.autoPin && !ctx.recipe;
    const tagged=sourceAddress(source.location);
    const tagName=String(source.location||'').split(',')[0].trim();
    const own=sourceAddress(want.address);
    const sourceTag=tagged&&nameSimilarity(want.name,tagName)>=0.9?tagged:null;
    const addr=sourceTag||own;
    if(addr){want={...want,address:addr.address,city:addr.city,region:addr.region,country:addr.country};ctx={...ctx,cityRef:want.cityRef?.name===addr.city?want.cityRef:null};}
    if(source.platform==='tiktok'&&want.tiktokAddress&&addr&&!ctx.recipe&&geo.resolveSourceAddress){
      // Address-first: an explicit venue/address pair should not depend on
      // the restaurant being present in an unrelated business directory.
      let point=null;
      try{point=await geo.resolveSourceAddress(addr);}catch{}
      if(point&&exactSourceAddress(addr,point)){
        const resolved={...point,name:want.name,kind:'address',osm:''};
        const corrected={...want,address:point.address||addr.address};
        if(auto&&['address-point','address'].includes(point.precision)){
          const p=pin(resolved,corrected,source.id,{by:'tiktok-source-address',why:'Explicit restaurant address from the post'});
          return {placeId:p.id};
        }
        return {review:{want:stripRefs(corrected),options:[],resolvedAddress:resolved,why:'Location found. Save the place to confirm.'}};
      }
    }
    if(want.addressIncomplete&&!addr){
      if(source.platform==='tiktok'&&want.name&&want.address&&!ctx.recipe&&geo.search){
        let hits=[];
        try{hits=partialTikTokMatches(want,await geo.search([want.name,want.address,want.city,want.region].filter(Boolean).join(' '),{limit:10}));}catch{}
        // Some directories index a street better than the combined venue query.
        if(!hits.length)try{hits=partialTikTokMatches(want,await geo.search([want.address,want.city,want.region].filter(Boolean).join(' '),{limit:10}));}catch{}
        if(hits.length===1){
          const p=hits[0];
          return {review:{want:stripRefs({...want,address:p.address,city:p.city,region:p.region,country:p.country,addressIncomplete:false}),options:[],resolvedAddress:{...p,precision:'address',addressProvider:'Photon'},why:'Found a matching restaurant and completed the address. Confirm to save.'}};
        }
        if(hits.length>1)return {review:{want:stripRefs(want),options:hits.slice(0,4).map(place=>slimOption({place,score:0.9,reasons:['Matching name and street; select the correct locality']})),why:'Several locations match. Choose the correct one.'}};
      }
      return {review:{want:stripRefs(want),options:[],why:'Street address found; location could not be completed automatically'}};
    }
    let scored=[];
    try{scored=await geo.findRestaurant(want,ctx);}catch(e){if(!addr)throw e;}
    const d=decide(scored);
    if(ctx.recipe)d.why='This looks like a home recipe, not a visit. Pin it anyway?';
    if(d.auto&&auto&&(!addr||exactSourceAddress(addr,d.best.place))){
      const p=pin(d.best.place,want,source.id,{by:'osm',score:Math.round(d.best.score*100)/100,why:d.why});
      return {placeId:p.id};
    }
    let options=d.list.filter(o=>!o.conflict&&o.place.isFood&&o.sim>=0.68&&o.score>=0.55&&(!addr||exactSourceAddress(addr,o.place)));
    // Even if a business listing is weak, an explicitly paired street address can be resolved independently.
    if(addr&&geo.resolveSourceAddress&&(!options.length||source.platform==='tiktok'&&want.tiktokAddress)) {
      const p=await geo.resolveSourceAddress(addr);
      if(p&&exactSourceAddress(addr,p)){
        if(auto&&want.tiktokAddress&&['address-point','address'].includes(p.precision)){const pinned=pin({...p,name:want.name},want,source.id,{by:'source-address',why:'Explicit restaurant address'});return {placeId:pinned.id};}
        options=[{place:{...p,name:want.name},score:0.75,sim:1,reasons:['Exact street address from source','Business listing not verified',p.precision==='interpolated'?'Approximate street position (US Census)':'Address location, not verified storefront']}];
        d.why='Found the street address from the post; confirm the address-based pin';
      }else d.why='The post supplies a complete address, but its coordinates could not be verified';
    }else if(want.address&&!addr&&!options.length&&geo.findAddress){
      const p=await geo.findAddress(want.address,ctx);
      if(p&&validPlaceCoords(p))options=[{place:{...p,name:want.name,osm:'',kind:'address',isFood:false},score:0.65,sim:1,reasons:['Street address from post; business not verified']}];
    }
    if(ctx.recipe)d.why='This looks like a home recipe, not a visit. Pin it anyway?';
    if(source.platform==='tiktok'&&!ctx.recipe&&options.length===1&&addr&&exactSourceAddress(addr,options[0].place)){
      const p=options[0].place;
      return {review:{want:stripRefs({...want,address:p.address||addr.address}),options:[],resolvedAddress:{...p,name:want.name},why:'Location found. Confirm to save.'}};
    }
    return {review:{want:stripRefs(want),options:options.slice(0,6).map(slimOption),why:d.why}};
  }

  function slimBranch(pl) {
    return { name: pl.name, address: pl.address || '', lat: pl.lat, lng: pl.lng, osm: pl.osm || '', city: pl.city || '', region: pl.region || '' };
  }

  function pin(place, want, sourceId, match) {
    if(!validPlaceCoords(place)) throw new Error('Invalid map coordinates');
    const candidateAddress=sourceAddress(place.address||want.address);
    const existing = findSamePlace(store.db.places, place) || (candidateAddress ? store.db.places.find(p=>validPlaceCoords(p)&&normName(p.name)===normName(place.name||want.name)&&exactSourceAddress(candidateAddress,p)&&haversine(p,place)<=150&&sameUnit(candidateAddress,sourceAddress(p.address))) : null);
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
      price: want.price || '', status: 'want', match: {...match,...(place.addressProvider?{addressProvider:place.addressProvider,precision:place.precision,...(place.buildingAddress?{buildingAddress:place.buildingAddress}: {})}: {})},
    });
    store.link(p.id, sourceId, want.dishes || []);
    return p;
  }

  // ---------- review actions ----------

  // A user may accept a textual destination without accepting fabricated coordinates.
  // Persist it first, then attempt address geocoding on explicit request.
  function acceptSourceAddress(sourceId, reviewIndex) {
    const s=store.source(sourceId),r=s?.review?.[reviewIndex];
    if(!r||activeId===sourceId||!r.want?.name)return null;
    const tag=sourceAddress(s.location);
    const addr=sourceAddress(r.want.address)||(tag&&nameSimilarity(r.want.name,String(s.location||'').split(',')[0])>=0.9?tag:null);
    if(!addr)return null;
    const previous=s.review;
    const updated={...r,want:{...r.want,address:addr.address,city:addr.city,region:addr.region,country:addr.country},addressAccepted:true,acceptedAt:r.acceptedAt||Date.now(),why:'Address accepted. Waiting for map coordinates.'};
    const review=previous.map((x,j)=>j===reviewIndex?updated:x);
    store.updateSource(sourceId,{review,status:'review'});
    if(store.flush()===false){store.updateSource(sourceId,{review:previous});throw new Error('Could not save address. Check available storage and retry.');}
    return updated;
  }

  function editSourceAddress(sourceId,reviewIndex,input) {
    const s=store.source(sourceId),r=s?.review?.[reviewIndex];
    if(!r||s.status!=='review'||activeId===sourceId||!r.want?.name)throw Error('This restaurant is not available for editing');
    const addr=sourceAddress(String(input||'').trim());
    if(!addr)throw Error('Enter the street address, city and state (ZIP optional)');
    const originalAddress=r.originalAddress||r.want.address||'';
    const now=Date.now(), before=s.review, oldCorrections=s.addressCorrections;
    const correction={name:r.want.name,originalAddress,address:addr.address,updatedAt:now};
    const corrections=(oldCorrections||[]).filter(c=>!(normName(c.name)===normName(correction.name)&&c.originalAddress===originalAddress));
    const updated={...r,want:{...r.want,address:addr.address,city:addr.city,region:addr.region,country:addr.country,addressIncomplete:false},userCorrected:true,originalAddress,addressAccepted:true,acceptedAt:now,options:[],buildingOption:null,lookupDiagnostics:[],why:'Corrected address saved. Checking map coordinates.'};
    store.updateSource(sourceId,{review:before.map((x,j)=>j===reviewIndex?updated:x),addressCorrections:[...corrections,correction]});
    if(store.flush()===false){store.updateSource(sourceId,{review:before,addressCorrections:oldCorrections||[]});throw Error('Could not save the correction');}
    return updated;
  }

  async function resolveAcceptedAddress(sourceId, reviewIndex) {
    const s=store.source(sourceId),r=s?.review?.[reviewIndex];
    if(!r?.addressAccepted||activeId===sourceId)return null;
    const addr=sourceAddress(r.want.address);
    if(!addr||!geo.resolveSourceAddress)return null;
    if(addressResolving.has(r))return null;
    addressResolving.add(r);
    let p,building;const diagnostics=[];
    try {p=await geo.resolveSourceAddress(addr,{report:d=>diagnostics.push(d)});if(!p&&geo.resolveBaseBuilding)building=await geo.resolveBaseBuilding(addr,{report:d=>diagnostics.push({...d,provider:d.provider+' (base building)'})});} catch {diagnostics.push({provider:'Address lookup',status:'request failed'});} finally {addressResolving.delete(r);}
    const latest=store.source(sourceId);
    if(latest?.review?.[reviewIndex]!==r||activeId===sourceId)return null;
    if(!p||!validPlaceCoords(p)||!exactSourceAddress(addr,p)){
      store.updateSource(sourceId,{review:latest.review.map((x,j)=>j===reviewIndex?{...x,lookupDiagnostics:diagnostics.slice(-12),buildingOption:building&&validPlaceCoords(building)?{...building,name:r.want.name}:null,why:building?'Base building located; confirm approximate pin if appropriate':'Address accepted; no matching coordinates returned'}:x)});store.flush();return null;
    }
    const place=choose(sourceId,reviewIndex,{...p,name:r.want.name,address:p.address||addr.address,kind:'address',osm:'',by:r.userCorrected?'corrected-address':'accepted-address'});
    if(place&&store.flush()===false)throw new Error('Pin could not be saved. Keep your backup and retry.');
    return place;
  }

  // A saved destination is already user-approved. Recover coordinates without
  // rescanning or deleting the original post. Keep a bounded retry schedule.
  function cleanVenueAddress(name,address){
    const text=String(address||'').trim(), n=String(name||'').trim();
    if(n&&text.toLowerCase().startsWith(n.toLowerCase())){const tail=text.slice(n.length).replace(/^[\s,·:]+/,'');if(/^\d{1,6}[a-z]?\s/i.test(tail))return tail;}
    return text;
  }
  function sameUnit(a,b){return !!(a&&b&&normName(a.unit||'')===normName(b.unit||''));}
  function venueKey(name){return normName(name).replace(/\s+(?:restaurant and lounge|restaurant lounge|restaurant|and lounge|lounge)$/,'');}
  function sameVenue(a,b){
    const an=normName(a.name),bn=normName(b.name),ak=venueKey(a.name),bk=venueKey(b.name);
    if(!an||!bn||!(an===bn||(ak.length>=4&&ak===bk)))return false;
    const aa=sourceAddress(a.address),ba=sourceAddress(b.address);
    if(aa&&ba)return aa.query.toLowerCase()===ba.query.toLowerCase()&&sameUnit(aa,ba);
    if(a.address&&b.address)return normName(a.address)===normName(b.address);
    // Never collapse distinct explicit cities or states.
    if(a.city&&b.city&&normName(a.city)!==normName(b.city))return false;
    if(a.region&&b.region&&normName(a.region)!==normName(b.region))return false;
    return true;
  }
  function mergeWant(a,b){
    const preferred=(!a.address&&b.address)||(!sourceAddress(a.address)&&sourceAddress(b.address))?b:a;
    return {...preferred,name:preferred.name.length>=((preferred===a?b:a).name||'').length?preferred.name:(preferred===a?b:a).name,dishes:[...new Set([...(a.dishes||[]),...(b.dishes||[])])]};
  }
  function dedupeWants(wants){
    const out=[];
    for(const w of wants){const i=out.findIndex(x=>sameVenue(x,w));if(i<0)out.push(w);else out[i]=mergeWant(out[i],w);}
    return out;
  }
  function dedupeReviews(reviews){
    const out=[];
    for(const r of reviews){
      // Preserve unsaved alternatives and active map-return targets.
      const i=out.findIndex(x=>!x.mapReturnAt&&!r.mapReturnAt&&sameVenue(x.want||{},r.want||{})&&
        !(x.mapDraft&&r.mapDraft&&validPlaceCoords(x.mapDraft)&&validPlaceCoords(r.mapDraft)&&haversine(x.mapDraft,r.mapDraft)>35));
      if(i<0){out.push(r);continue;}
      const x=out[i], saved=t=>!!(t.savedDestination||t.addressAccepted);
      const preferred=(r.userCorrected&&!x.userCorrected)||(saved(r)&&!saved(x))||(!x.want?.address&&r.want?.address)?r:x;
      out[i]={...preferred,want:{...preferred.want,dishes:[...new Set([...(x.want?.dishes||[]),...(r.want?.dishes||[])])]}};
    }
    return out;
  }
  async function recoverOne(s,r){
    if(!r.want?.name||addressResolving.has(r)||activeId===s.id)return false;
    const want={...r.want,address:cleanVenueAddress(r.want.name,r.want.address)}, name=want.name.trim(), a=sourceAddress(want.address);
    if(a){want.address=a.address;want.city=a.city;want.region=a.region;}
    if(!name||sourceAddress(name)||/^\d+\s+.*\b(?:st|street|rd|road|ave|avenue|blvd|drive|dr)\b/i.test(name))return false;
    const diagnostics=[];
    const stillCurrent=()=>{const latest=store.source(s.id);return latest?.status==='review'&&latest.review.includes(r)&&activeId!==s.id?latest:null;};
    addressResolving.add(r);
    try{
      let point=null;
      // Reuse an existing verified pin only when venue and address agree.
      if(a)point=store.db.places.find(p=>normName(p.name)===normName(name)&&exactSourceAddress(a,p)&&sameUnit(a,sourceAddress(p.address)))||null;
      // Confirmed map-share drafts are selected points, not viewport centers.
      const draft=r.mapDraft;
      if(!point&&draft?.precise&&validPlaceCoords(draft)&&normName(draft.name)===normName(name)&&a&&sourceAddress(draft.address)?.query.toLowerCase()===a.query.toLowerCase()&&sameUnit(a,sourceAddress(draft.address)))point={...draft,name,address:a.address,city:a.city,region:a.region,country:a.country,kind:'maps-link',osm:'',isFood:true};
      if(!point&&a&&r.resolvedAddress&&exactSourceAddress(a,r.resolvedAddress))point={...r.resolvedAddress,name};
      if(!point&&a&&geo.resolveSourceAddress)try{const p=await geo.resolveSourceAddress(a,{report:d=>diagnostics.push(d)});if(exactSourceAddress(a,p))point={...p,name};}catch{diagnostics.push({provider:'Address lookup',status:'request failed'});}
      // A saved name / partial address can be resolved by a unique real food
      // listing. Never infer a branch solely from the phone's location.
      if(!point&&geo.findRestaurant){
        let scored=[];
        try{scored=await geo.findRestaurant(want,{userLoc:userLoc(),text:[s.caption,s.location,s.sharedText].filter(Boolean).join(' ')});}catch{diagnostics.push({provider:'Business search',status:'request failed'});}
        const candidates=[];
        for(const hit of scored){
          const p=hit.place;if(hit.incomplete||!p?.isFood||!validPlaceCoords(p)||nameSimilarity(name,p.name)<0.95)continue;
          const city=a?.city||want.city, region=a?.region||want.region;
          if(city&&normName(city)!==normName(p.city))continue;
          if(region&&normName(stateAbbr(region))!==normName(stateAbbr(p.region)))continue;
          // A DC address without a quadrant is incomplete, not conflicting, if a uniquely named food listing supplies it.
          const dcMissingQuadrant=a?.region==='DC'&&!/\b(?:NW|NE|SW|SE)$/i.test(a.street)&&addressMatches(a.street,{...p,street:String(p.street||p.address.split(',')[0]).replace(/\s+(?:NW|NE|SW|SE)$/i,'')})&&(!a.zip||sourceAddress(p.address)?.zip===a.zip);
          if(a&&!exactSourceAddress(a,p)&&!dcMissingQuadrant)continue;
          if(!a&&want.address&&!addressMatches(want.address,p))continue;
          if(!a&&!want.address&&!(want.city&&want.region))continue;
          if(!sourceAddress(p.address))continue;
          if(!candidates.some(x=>haversine(x,p)<35&&normName(x.name)===normName(p.name)))candidates.push(p);
        }
        if(candidates.length===1)point=candidates[0];
        else if(candidates.length>1)diagnostics.push({provider:'Business search',status:'multiple matching locations'});
      }
      const latest=stillCurrent();if(!latest)return false;
      const i=latest.review.indexOf(r);
      if(point&&validPlaceCoords(point)){
        const p=choose(s.id,i,{...point,name,address:a?want.address:(point.address||want.address),by:'saved-location-recovery'});
        if(p&&store.flush()!==false){emit({type:'done',id:s.id,status:store.source(s.id).status,placeIds:store.source(s.id).placeIds});return true;}
        return false;
      }
      const count=(r.recoveryAttempts||0)+1, delay=retryDelays[Math.min(count-1,retryDelays.length-1)];
      store.updateSource(s.id,{review:latest.review.map(x=>x===r?{...x,recoveryAttempts:count,recoveryNextAt:Date.now()+delay,lookupDiagnostics:diagnostics.length?diagnostics.slice(-12):x.lookupDiagnostics,why:'Saved. No reliable map match yet.'}:x)});
      store.flush();return false;
    }finally{addressResolving.delete(r);}
  }
  async function recoverSaved({force=false}={}){
    if(recoveryRunning||running||store.settings.placeSearch==='off')return 0;
    recoveryRunning=true;let recovered=0;
    try{
      for(const snapshot of [...store.db.sources]){
        if(running)break;
        const s=store.source(snapshot.id);if(s?.status!=='review')continue;
        const reviews=dedupeReviews(s.review||[]);
        if(reviews.length!==(s.review||[]).length){store.updateSource(s.id,{review:reviews});store.flush();}
        for(const r of reviews){
          if(running)break;
          if(!(r.savedDestination||r.addressAccepted)||r.mapReturnAt&&Date.now()-r.mapReturnAt<MAP_RETURN_TTL||(!force&&(r.recoveryNextAt||0)>Date.now()))continue;
          try{if(await recoverOne(s,r))recovered++;}catch(e){log(e);}
        }
      }
    }finally{recoveryRunning=false;}
    return recovered;
  }

  function choose(sourceId, reviewIndex, option) {
    const s = store.source(sourceId);
    if (!s) return null;
    const r = s.review[reviewIndex];
    if(!r)return null;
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

  async function retry(sourceId, { hint, pageText, location, caption, transcript } = {}) {
    const s = store.source(sourceId);
    if (!s || activeId === sourceId) return false;
    // Preserve accepted destinations while reprocessing the remaining caption.
    const accepted=s.review.filter(r=>r.addressAccepted||r.manualDetails||r.mapDraft);
    store.updateSource(sourceId, { acceptedAddressCarry:accepted,
      transcript: transcript != null ? String(transcript).slice(0,30000) : s.transcript,
      hint: hint != null ? hint : s.hint,
      pageText: pageText != null ? String(pageText).slice(0, 3000) : s.pageText,
      location: location != null ? location : s.location,
      caption: caption != null ? caption : s.caption,
      status: 'queued', review: [],
    });
    enqueue(sourceId);
    return true;
  }

  function setMapFixTarget(target) {
    const src=target&&store.source(target.sourceId);
    if(target&&(!src?.review?.[target.reviewIndex]||src.status!=='review'))return false;
    for(const s of store.db.sources){
      const next=(s.review||[]).map(r=>r.mapReturnAt?{...r,mapReturnAt:null}:r);
      if(next.some((r,j)=>r!==s.review[j]))store.updateSource(s.id,{review:next});
    }
    if(src)store.updateSource(src.id,{review:src.review.map((r,j)=>j===target.reviewIndex?{...r,mapReturnAt:Date.now()}:r)});
    return store.flush()!==false;
  }
  function pendingMapTarget(){
    for(const s of store.db.sources){
      if(s.status!=='review')continue;
      const idx=(s.review||[]).findIndex(r=>r.mapReturnAt&&Date.now()-r.mapReturnAt<MAP_RETURN_TTL);
      if(idx>=0)return {s,idx,item:s.review[idx]};
    }
    return null;
  }
  function editReviewDetails(sourceId,idx,{name,address,allowIncomplete=false}={}){
    const s=store.source(sourceId),r=s?.review?.[idx];
    if(!r||s.status!=='review'||activeId===sourceId)throw Error('Review is no longer available');
    name=String(name||'').trim();address=String(address||'').trim();
    if(!name||name.length>160)throw Error('Enter the restaurant name');
    const a=sourceAddress(cleanVenueAddress(name,address)),draft=r.mapDraft;
    const da=sourceAddress(draft?.address);
    const sameAddress=address===String(draft?.address||'').trim()||!!(a&&da&&a.query.toLowerCase()===da.query.toLowerCase()&&a.unit.toLowerCase()===da.unit.toLowerCase())||!!(draft?.precise&&!draft.address&&address===String(r.want?.address||'').trim()&&r.mapDraft?.name&&nameSimilarity(r.mapDraft.name,name)>=0.9);
    const usePoint=!!(draft?.precise&&validPlaceCoords(draft)&&sameAddress);
    const resolved=r.resolvedAddress;
    const useResolved=!!(a&&resolved&&nameSimilarity(name,r.want.name)>=0.9&&exactSourceAddress(a,resolved)&&sourceAddress(r.want.address)?.unit.toLowerCase()===a.unit.toLowerCase());
    if(!a&&!usePoint&&!allowIncomplete)throw Error('Enter the street address, city and state (ZIP optional), or share a selected map pin');
    if(address.length>500)throw Error('Address is too long');
    const updated={...r,manualDetails:true,savedDestination:true,singleVenue:r.singleVenue??s.review.length===1,userCorrected:true,addressAccepted:!!a,acceptedAt:Date.now(),originalAddress:r.originalAddress||r.want?.address||'',want:{...r.want,name,address:a?.address||address,city:a?.city||(normName(name)===normName(r.want?.name)?r.want?.city||'':''),region:a?.region||(normName(name)===normName(r.want?.name)?r.want?.region||'':''),country:a?.country||'',addressIncomplete:!a&&!usePoint},resolvedAddress:useResolved?resolved:null,mapDraft:usePoint?draft:null,mapOrigin:r.mapOrigin||draft?.url||'',mapReturnAt:null,options:[],buildingOption:null,lookupDiagnostics:[],why:'Your restaurant details are saved'};
    const before=s.review;store.updateSource(sourceId,{review:before.map((x,j)=>j===idx?updated:x)});
    if(store.flush()===false){store.updateSource(sourceId,{review:before});throw Error('Could not save restaurant details');}
    if(useResolved){
      const p=choose(sourceId,idx,{...resolved,name,address:resolved.address||a.address,by:'tiktok-confirmed-address'});
      if(store.flush()===false)throw Error('Pin could not be saved');
      return {place:p};
    }
    if(usePoint){
      const p=choose(sourceId,idx,{...draft,name,address:updated.want.address,city:updated.want.city,region:updated.want.region,country:updated.want.country,kind:'maps-link',isFood:true,osm:'',by:'maps-link-confirmed'});
      if(store.flush()===false)throw Error('Pin could not be saved');
      return {place:p};
    }
    return {review:updated};
  }
  function stageMapReturn(target,parsed,share,finalUrl){
    const {s,idx,item}=target;
    const a=sourceAddress(share.address)||sourceAddress(parsed.query)||sourceAddress(parsed.name);
    const rawName=share.name||parsed.name||'';
    const candidateName=rawName&&!sourceAddress(rawName)&&!/^[-+]?\d+(?:\.\d+)?\s*,/.test(rawName)&&rawName!=='Pinned place'?rawName:'';
    const name=candidateName||item.want?.name||'';
    const draft={name,address:a?.address||share.address||'',precise:!!parsed.precise&&validPlaceCoords(parsed),lat:parsed.precise?parsed.lat:null,lng:parsed.precise?parsed.lng:null,url:finalUrl};
    const updated={...item,want:{...item.want,name,address:draft.address||item.want?.address||'',city:a?.city||'',region:a?.region||'',country:a?.country||''},mapDraft:draft,mapOrigin:finalUrl,mapReturnAt:null,manualDetails:true,singleVenue:item.singleVenue??s.review.length===1,options:[],addressAccepted:false,why:draft.precise?'Selected map coordinates received. Confirm the restaurant details.':'Google Maps shared a link without readable selected coordinates. Confirm details for independent address lookup.'};
    if(store.source(s.id)?.review?.[idx]!==item)return {ok:false,error:'Original review changed; open it again'};
    store.updateSource(s.id,{review:s.review.map((r,j)=>j===idx?updated:r)});
    if(store.flush()===false)throw Error('Could not save map return');
    return {ok:false,reviewReady:true,sourceId:s.id,reviewIndex:idx,error:'Confirm restaurant details'};
  }

  // A Google/Apple Maps link: exact coordinates, so no guessing needed.
  async function handleMapShare(url, text) {
    let finalUrl = url;
    if (isShortLink(url)) {try{finalUrl=await resolve(url);}catch{}}
    let parsed={};try{if(['gmaps','applemaps'].includes(platformOf(finalUrl)))parsed=parseMapUrl(finalUrl)||{};}catch{}
    const share = parseMapShareText(text) || {};
    const target=pendingMapTarget();
    if(target)return stageMapReturn(target,parsed,share,finalUrl);
    const name = share.name || parsed.name || parsed.query || 'Pinned place';
    let place = null;
    if (parsed.precise && validPlaceCoords(parsed) && name !== 'Pinned place' && !/^[-+]?\d+(?:\.\d+)?\s*,/.test(name)) {
      const a=sourceAddress(cleanVenueAddress(name,share.address))||sourceAddress(parsed.query);
      place = { name, lat: parsed.lat, lng: parsed.lng, address: a?.address||share.address||'', city:a?.city||'', region:a?.region||'',country:a?.country||'', isFood: true, kind: 'maps-link' };
      try {
        const near = await geo.search(name, { lat: parsed.lat, lng: parsed.lng, limit: 5, zoom: 16 });
        const same = near.find((n) => haversine(n, parsed) < 35 && n.isFood && nameSimilarity(n.name,name)>=0.95 && (!share.address || addressMatches(share.address,n)));
        if (same) place = { ...same, name, address: a?.address || share.address || same.address };
        else if (!place.address) { const rev = await geo.reverse(parsed.lat, parsed.lng); if (rev) place.address = rev.address; }
      } catch { /* coordinates are enough */ }
    } else {
      const q = [name, share.address].filter(Boolean).join(' ');
      let results=[];try{results=await geo.search(q, { lat: userLoc()?.lat, lng: userLoc()?.lng, limit: 5 });}catch{}
      // A viewport/search query is not a selected restaurant. Send candidates to review.
      const options=results.filter(p=>p.isFood && validPlaceCoords(p) && nameSimilarity(name,p.name)>=0.75).slice(0,6).map(p=>slimOption({place:p,score:0, reasons:['unverified map search result']}));
      const a=sourceAddress(cleanVenueAddress(name,share.address))||sourceAddress(parsed.query)||sourceAddress(parsed.name);
      const realName=name==='Pinned place'||sourceAddress(name)||/^[-+]?\d+(?:\.\d+)?\s*,/.test(name)?'':name;
      const src=store.addSource({platform:'gmaps',url:canonicalUrl(finalUrl),title:realName||'Map location',caption:share.address||'',status:'review',review:[{want:{name:realName,address:a?.address||share.address||'',city:a?.city||'',region:a?.region||'',dishes:[]},options,savedDestination:!!(realName&&a),addressAccepted:!!(realName&&a),why:'Map link has no precise restaurant pin; checking the shared address'}]});
      store.flush();
      if(realName&&a){
        await recoverOne(src,src.review[0]);
        if(src.status==='pinned')return {ok:true,placeId:src.placeIds[0],sourceId:src.id};
      }
      return {ok:false,reviewReady:!(realName&&a),savedPending:!!(realName&&a),sourceId:src.id,reviewIndex:0,error:realName&&a?'Saved. Finding its map location.':'Map link has no precise restaurant pin; review the candidates in Inbox'};
    }
    if (!place) return { ok: false, error: 'Could not read a location from that map link' };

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
    handleShare, addLink, bulkImport, retry, choose, dismiss, acceptSourceAddress, editSourceAddress, editReviewDetails, resolveAcceptedAddress, setMapFixTarget, resumePending, recoverSaved,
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
  return { name: p.name, lat: p.lat, lng: p.lng, address: p.address, city: p.city, region: p.region, country: p.country, osm: p.osm, kind: p.kind, isFood: p.isFood, precision:p.precision, addressProvider:p.addressProvider, score: Math.round(o.score * 100) / 100, reasons: o.reasons || [] };
}
