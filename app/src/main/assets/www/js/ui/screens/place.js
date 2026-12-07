// The restaurant sheet: what to order, which videos it came from, been/want, notes, lists.

import { $, esc, icon, openSheet, updateSheet, closeSheet, sheetOpen, toast, dialog, confirmDialog, promptDialog, timeAgo, safeImg } from '../dom.js';
import { CUISINES, cuisineById, emojiFor } from '../../data/food.js';
import { PLATFORMS } from '../../engine/links.js';
import { placeCuisineLabel } from '../../store.js';
import { fmtDist } from '../spatial.js';
import { directionsUrl } from '../exports.js';
import { cuisineIcon, platformGlyph } from '../signature.js';

export function openPlace(ctx, id, { fly = true } = {}) {
  const p = ctx.store.place(id);
  if (!p) return;
  if (ctx.state.tab !== 'map') ctx.go('map', { keepSheet: true });
  openSheet(html(ctx, p), {className:'signature-profile',foot:profileFoot(p),
    onClose: () => { ctx.state.openPlaceId = null; ctx.mapView?.select(null, { fly: false }); },
  });
  ctx.state.openPlaceId = id;
  ctx.mapView?.select(id, { fly });
  wire(ctx);
}

export function refreshPlaceSheet(ctx) {
  const p = ctx.store.place(ctx.state.openPlaceId);
  if (!p) { closeSheet(); return; }
  const body = $('#sheet-body');
  const notes = body.querySelector('#place-notes');
  if (notes && document.activeElement === notes) return; // don't clobber typing
  const top = body.scrollTop;
  const expanded=!!body.querySelector('.signature-details')?.open;
  updateSheet(html(ctx, p));
  if(expanded)body.querySelector('.signature-details').open=true;
  body.scrollTop = top;
  wire(ctx);
}

function wire(ctx) {
  const notes = $('#place-notes');
  if (notes) notes.addEventListener('change', () => ctx.store.updatePlace(ctx.state.openPlaceId, { notes: notes.value.slice(0, 4000) }));
}

function platBadge(s) {
  const pl = PLATFORMS[s.platform] || PLATFORMS.web;
  return `<span class="plat">${platformGlyph(s.platform)}${esc(pl.label)}</span>`;
}

function profileFoot(p){return `<button class="btn primary block" data-act="directions">${icon('nav')} Directions</button>`;}
function html(ctx, p) {
  const db = ctx.store.db;
  const srcs = p.sourceIds.map((id) => ctx.store.source(id)).filter(Boolean);
  const thumb = safeImg(srcs.find((s) => safeImg(s.thumb))?.thumb);
  const d = ctx.distanceTo(p);
  const been = p.status === 'been';
  const meta = [placeCuisineLabel(p), p.price, p.city].filter(Boolean).join(' · ');
  const sub = [d != null ? fmtDist(d, ctx.store.settings.units) + ' away' : '', srcs.length ? `saved from ${srcs.length} ${srcs.length === 1 ? 'video' : 'videos'}` : ''].filter(Boolean).join(' · ');
  const watchable = srcs.filter((s) => s.url && s.platform !== 'gmaps');

  return `
  <div class="hero ${thumb?'place-hero':''}">
    ${thumb?`<div class="place-cover"><img src="${esc(thumb)}" alt="Saved video cover"><span class="cover-label">${esc(p.emoji)} From your saved video</span>${watchable.length?`<button class="cover-play" data-act="watch" aria-label="Watch original video">${icon('play')}</button>`:''}</div>`:`<div class="avatar ${been?'been':''}">${cuisineIcon(p.cuisine)}</div>`}
    <div class="grow">
      <h2>${esc(p.name)}</h2>
      ${meta ? `<div class="muted small" style="margin-top:3px">${esc(meta)}</div>` : ''}
      ${sub ? `<div class="dim small">${esc(sub)}</div>` : ''}
      ${p.sample ? '<div class="tiny" style="color:var(--amber);margin-top:4px">SAMPLE SPOT</div>' : ''}
    </div>
  </div>
  <div class="seg">
    <button class="want ${!been ? 'on' : ''}" data-act="set-status" data-v="want">Want to go</button>
    <button class="been ${been ? 'on' : ''}" data-act="set-status" data-v="been">Been here</button>
  </div>
  <div class="actions signature-profile-actions">
    <button data-act="watch" ${watchable.length ? '' : 'disabled style="opacity:.4"'}>${icon('play')}Watch</button>
    <button data-act="share-place">${icon('share')}Share</button>
    <button data-act="edit-place">${icon('edit')}Edit</button>
  </div>
  ${p.match?.precision?`<div class="branch-note">${icon('pin')}<span class="grow">${esc(p.match.precision==='building-approximate'?'Approximate building location; lettered unit not verified':p.match.precision==='interpolated'?'Approximate street location':'Address location, not a verified storefront')} · ${esc(p.match.addressProvider||'Address lookup')}</span></div>`:''}
  ${p.match?.branchGuess ? `<div class="branch-note">${icon('pin')}<span class="grow">Older automatic branch guess. Verify this address and its linked videos before traveling.</span></div>` : ''}
  ${p.branches && p.branches.length ? `<div class="branch-note">${icon('pin')}<span class="grow">One of ${p.branches.length + 1} locations with this name. Not the one from the video?</span><button class="btn small" data-act="change-branch">Change</button></div>` : ''}

  <div class="section">
    <div class="section-h"><h3>Order this</h3><button class="btn small ghost" data-act="add-dish">${icon('plus')} Dish</button></div>
    ${p.dishes.length ? `<div class="dish-grid">${p.dishes.map((dd, i) => `<button class="chip dish ${dd.tried ? 'tried' : ''}" data-act="toggle-dish" data-i="${i}">${esc(dd.name)}${dd.sourceIds && dd.sourceIds.length > 1 ? ` <span class="hype">×${dd.sourceIds.length}</span>` : ''}</button>`).join('')}</div>
      <div class="tiny dim" style="margin-top:8px">Tap a dish once you've tried it.</div>` : '<div class="muted small">No dishes yet. Add the one that made you save it.</div>'}
  </div>

  ${been ? `
  <div class="section">
    <h3 style="margin-bottom:10px">Worth going back?</h3>
    <div class="verdict">${[['yes', 'Yes'], ['maybe', 'Maybe'], ['no', 'Nope']].map(([v, l]) => `<button class="${p.verdict === v ? 'on' : ''}" data-act="verdict" data-v="${v}">${l}</button>`).join('')}</div>
    <div class="stars" style="margin-top:10px">${[1, 2, 3, 4, 5].map((n) => `<button class="${(p.rating || 0) >= n ? 'on' : ''}" data-act="rate" data-v="${n}" aria-label="${n} stars">★</button>`).join('')}</div>
  </div>` : ''}

  <div class="section">
    <h3 style="margin-bottom:4px">Saved from</h3>
    ${srcs.length ? srcs.map((s) => `
      <div class="src">
        <div class="thumb">${safeImg(s.thumb) ? `<img src="${esc(safeImg(s.thumb))}" alt="">` : esc(p.emoji)}</div>
        <div class="grow">
          <div class="row wrap" style="gap:6px">${platBadge(s)}<span class="small muted ell">${esc(s.author || '')}</span><span class="tiny dim">${timeAgo(s.createdAt)}</span></div>
          ${s.caption ? `<div class="small clamp2 selectable" style="margin-top:5px">${esc(s.caption)}</div>` : ''}
          ${s.url ? `<button class="btn small" style="margin-top:8px" data-act="open-url" data-url="${esc(s.url)}">${icon('play')} Open ${esc(PLATFORMS[s.platform]?.label || 'link')}</button>` : ''}
        </div>
      </div>`).join('') : '<div class="muted small">Added by hand.</div>'}
  </div>

  <div class="section">
    <h3 style="margin-bottom:8px">Notes</h3>
    <textarea id="place-notes" class="field selectable" placeholder="Parking, wait times, who to bring…">${esc(p.notes)}</textarea>
  </div>

  <div class="section">
    <div class="section-h"><h3>Lists</h3><button class="btn small ghost" data-act="new-list">${icon('plus')} List</button></div>
    <div class="chips wrap">${db.lists.map((l) => `<button class="chip ${p.lists.includes(l.id) ? 'on' : ''}" data-act="toggle-list" data-v="${l.id}">${esc(l.emoji)} ${esc(l.name)}</button>`).join('')}</div>
  </div>

  <details class="section small dim signature-details"><summary>Location and place management</summary><div style="line-height:1.6">
    ${p.address ? `📍 <span class="selectable">${esc(p.address)}</span><br>` : ''}
    ${p.match ? `Found by: ${esc(matchLabel(p.match))}<br>` : ''}
    Added ${timeAgo(p.createdAt)}${p.visitedAt ? ` · visited ${timeAgo(p.visitedAt)}` : ''}
    <div class="row" style="margin-top:12px">
      <button class="btn small" data-act="move-pin">${icon('pin')} Move pin</button>
      <button class="btn small danger" data-act="delete-place">Delete spot</button>
    </div>
  </div></details>`;
}

function matchLabel(m) {
  const by = { osm: 'OpenStreetMap match', address: 'street address in the post', 'maps-link': 'your map link', picked: 'you picked it', dropped: 'you dropped the pin', sample: 'sample data', manual: 'added by hand' }[m.by] || m.by;
  return m.score ? `${by} (${Math.round(m.score * 100)}%)` : by;
}

const cur = (ctx) => ctx.store.place(ctx.state.openPlaceId);

export const placeActions = {
  'set-status'(ctx, el) {
    const p = cur(ctx); if (!p) return;
    const v = el.dataset.v;
    ctx.store.updatePlace(p.id, { status: v, visitedAt: v === 'been' ? (p.visitedAt || Date.now()) : p.visitedAt });
    ctx.native.haptic(v === 'been' ? 'success' : 'tick');
    if (v === 'been') toast('Stamped in your passport 🛂');
  },
  directions(ctx) { const p = cur(ctx); if (p) ctx.native.openExternal(directionsUrl(p)); },
  watch(ctx) {
    const p = cur(ctx); if (!p) return;
    const s = p.sourceIds.map((id) => ctx.store.source(id)).find((x) => x && x.url && x.platform !== 'gmaps');
    if (s) ctx.native.openExternal(s.url);
  },
  'open-url'(ctx, el) { ctx.native.openExternal(el.dataset.url); },
  'share-place'(ctx) {
    const p = cur(ctx); if (!p) return;
    const srcs = p.sourceIds.map((id) => ctx.store.source(id)).filter((s) => s && s.url);
    const dishes = p.dishes.slice(0, 3).map((d) => d.name).join(', ');
    const text = [`${p.emoji} ${p.name}`, p.address, dishes ? `Get the ${dishes}` : '', `https://www.google.com/maps/search/?api=1&query=${p.lat},${p.lng}`, srcs[0] ? `Saw it here: ${srcs[0].url}` : ''].filter(Boolean).join('\n');
    ctx.native.share(text, p.name);
  },
  async 'edit-place'(ctx) {
    const p = cur(ctx); if (!p) return;
    const v = await dialog(`<h2>Edit spot</h2>
      <label class="lbl">Name</label><input class="field selectable" id="e-name" value="${esc(p.name)}">
      <label class="lbl">Type of food</label><select class="field" id="e-cuisine"><option value="">Other</option>${CUISINES.map((c) => `<option value="${c.id}" ${p.cuisine === c.id ? 'selected' : ''}>${c.emoji} ${esc(c.label)}</option>`).join('')}</select>
      <label class="lbl">Price</label><input class="field selectable" id="e-price" value="${esc(p.price || '')}" placeholder="$, $$, $$$">
      <label class="lbl">Address</label><input class="field selectable" id="e-addr" value="${esc(p.address || '')}">
      <label class="lbl">Dishes (comma separated)</label><textarea class="field selectable" id="e-dishes">${esc(p.dishes.map((d) => d.name).join(', '))}</textarea>`,
    { actions: [{ label: 'Cancel', value: null, kind: 'ghost' }, { label: 'Save', kind: 'primary', value: (d) => ({ name: d.querySelector('#e-name').value.trim(), cuisine: d.querySelector('#e-cuisine').value || null, price: d.querySelector('#e-price').value.trim(), address: d.querySelector('#e-addr').value.trim(), dishes: d.querySelector('#e-dishes').value }) }] });
    if (!v) return;
    const names = v.dishes.split(',').map((x) => x.trim()).filter(Boolean);
    const dishes = names.map((n) => p.dishes.find((d) => d.name.toLowerCase() === n.toLowerCase()) || { name: n, tried: false, sourceIds: [] });
    ctx.store.updatePlace(p.id, { name: v.name || p.name, cuisine: v.cuisine, emoji: emojiFor(v.cuisine), price: v.price, address: v.address, dishes });
  },
  async 'add-dish'(ctx) {
    const p = cur(ctx); if (!p) return;
    const name = await promptDialog('Add a dish', { placeholder: 'e.g. oxtail patty', okLabel: 'Add' });
    if (name && name.trim()) ctx.store.link(p.id, null, [name.trim()]);
  },
  'toggle-dish'(ctx, el) {
    const p = cur(ctx); if (!p) return;
    const dishes = p.dishes.map((d, i) => (i === +el.dataset.i ? { ...d, tried: !d.tried } : d));
    ctx.store.updatePlace(p.id, { dishes });
    ctx.native.haptic('tick');
  },
  verdict(ctx, el) { const p = cur(ctx); if (p) ctx.store.updatePlace(p.id, { verdict: p.verdict === el.dataset.v ? null : el.dataset.v }); },
  rate(ctx, el) { const p = cur(ctx); if (p) { ctx.store.updatePlace(p.id, { rating: +el.dataset.v }); ctx.native.haptic('tick'); } },
  'toggle-list'(ctx, el) {
    const p = cur(ctx); if (!p) return;
    const id = el.dataset.v;
    ctx.store.updatePlace(p.id, { lists: p.lists.includes(id) ? p.lists.filter((x) => x !== id) : [...p.lists, id] });
  },
  async 'new-list'(ctx) {
    const name = await promptDialog('New list', { placeholder: 'e.g. Birthday dinner ideas', okLabel: 'Create' });
    if (!name || !name.trim()) return;
    const l = ctx.store.addList(name.trim().slice(0, 40), '⭐');
    const p = cur(ctx);
    if (p) ctx.store.updatePlace(p.id, { lists: [...p.lists, l.id] });
  },
  async 'change-branch'(ctx) {
    const p = cur(ctx); if (!p || !p.branches || !p.branches.length) return;
    const here = { name: p.name, address: p.address, lat: p.lat, lng: p.lng, osm: p.osm || '', city: p.city || '', region: p.region || '' };
    const pick = await dialog(`<h2>Which ${esc(p.name)}?</h2>
      <div class="muted small" style="margin-bottom:10px">The post did not say which location. Pick the one from the video.</div>
      ${[here, ...p.branches].map((b, i) => `<button class="option" style="margin-top:8px" data-pick="${i}"><span style="font-size:20px">${i === 0 ? '✅' : '📍'}</span><div class="grow"><b class="ell" style="display:block">${esc(b.address || b.name)}</b><div class="small muted ell">${i === 0 ? 'On your map now' : 'Move the pin here'}</div></div></button>`).join('')}`,
    { actions: [{ label: 'Cancel', value: null, kind: 'ghost' }] });
    if (pick == null || +pick === 0) return;
    const b = p.branches[+pick - 1];
    if (!b) return;
    const branches = [here, ...p.branches.filter((_, i) => i !== +pick - 1)];
    ctx.store.updatePlace(p.id, { lat: b.lat, lng: b.lng, address: b.address, osm: b.osm, city: b.city || p.city, region: b.region || p.region, branches, match: { by: 'picked', why: 'you picked the branch' } });
    ctx.native.haptic('success');
    toast('Moved to ' + (b.address || b.name));
    ctx.openPlace(p.id, { fly: true });
  },
  async 'move-pin'(ctx) {
    const p = cur(ctx); if (!p) return;
    const id = p.id;
    const at = await ctx.pickOnMap({ lat: p.lat, lng: p.lng });
    if (!at) { ctx.openPlace(id, { fly: false }); return; }
    let address = p.address;
    try { const r = await ctx.geo.reverse(at.lat, at.lng); if (r && r.address) address = r.address; } catch { /* keep old address */ }
    ctx.store.updatePlace(id, { lat: at.lat, lng: at.lng, address, match: { by: 'dropped', why: 'you moved the pin' } });
    ctx.openPlace(id, { fly: false });
  },
  async 'delete-place'(ctx) {
    const p = cur(ctx); if (!p) return;
    if (!(await confirmDialog('Delete this spot?', `${p.name} comes off your map. The videos stay in your Inbox.`, 'Delete', 'danger'))) return;
    const srcIds = [...p.sourceIds];
    ctx.store.removePlace(p.id);
    for (const sid of srcIds) {
      const s = ctx.store.source(sid);
      if (s && !s.placeIds.length && s.status === 'pinned') ctx.store.updateSource(sid, { status: 'dismissed' });
    }
    closeSheet();
    toast('Deleted');
  },
};
