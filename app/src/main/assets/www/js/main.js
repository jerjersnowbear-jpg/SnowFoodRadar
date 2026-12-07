// SnowFood Radar: app start-up, tabs, live progress, search and map filters.

import { native } from './bridge.js';
import { createStore } from './store.js';
import { createGeo } from './engine/geo.js';
import { createAi } from './engine/ai.js';
import { createIngest } from './engine/ingest.js';
import { PLATFORMS } from './engine/links.js';
import { normName, sourceAddress, exactSourceAddress, validPlaceCoords } from './engine/match.js';
import { cuisineById } from './data/food.js';
import { createMapView } from './ui/mapview.js';
import { $, $$, esc, icon, toast, closeSheet, closeDialog, sheetOpen, safeImg } from './ui/dom.js';
import { haversine, hype } from './ui/spatial.js';
import { renderInbox, inboxActions } from './ui/screens/inbox.js';
import { renderNearby, nearbyActions } from './ui/screens/nearby.js';
import { renderYou, youActions } from './ui/screens/you.js';
import { openPlace, placeActions, refreshPlaceSheet } from './ui/screens/place.js';
import { openReview, reviewActions } from './ui/screens/review.js';
import { loadSamples } from './ui/sample.js';
import { brandMark, mapPreviewMarkup, wireSignature } from './ui/signature.js';

const store = createStore(native);
store.load();
function applyAppearance(){
  const mode=store.settings.appearance;
  document.documentElement.dataset.appearance=mode==='light'?'light':'dark';
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content',mode==='light'?'#f7f6f0':'#11191a');
}
applyAppearance();

const state = {
  tab: 'map',
  savedMode: 'collection',
  mapPreviewCollapsed: false,
  filter: { status: 'all', cuisine: null, list: null },
  query: '',
  loc: null,
  heat: false,
  nearby: { radius: 10, mode: 'around', route: null, corridor: 10, lastPick: [] },
  openPlaceId: null,
  openReview: null,
  picking: null,
};

const geo = createGeo({ http: native.http, settings: () => store.settings });
const ai = createAi({ http: native.http, native, settings: () => store.settings, getKey: () => native.getSecret('gemini') });
const ingest = createIngest({ store, geo, ai, native, userLoc: () => state.loc, hasAiKey: () => !!native.getSecret('gemini') });

const ctx = {
  store, geo, ai, ingest, native, state, mapView: null,
  go, render, refreshMap, visiblePlaces, getLoc, pickOnMap,
  openPlace: (id, opts) => openPlace(ctx, id, opts),
  openReview: (sid, i) => openReview(ctx, sid, i),
  hype: (p) => hype(p, store.db.sources),
  distanceTo: (p) => (state.loc && p.lat != null ? haversine(state.loc, p) : null),
  syncAlerts,
};

const actions = { ...inboxActions, ...nearbyActions, ...youActions, ...placeActions, ...reviewActions };

// ---------- tabs ----------

function go(tab, { keepSheet = false } = {}) {
  state.tab = tab;
  if (!keepSheet) closeSheet();
  $('#tabs button').forEach((b) => {const active=b.dataset.tab===tab;b.classList.toggle('on',active);if(active)b.setAttribute('aria-current','page');else b.removeAttribute('aria-current');});
  $$('.view').forEach((v) => v.classList.toggle('on', v.id === 'view-' + tab));
  $('#pulse').classList.toggle('top', tab !== 'map');
  renderTab();
  if (tab === 'map') setTimeout(() => ctx.mapView?.resize(), 30);
}

function renderTab() {
  if (state.tab === 'inbox') renderInbox(ctx);
  else if (state.tab === 'nearby') renderNearby(ctx);
  else if (state.tab === 'you') renderYou(ctx);
  else renderMapOverlay();
}

let renderTimer = null;
function render() {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(() => {
    applyAppearance();
    renderTab();
    refreshMap();
    renderBadge();
    if (state.openPlaceId && sheetOpen()) refreshPlaceSheet(ctx);
  }, 40);
}

function renderBadge() {
  const n = store.db.sources.filter(s=>s.status==='review'&&s.review?.some(r=>!r.savedDestination&&!r.addressAccepted)).length;
  const b = $('#inbox-badge');
  b.textContent = n;
  b.classList.toggle('hidden', !n);
}

// ---------- map ----------

function visiblePlaces() {
  const f = state.filter;
  const q = normName(state.query);
  return store.db.places.filter((p) => {
    if (f.status !== 'all' && p.status !== f.status) return false;
    if (f.cuisine && p.cuisine !== f.cuisine) return false;
    if (f.list && !p.lists.includes(f.list)) return false;
    if (q && !matchesQuery(p, q)) return false;
    return true;
  });
}

function matchesQuery(p, q) {
  const srcs = p.sourceIds.map((id) => store.source(id)).filter(Boolean);
  const hay = normName([p.name, p.city, p.region, p.address, p.cuisineText, cuisineById(p.cuisine)?.label, p.notes,
    ...p.dishes.map((d) => d.name), ...srcs.map((s) => s.author), ...srcs.map((s) => (s.caption || '').slice(0, 300))].join(' '));
  return q.split(' ').every((w) => hay.includes(w));
}

let lastMapSig = '';
function refreshMap() {
  if (!ctx.mapView) return;
  const list = visiblePlaces();
  const sig = list.map((p) => `${p.id}${p.status}${p.emoji}${p.sourceIds.length}${p.lat}${p.lng}`).join('|');
  if (sig !== lastMapSig) { lastMapSig = sig; ctx.mapView.setPlaces(list); }
  renderMapOverlay();
}

let previewSig='';
function renderMapOverlay() {
  const db = store.db;
  const f = state.filter;
  const cuisines = [...new Set(db.places.map((p) => p.cuisine).filter(Boolean))].map(cuisineById).filter(Boolean);
  const want = db.places.filter((p) => p.status === 'want').length;
  const been = db.places.filter((p) => p.status === 'been').length;
  const chip = (act, val, label, on) => `<button class="chip ${on ? 'on' : ''}" data-act="${act}" data-v="${esc(val)}">${label}</button>`;
  $('#map-chips').innerHTML = db.places.length ? [
    chip('filter-status', 'all', `All <span class="dim">${db.places.length}</span>`, f.status === 'all' && !f.cuisine && !f.list),
    chip('filter-status', 'want', `Want to go <span class="dim">${want}</span>`, f.status === 'want'),
    chip('filter-status', 'been', `Been there <span class="dim">${been}</span>`, f.status === 'been'),
    ...db.lists.filter((l) => db.places.some((p) => p.lists.includes(l.id))).map((l) => chip('filter-list', l.id, `${esc(l.emoji)} ${esc(l.name)}`, f.list === l.id)),
    ...cuisines.map((c) => chip('filter-cuisine', c.id, `${c.emoji} ${esc(c.label)}`, f.cuisine === c.id)),
  ].join('') : '';
  const preview=$('#map-preview'),track=$('#map-preview-track');
  const visible=visiblePlaces().filter(p=>validPlaceCoords(p));
  const show=visible.length>0&&!state.picking;
  preview.classList.toggle('hidden',!show);preview.classList.toggle('collapsed',state.mapPreviewCollapsed);
  $('#view-map').classList.toggle('has-previews',show&&!state.mapPreviewCollapsed);
  const previewToggle=preview.querySelector('[data-act=toggle-map-preview]');previewToggle.textContent=state.mapPreviewCollapsed?'Show':'Hide';previewToggle.setAttribute('aria-expanded',String(!state.mapPreviewCollapsed));
  const markup=show?mapPreviewMarkup(ctx,visible):'';
  if(markup!==previewSig){previewSig=markup;const left=track.scrollLeft;track.innerHTML=markup;track.scrollLeft=left;}
  const empty = $('#map-empty');
  $('#view-map').classList.toggle('empty', !db.places.length && !state.picking);
  if (!db.places.length && !state.picking) {
    empty.classList.remove('hidden');
    const working = ingest.busy;
    empty.innerHTML = `
      <div class="signature-onboard-art">${brandMark()}<div class="orbit o1">🍜</div><div class="orbit o2">🌮</div><div class="orbit o3">🍕</div></div><div class="kicker">SnowFood Radar</div>
      <h1 style="margin-top:22px">${working ? 'Scanning your first find…' : 'Your food radar is empty'}</h1>
      <p>${working ? 'Finding the restaurant and its map location.' : 'Send it the food videos you save, and it builds your personal map of places to eat.'}</p>
      <ol class="steps">
        <li><i>1</i><span>In TikTok, Instagram or Facebook, tap <b>Share</b> on a food video.</span></li>
        <li><i>2</i><span>Pick <b>SnowFood Radar</b> (under <b>More</b> the first time).</span></li>
        <li><i>3</i><span>It reads the post, finds the restaurant and pins it here.</span></li>
      </ol>
      <div class="row"><button class="btn primary" data-act="go-inbox">Paste a link</button><button class="btn" data-act="load-samples">Try sample spots</button></div>`;
  } else empty.classList.add('hidden');
}

function initMap() {
  const container = $('#map');
  const last = store.db.places.length ? null : null;
  ctx.mapView = createMapView({
    container,
    initial: { mode: store.settings.mapStyle, center: last },
    onSelect: (id) => { if (id) ctx.openPlace(id, { fly: false }); else if (state.openPlaceId) closeSheet(); },
    onOffline: (msg, transient) => {
      const b = $('#map-banner');
      if (transient && !b.classList.contains('hidden')) return;
      b.textContent = msg || 'You seem to be offline. Saved spots still work; street detail needs internet.';
      b.classList.remove('hidden');
      clearTimeout(b._t);
      b._t = setTimeout(() => b.classList.add('hidden'), transient ? 5000 : 9000);
    },
  });
  ctx.mapView.init().then(() => ctx.mapView.ready).then(() => {
    lastMapSig = '';
    refreshMap();
    const pts = visiblePlaces();
    if (pts.length) ctx.mapView.fit(pts);
    else if (state.loc) ctx.mapView.flyTo(state.loc.lat, state.loc.lng, 10);
  }).catch((e) => console.error('map', e));
}

async function getLoc({ prompt = true, center = false } = {}) {
  const r = await native.location({ prompt });
  if (r && r.ok) {
    state.loc = { lat: r.lat, lng: r.lng, ts: Date.now() };
    ctx.mapView?.setMe(state.loc);
    if (center) ctx.mapView?.flyTo(r.lat, r.lng, 12.5);
    return state.loc;
  }
  if (prompt && r && r.error && r.error !== 'permission') toast(r.error);
  if (prompt && r && r.error === 'permission') toast('Location is off for SnowFood Radar');
  return null;
}

// Let the user drop a pin by moving the map under a crosshair.
function pickOnMap({ lat, lng } = {}) {
  return new Promise((resolve) => {
    closeSheet();
    go('map');
    if (lat != null) ctx.mapView?.flyTo(lat, lng, 15);
    state.picking = resolve;
    $('#pick').classList.remove('hidden');
    renderMapOverlay();
    $('#map-empty').classList.add('hidden');
    toast('Move the map so the pin sits on the restaurant');
  });
}

function endPick(value) {
  const r = state.picking;
  state.picking = null;
  $('#pick').classList.add('hidden');
  renderMapOverlay();
  if (r) r(value);
}

// ---------- search ----------

let searchSeq = 0;
function renderSearch() {
  const q = $('#search').value.trim();
  state.query = q;
  refreshMap();
  const box = $('#search-results');
  if (!q) { box.classList.add('hidden'); return; }
  const hits = visiblePlaces().slice(0, 8);
  const html = hits.map((p) => `<button data-act="open-place" data-id="${p.id}"><span style="font-size:22px">${esc(p.emoji)}</span><span class="grow"><b class="ell" style="display:block">${esc(p.name)}</b><span class="small muted ell" style="display:block">${esc([cuisineById(p.cuisine)?.label, p.city, p.dishes.slice(0, 2).map((d) => d.name).join(', ')].filter(Boolean).join(' · '))}</span></span></button>`).join('');
  box.innerHTML = html + `<button data-act="search-world" data-q="${esc(q)}">${icon('search')}<span class="grow">Find “${esc(q)}” on the map</span></button>`;
  box.classList.remove('hidden');
}

async function searchWorld(q) {
  const my = ++searchSeq;
  try {
    const address=sourceAddress(q);
    const point=address?await geo.resolveSourceAddress(address):null;
    const res=address?(point&&validPlaceCoords(point)&&exactSourceAddress(address,point)?[{...point,name:address.street}]:[]):await geo.lookup(q, state.loc || ctx.mapView?.center());
    if (my !== searchSeq) return;
    const box = $('#search-results');
    if (!res.length) { toast(address?'Address coordinates unavailable; you can still save the address in the restaurant review.':'Nothing found for that'); return; }
    box.innerHTML = res.slice(0, 6).map((r) => `<button data-act="fly" data-lat="${r.lat}" data-lng="${r.lng}"><span style="font-size:20px">${r.isFood ? '🍽️' : '📍'}</span><span class="grow"><b class="ell" style="display:block">${esc(r.name)}</b><span class="small muted ell" style="display:block">${esc(r.address || '')}</span></span></button>`).join('');
    box.classList.remove('hidden');
  } catch (e) { toast(String(e.message || e)); }
}

// ---------- live progress pill ----------

let pulseTimer = null;
function pulse(html, ms) {
  const el = $('#pulse');
  el.innerHTML = html;
  el.classList.add('show');
  clearTimeout(pulseTimer);
  if (ms) pulseTimer = setTimeout(() => el.classList.remove('show'), ms);
}

function sourceLabel(s) {
  const plat = PLATFORMS[s.platform]?.label || 'Post';
  return s.author ? `${plat} · ${s.author}` : plat;
}

ingest.on((e) => {
  const s = store.source(e.id);
  if (e.type === 'duplicate') {
    const orig = store.source(e.of);
    toast('Already saved. Showing it.');
    if (orig && orig.placeIds[0]) ctx.openPlace(orig.placeIds[0]);
    return;
  }
  if (!s) return;
  const thumb = safeImg(s.thumb);
  if (e.type === 'start' || e.type === 'step') {
    pulse(`<div class="radar mini"><div class="sweep"></div></div>${thumb ? `<img class="thumb" src="${esc(thumb)}" alt="">` : ''}
      <div class="grow"><div class="t1 ell">Finding your next favorite…</div><div class="signature-progress" aria-hidden="true"><i></i></div><div class="t2 ell">${esc(sourceLabel(s))}${ingest.queued > 1 ? ` · ${ingest.queued - 1} more waiting` : ''}</div></div>`);
  } else if (e.type === 'done') {
    if (e.status === 'pinned') {
      const names = (e.placeIds || s.placeIds).map((id) => store.place(id)?.name).filter(Boolean);
      const first = (e.placeIds || s.placeIds)[0];
      pulse(`<div class="done-ico signature-success">${icon('check')}</div><div class="grow"><div class="t1 ell">Saved to your map</div><div class="t2 ell">${esc(names.join(', ')||sourceLabel(s))}</div></div><button class="btn small primary" data-act="open-place" data-id="${first}">View</button>`, 6500);
      if (first && state.tab === 'map' && !sheetOpen()) { ctx.mapView?.select(first); }
    } else if (e.status === 'review') {
      pulse(`<div class="done-ico" style="background:rgba(255,181,71,.15)">👀</div><div class="grow"><div class="t1 ell">Confirm your place</div><div class="t2 ell">${esc(sourceLabel(s))}</div></div><button class="btn small amber" data-act="open-review" data-id="${s.id}" data-i="0">Confirm</button>`, 9000);
    } else if (e.status === 'notfood') {
      pulse(`<div class="done-ico" style="background:var(--panel2)">🤔</div><div class="grow"><div class="t1">That didn't look like food</div><div class="t2 ell">Saved in Inbox if you want to add it anyway</div></div>`, 5000);
    } else {
      pulse(`<div class="done-ico" style="background:var(--panel2)">⚠️</div><div class="grow"><div class="t1">Couldn't read that one</div><div class="t2 ell">${esc(s.error || 'Saved in Inbox')}</div></div>`, 6000);
    }
    render();
  }
});

// ---------- alerts ----------

let alertTimer = null;
function syncAlerts(force = false) {
  clearTimeout(alertTimer);
  alertTimer = setTimeout(async () => {
    if (!store.settings.alertsOn || !native.available) return;
    const want = store.db.places.filter((p) => p.status === 'want' && p.lat != null);
    const ref = state.loc;
    const ranked = ref ? want.map((p) => ({ p, d: haversine(ref, p) })).sort((a, b) => a.d - b.d).map((x) => x.p) : want;
    const list = ranked.slice(0, 40).map((p) => ({ id: p.id, name: p.name, emoji: p.emoji, lat: p.lat, lng: p.lng, videos: p.sourceIds.length, dish: p.dishes.find((d) => !d.tried)?.name || '' }));
    const r = await native.setAlerts(list, store.settings.alertRadiusM || 400);
    if (force && r && !r.ok) toast(r.error || 'Could not turn on alerts');
  }, force ? 0 : 1500);
}

// ---------- events ----------

document.addEventListener('click', async (ev) => {
  const tab = ev.target.closest('#tabs button');
  if (tab) { go(tab.dataset.tab); return; }
  const el = ev.target.closest('[data-act]');
  if (!el) return;
  if (el.tagName === 'A') ev.preventDefault();
  if (el.closest('#pulse')) $('#pulse').classList.remove('show');
  const act = el.dataset.act;
  switch (act) {
    case 'filter-status': state.filter = { status: el.dataset.v, cuisine: null, list: null }; refreshMap(); fitVisible(); return;
    case 'filter-cuisine': state.filter = { ...state.filter, cuisine: state.filter.cuisine === el.dataset.v ? null : el.dataset.v, list: null }; refreshMap(); fitVisible(); return;
    case 'filter-list': state.filter = { ...state.filter, list: state.filter.list === el.dataset.v ? null : el.dataset.v, cuisine: null }; refreshMap(); fitVisible(); return;
    case 'open-place': $('#search-results').classList.add('hidden'); ctx.openPlace(el.dataset.id); return;
    case 'open-review': ctx.openReview(el.dataset.id, +(el.dataset.i || 0)); return;
    case 'close-sheet': closeSheet();return;
    case 'toggle-map-preview': state.mapPreviewCollapsed=!state.mapPreviewCollapsed;renderMapOverlay();return;
    case 'go-inbox': state.savedMode='activity';go('inbox'); setTimeout(() => $('#add-url')?.focus(), 80); return;
    case 'load-samples': { const n = loadSamples(store); toast(`Added ${n} sample spots`); refreshMap(); setTimeout(() => ctx.mapView?.fit(store.db.places), 300); return; }
    case 'search-world': searchWorld(el.dataset.q); return;
    case 'fly': $('#search-results').classList.add('hidden'); ctx.mapView?.flyTo(+el.dataset.lat, +el.dataset.lng, 14); return;
    case 'pick-ok': endPick(ctx.mapView.center()); return;
    case 'pick-cancel': endPick(null); return;
    default:
      if (actions[act]) {
        try { await actions[act](ctx, el, ev); } catch (e) { console.error(e); toast(String(e.message || e)); }
      }
  }
});

function fitVisible() { const v = visiblePlaces(); if (v.length) ctx.mapView?.fit(v); }

$('#scrim').addEventListener('click', () => { if (!closeDialog()) closeSheet(); });
$('#btn-locate').addEventListener('click', () => getLoc({ prompt: true, center: true }));
$('#btn-fit').addEventListener('click', () => { const v = visiblePlaces(); if (v.length) ctx.mapView?.fit(v); else toast('No spots to show yet'); });
$('#btn-heat').addEventListener('click', (e) => {
  state.heat = !state.heat;
  ctx.mapView?.setHeat(state.heat);
  e.currentTarget.classList.toggle('on', state.heat);
  toast(state.heat ? 'Heat map on: where your saves cluster' : 'Heat map off');
});
$('#search').addEventListener('input', renderSearch);
$('#search').addEventListener('keydown', (e) => { if (e.key === 'Enter') { const q = e.target.value.trim(); if (q && !visiblePlaces().length) searchWorld(q); e.target.blur(); } });
$('#search').addEventListener('focus', renderSearch);
document.addEventListener('pointerdown', (e) => { if (!e.target.closest('.search-wrap')) $('#search-results').classList.add('hidden'); });

store.subscribe(() => render());

// ---------- native hooks ----------

window.SnowApp = {
  async onNative(json) {
    let msg;
    try { msg = typeof json === 'string' ? JSON.parse(json) : json; } catch { return; }
    if (msg.type === 'openPlace') { go('map'); ctx.openPlace(msg.id); return; }
    if (msg.type === 'debugEval') { try { (0, eval)(msg.js); } catch (e) { console.error('debugEval', e); } return; }
    if (msg.type === 'share') {
      closeSheet();
      if (state.tab !== 'map' && state.tab !== 'inbox') go('map');
      const r = await ingest.handleShare({ text: msg.text, subject: msg.subject, media: msg.media || [] });
      if (r.kind === 'map') {
        if (r.ok) { toast(r.fixed ? 'Fixed with your map link' : 'Pinned from your map link'); go('map'); ctx.openPlace(r.placeId); }
        else if(r.savedPending){go('inbox');toast('Saved. Finding its map location.');}
        else if(r.reviewReady){go('inbox');ctx.openReview(r.sourceId,r.reviewIndex||0);toast('Confirm restaurant details');}
        else { toast(r.error); if(String(r.error||'').includes('review the candidates')) go('inbox'); }
      } else {
        const dup = r.created.find((c) => c.duplicate);
        if (dup && r.created.length === 1) {
          toast('Already saved');
          if (dup.source.placeIds[0]) { go('map'); ctx.openPlace(dup.source.placeIds[0]); }
        } else if (!r.created.length) toast('Nothing to add in that share');
      }
    }
  },
  onBack() {
    if (closeDialog()) return true;
    if (state.picking) { endPick(null); return true; }
    if (closeSheet()) return true;
    if (!$('#search-results').classList.contains('hidden')) { $('#search-results').classList.add('hidden'); return true; }
    if (state.query) { $('#search').value = ''; renderSearch(); return true; }
    if (state.tab !== 'map') { go('map'); return true; }
    return false;
  },
  onPause() { store.flush(); },
  // Used by automated device tests (debug builds only) to move around the app.
  debug: {
    go: (tab) => go(tab),
    openFirstPlace: () => { const p = store.db.places[0]; if (p) ctx.openPlace(p.id); },
    openFirstReview: () => { const s = store.db.sources.find((x) => x.status === 'review'); if (s) ctx.openReview(s.id, 0); },
    fitAll: () => ctx.mapView?.fit(store.db.places),
    // Exercised through the debug-only native evaluation bridge on a disposable
    // emulator. Uses the same native HTTP and review methods as actual users.
    // Captions from user-reported failures; disposable debug emulator only.
    async verifyTikTokCaption(name,caption){
      const source=store.addSource({platform:'tiktok',status:'review',caption,title:'TikTok caption regression: '+name});
      await ingest.retry(source.id,{caption});
    },
    async verifyManualAddress(name,address){
      const source=store.addSource({platform:'manual',status:'review',caption:address,review:[{want:{name,address},options:[],why:'Android live address regression'}]});
      ctx.openReview(source.id,0);
      const sheet=document.querySelector('#sheet-body');
      const help=sheet.querySelector('#review-help');
      const visibleActions=[...sheet.querySelectorAll('button[data-act]')].filter(b=>!b.closest('details'));
      if(!help||help.open||visibleActions.length!==1||visibleActions[0].dataset.act!=='save-review-details')throw Error('Review is not streamlined');
      visibleActions[0].click();
      if(document.querySelector('#sheet').classList.contains('show'))throw Error('Save did not close review');
    },
    verifySignatureUi(){
      const assert=(condition,message)=>{if(!condition)throw Error(message);};
      go('inbox');state.savedMode='collection';renderTab();
      assert(!!$('#collection-results .signature-place'),'Collection cards missing');
      const initial=store.db.places.length;
      $('[data-act=collection-layout][data-v=list]').click();
      assert(!!$('#collection-results .signature-collection.list'),'List switch failed');
      $('[data-act=collection-layout][data-v=gallery]').click();
      assert(!!$('#collection-results .signature-collection.gallery'),'Gallery switch failed');
      const search=$('#collection-search');search.value='__no_place_matches__';search.dispatchEvent(new Event('input'));
      assert(!$('#collection-results .signature-place'),'Collection search failed');
      search.value='';search.dispatchEvent(new Event('input'));
      assert($('#collection-results').querySelectorAll('.signature-place').length===initial,'Collection count changed');
      go('map');assert(!$('#map-preview').classList.contains('hidden'),'Map preview missing');
      $('[data-act=toggle-map-preview]').click();assert($('#map-preview').classList.contains('collapsed'),'Map preview collapse failed');
      $('[data-act=toggle-map-preview]').click();assert(!$('#map-preview').classList.contains('collapsed'),'Map preview restore failed');
      ctx.openPlace(store.db.places[0].id);assert(!!$('#sheet-foot [data-act=directions]'),'Sticky directions missing');
      closeSheet();go('you');assert(!!$('.passport-hero')&&!!$('.signature-list-grid'),'Passport design missing');
      $('[data-act=appearance][data-v=light]').click();applyAppearance();assert(document.documentElement.dataset.appearance==='light','Light appearance failed');
      renderTab();$('[data-act=appearance][data-v=dark]').click();applyAppearance();assert(document.documentElement.dataset.appearance==='dark','Dark appearance failed');
      assert(store.db.places.length===initial,'UI altered saved places');
      console.info('SIGNATURE_UI_CHECKS_PASSED');
    },
    summary: () => JSON.stringify(store.db.sources.map((s) => ({ url: s.url, status: s.status, caption: (s.caption || '').slice(0, 80), places: s.placeIds.map((id) => store.place(id)?.name) }))),
  },
  onResume() { getLoc({ prompt: false }); ingest.resumePending(); recoverWhenIdle(); },
};

// ---------- start ----------

wireSignature();
initMap();
render();
native.ready();
ingest.resumePending();
getLoc({ prompt: false }).then(() => syncAlerts());

// Resume existing saved destinations without requiring the user to reopen each card.
function recoverWhenIdle(){if(!document.hidden&&!sheetOpen()&&!ingest.busy)ingest.recoverSaved().catch(console.error);}
setTimeout(recoverWhenIdle,1500);
setInterval(recoverWhenIdle,30000);
window.addEventListener('online',recoverWhenIdle);
