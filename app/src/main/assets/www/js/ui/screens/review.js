// "Help me pick": when a match isn't certain, show what was read and the map
// candidates, plus every way to fix it (search, Google Maps link, drop a pin, hint).

import { $, esc, icon, openSheet, updateSheet, closeSheet, toast, promptDialog, dialog, safeImg } from '../dom.js';
import { PLATFORMS, findUrls, platformOf } from '../../engine/links.js';
import { lookupCity } from '../../data/cities.js';
import { haversine, sourceAddress, exactSourceAddress, nameSimilarity } from '../../engine/match.js';
import { fmtDist } from '../spatial.js';
import { mapsSearchUrl } from '../exports.js';
import { parseInstagramOg, cleanPageText } from '../../engine/meta.js';

export function openReview(ctx, sourceId, idx = 0) {
  const s = ctx.store.source(sourceId);
  if (!s) return;
  if (!s.review || !s.review.length) {
    if (s.placeIds[0]) ctx.openPlace(s.placeIds[0]);
    return;
  }
  idx = Math.min(idx, s.review.length - 1);
  openSheet(html(ctx, s, idx, []), { onClose: () => { ctx.state.openReview = null; } });
  ctx.state.openReview = { sourceId, idx, extra: [] };
  wire(ctx);
}

function refresh(ctx) {
  const r = ctx.state.openReview;
  if (!r) return;
  const s = ctx.store.source(r.sourceId);
  if (!s || !s.review.length) { closeSheet(); return; }
  r.idx = Math.min(r.idx, s.review.length - 1);
  updateSheet(html(ctx, s, r.idx, r.extra));
  wire(ctx);
}

function wire(ctx) {
  const q = $('#review-q');
  if (q) q.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); reviewActions['review-search'](ctx); } });
}

function refPoint(ctx, want) {
  const c = want && want.city ? lookupCity(want.city, want.region) : null;
  return c || ctx.state.loc || null;
}

function optionHtml(ctx, o, i, ref, origin) {
  const pct = Math.round((o.score ?? 0.5) * 100);
  const d = ref && o.lat != null ? haversine(ref, o) : null;
  const kind = o.kind==='address' ? ' · address only' : o.isFood ? '' : ' · not tagged as food';
  return `<button class="option ${o.isFood ? 'food' : ''}" data-act="choose-option" data-src="${origin}" data-i="${i}">
    <div class="score" style="--p:${pct}"><span>${o.score==null?'?':pct}</span></div>
    <div class="grow">
      <b class="ell" style="display:block">${esc(o.name || 'Unnamed place')}${o.kind==='address'?' · use this address':''}</b>
      <div class="small muted ell">${esc(o.address || [o.city, o.region].filter(Boolean).join(', '))}</div>
      <div class="why">${esc([d != null ? fmtDist(d, ctx.store.settings.units) + (ref === ctx.state.loc ? ' from you' : ' from city center') : '', (o.reasons || []).join(', ')].filter(Boolean).join(' · ') + kind)}</div>
    </div>
  </button>`;
}

function html(ctx, s, idx, extra) {
  const r = s.review[idx];
  const want = r.want || {};
  const ref = refPoint(ctx, want);
  const pl = PLATFORMS[s.platform] || PLATFORMS.web;
  const thumb = safeImg(s.thumb);
  const evidence = want.evidence || s.caption || s.hint || s.ocr || '';
  const tag=sourceAddress(s.location);
  const addr=sourceAddress(want.address)||(tag&&nameSimilarity(want.name,String(s.location||'').split(',')[0])>=0.9?tag:null);
  const opts=(r.options||[]).map((o,i)=>({...o,originalIndex:i})).filter(o=>o.kind==='address'||(o.isFood&&o.score>=0.55&&nameSimilarity(want.name,o.name)>=0.68&&!(o.reasons||[]).some(r=>/conflict|invalid coordinates/i.test(r))&&(!addr||exactSourceAddress(addr,o))));
  return `
  <div class="kicker">${s.review.length > 1 ? `Check ${idx + 1} of ${s.review.length}` : 'Quick check'}</div>
  <h2 style="margin:4px 0 12px">${r.addressAccepted?'Address saved':want.name ? `Which “${esc(want.name)}” is it?` : 'Which restaurant is this?'}</h2>
  <div class="row" style="align-items:flex-start">
    <div class="src" style="padding:0;border:0"><div class="thumb">${thumb ? `<img src="${esc(thumb)}" alt="">` : '🎬'}</div></div>
    <div class="grow">
      <span class="plat"><i style="background:${pl.color}"></i>${esc(pl.label)}</span> <span class="small muted">${esc(s.author || '')}</span>
      ${evidence ? `<div class="evidence selectable">${esc(evidence.slice(0, 600))}</div>` : '<div class="small muted" style="margin-top:6px">The post didn\'t share any text.</div>'}
      ${s.url ? `<button class="btn small" data-act="open-url" data-url="${esc(s.url)}">${icon('play')} Watch it again</button>` : ''}
    </div>
  </div>
  <div class="small muted" style="margin:12px 0">${esc(r.why ? 'Why I asked: ' + r.why + '.' : '')} ${want.city ? `Looking around <b>${esc([want.city, want.region].filter(Boolean).join(', '))}</b>.` : ''} ${s.analysis?.by === 'ai' ? 'Read by AI.' : ''}</div>

  <div class="card small" style="margin-bottom:10px"><b>Restaurant details</b>${r.mapDraft?.precise?'<div class="small">Selected coordinates received from map link. No additional address search is needed if you keep the location.</div>':(r.mapDraft||r.mapOrigin)?'<div class="small muted">Map link received, but it did not expose a selected coordinate. Address lookup is required, or you can paste coordinates below.</div>':''}<label class="lbl" for="review-name">Restaurant name</label><input class="field selectable" id="review-name" value="${esc(want.name||'')}" placeholder="Enter restaurant name"><label class="lbl" for="review-address">Street address</label><textarea class="field selectable" id="review-address" rows="2" placeholder="Street, City, ST (ZIP optional)">${esc(addr?.address||want.address||sourceAddress(ctx.state.query)?.address||'')}</textarea><button class="btn primary block" style="margin-top:10px" data-act="save-review-details">${r.mapDraft?.precise?'Confirm restaurant and save map pin':'Save restaurant and check location'}</button><button class="btn block" style="margin-top:8px" data-act="paste-selected-coordinates">Paste map coordinates</button></div>
  ${opts.length || extra.length ? `<div class="section-h"><h3>Tap the right one</h3></div>` : `<div class="card small muted">No match in OpenStreetMap yet. Search a different spelling, use Google Maps, or drop the pin yourself.</div>`}
  ${(addr?.address||want.address)?`<div class="card small" style="margin-bottom:10px"><b>${r.userCorrected?'Your corrected address':r.addressAccepted?'Your accepted address':'Address from the post'}</b><div class="selectable">${esc(addr?.address||want.address)}</div><button class="btn block" style="margin-top:8px" data-act="edit-source-address">${icon('edit')} Edit address</button>${want.addressIncomplete?'<div class="small muted">Street identified; city and state may be needed (ZIP optional).</div>':''}${addr&&want.name?`<button class="btn primary block" style="margin-top:10px" data-act="${r.addressAccepted?'resolve-accepted-address':'accept-source-address'}">${r.addressAccepted?'Try to place map pin':'Use this address'}</button><div class="tiny muted" style="margin-top:6px">${r.addressAccepted?'Saved in your Inbox. No pin until coordinates are found.':'Save this destination even if map coordinates are unavailable.'}</div><button class="btn block" style="margin-top:8px" data-act="navigate-source-address">${icon('nav')} Open address in Google Maps</button>`:''}</div>`:want.name?`<button class="btn block" data-act="edit-source-address">${icon('edit')} Enter or correct address</button>`:''}
  ${r.buildingOption?`<div class="card small" style="margin-bottom:10px"><b>Building location found</b><div class="selectable">${esc(r.buildingOption.buildingAddress)}</div><div class="small muted">The lettered unit was not verified. Keep your original address and use this approximate building location only if it is correct.</div><button class="btn primary block" style="margin-top:10px" data-act="confirm-base-building">Use approximate building pin</button></div>`:''}
  ${r.lookupDiagnostics?.length?`<div class="card small" style="margin-bottom:10px"><b>Address lookup results</b>${r.lookupDiagnostics.map(d=>`<div class="tiny muted">${esc(d.provider)}: ${esc(d.status)}</div>`).join('')}</div>`:''}
  <button class="btn block" data-act="review-retry-address" style="margin-bottom:10px">Recheck saved caption and address</button>
  ${opts.map((o) => optionHtml(ctx, o, o.originalIndex, ref, 'opt')).join('')}
  ${extra.map((o, i) => optionHtml(ctx, o, i, ref, 'extra')).join('')}

  <div class="section">
    <button class="btn block" data-act="paste-map-link">${icon('map')} Paste Google Maps link</button><div class="tiny muted" style="margin:6px 0 10px">If sharing sends only a picture, copy the place link in Google Maps and paste it here.</div>
    <label class="lbl" for="review-q">Search by name or address</label>
    <div class="add-bar"><input id="review-q" class="field selectable" value="${esc([want.name, addr?.query || want.address || want.city].filter(Boolean).join(' '))}" placeholder="Restaurant name and city" enterkeyhint="search"><button class="btn" data-act="review-search">${icon('search')}</button></div>
    ${s.url && ['instagram', 'facebook', 'tiktok', 'youtube', 'web'].includes(s.platform) ? `<button class="btn block" style="margin-top:10px" data-act="review-read-post">${icon('play')} Read it from the post</button>
    <div class="tiny dim" style="margin-top:6px">Opens the post inside SnowFood Radar. Sign in there if Instagram or Facebook asks, then tap <b>Use this page</b>.</div>` : ''}
    <div class="add-tools" style="margin-top:10px">
      <button class="btn" data-act="fix-gmaps">${icon('map')} Use Google Maps</button>
      <button class="btn" data-act="review-drop">${icon('pin')} Drop a pin</button>
      <button class="btn" data-act="review-hint">${icon('edit')} Type a hint</button>
      <button class="btn danger" data-act="review-dismiss">Not a restaurant</button>
    </div>
  </div>`;
}

function current(ctx) {
  const r = ctx.state.openReview;
  if (!r) return {};
  const s = ctx.store.source(r.sourceId);
  return { r, s, item: s && s.review[r.idx] };
}

function afterPin(ctx, place) {
  const { s } = current(ctx);
  toast(`Pinned ${place.name} 📍`);
  if (s && s.review.length) refresh(ctx);
  else { closeSheet(); ctx.openPlace(place.id); }
}

export const reviewActions = {
  async 'confirm-base-building'(ctx){
    const {r,item}=current(ctx);if(!r||!item?.buildingOption)return;
    const p=item.buildingOption;
    if(!await dialog('<h2>Use approximate building location?</h2><p>'+esc(p.buildingAddress)+'</p><p class="small muted">The exact lettered address is not verified. Your original restaurant address stays saved.</p>',{actions:[{label:'Cancel',value:false},{label:'Use building pin',value:true,primary:true}]}))return;
    if(ctx.store.source(r.sourceId)?.review?.[r.idx]!==item)return;
    const place=ctx.ingest.choose(r.sourceId,r.idx,{...p,by:'user-confirmed-building'});
    if(place){ctx.store.flush();afterPin(ctx,place);}
  },
  async 'paste-selected-coordinates'(ctx){
    const {r,item}=current(ctx);if(!r||!item)return;
    const name=$('#review-name')?.value.trim()||item.want?.name||'';
    const address=$('#review-address')?.value.trim()||item.want?.address||'';
    if(!name){toast('Enter the restaurant name first');return;}
    const value=await promptDialog('Paste selected map coordinates',{body:'In Google Maps, touch and hold the exact restaurant location on the map. Copy the latitude and longitude from the dropped pin. Only use coordinates you have checked.',placeholder:'Latitude, longitude',okLabel:'Save this map pin'});
    if(!value)return;
    const m=value.trim().match(/^([-+]?\d+(?:\.\d+)?)\s*,\s*([-+]?\d+(?:\.\d+)?)$/);
    if(!m||Math.abs(Number(m[1]))>90||Math.abs(Number(m[2]))>180||(Number(m[1])===0&&Number(m[2])===0)){toast('Enter valid latitude and longitude separated by a comma');return;}
    if(ctx.store.source(r.sourceId)?.review?.[r.idx]!==item)return;
    const a=sourceAddress(address);
    const p=ctx.ingest.choose(r.sourceId,r.idx,{name,address,lat:Number(m[1]),lng:Number(m[2]),city:a?.city||'',region:a?.region||'',country:a?.country||'',kind:'manual',osm:'',isFood:true,by:'user-confirmed-coordinates'});
    if(p){ctx.store.flush();afterPin(ctx,p);}
  },
  async 'paste-map-link'(ctx){
    const {r,item}=current(ctx);if(!r||!item)return;
    const value=await promptDialog('Paste Google Maps link',{placeholder:'https://maps.app.goo.gl/…',multiline:true,okLabel:'Import location'});
    if(!value)return;
    if(!findUrls(value).some(url=>['gmaps','applemaps'].includes(platformOf(url)))){toast('Copy the place link, not the screenshot');return;}
    if(ctx.store.source(r.sourceId)?.review?.[r.idx]!==item)return;
    if(!ctx.ingest.setMapFixTarget({sourceId:r.sourceId,reviewIndex:r.idx})){toast('Could not save the map target');return;}
    try{
      const result=await ctx.ingest.handleShare({text:value});
      if(result.reviewReady){ctx.openReview(result.sourceId,result.reviewIndex);toast('Confirm restaurant details');}
      else if(result.ok&&result.placeId){closeSheet();ctx.openPlace(result.placeId);}
      else toast(result.error||'Could not import this link');
    }catch(e){toast(String(e.message||e),6000);}
  },
  async 'save-review-details'(ctx,el) {
    const {r,item}=current(ctx);if(!r||!item||el?.disabled)return;
    const name=$('#review-name')?.value.trim()||'';
    const address=$('#review-address')?.value.trim()||'';
    try{
      if(el)el.disabled=true;
      const saved=ctx.ingest.editReviewDetails(r.sourceId,r.idx,{name,address});
      if(saved.place){afterPin(ctx,saved.place);return;}
      r.extra=[];refresh(ctx);toast('Details saved. Checking coordinates…');
      const p=await ctx.ingest.resolveAcceptedAddress(r.sourceId,r.idx);
      if(ctx.state.openReview===r){if(p)afterPin(ctx,p);else{refresh(ctx);toast('Details saved. Map coordinates pending.');}}
    }catch(e){toast(String(e.message||e),6000);}finally{if(el)el.disabled=false;}
  },
  async 'edit-source-address'(ctx,el) {
    const {r,s,item}=current(ctx);if(!r||!item)return;
    const tag=String(s.location||'');
    const sameTag=nameSimilarity(item.want?.name,tag.split(',')[0])>=0.9;
    const original=sameTag?tag.split(',').slice(1).join(',').trim().replace(/,\s*(?:USA|United States)$/i,''):'';
    const value=item.userCorrected?item.want.address:sourceAddress(item.want?.address)?.address||sourceAddress(original)?.address||original||item.want?.address||'';
    const edited=await promptDialog('Edit restaurant address',{value,multiline:true,body:'Correct the street, city, state or ZIP. Your original post stays unchanged.',placeholder:'Street address, City, ST (ZIP optional)',okLabel:'Save and recheck'});
    if(edited===null)return;
    // A dialog may outlive the selected review; do not change another restaurant.
    if(ctx.store.source(r.sourceId)?.review?.[r.idx]!==item){toast('Review changed. Open it again to edit.');return;}
    try{
      ctx.ingest.editSourceAddress(r.sourceId,r.idx,edited);
      r.extra=[];refresh(ctx);toast('Corrected address saved. Checking coordinates…');
      const p=await ctx.ingest.resolveAcceptedAddress(r.sourceId,r.idx);
      if(p&&ctx.state.openReview?.sourceId===r.sourceId)afterPin(ctx,p);
      else if(!p&&ctx.state.openReview?.sourceId===r.sourceId){refresh(ctx);toast('Correction saved. Coordinates still need verification.');}
    }catch(e){toast(String(e.message||e),6000);}
  },
  'navigate-source-address'(ctx) {const {r,s,item}=current(ctx);if(!r||!item)return;const tag=sourceAddress(s.location);const a=sourceAddress(item.want?.address)||(tag&&nameSimilarity(item.want?.name,String(s.location||'').split(',')[0])>=0.9?tag:null);if(a)ctx.native.openExternal(mapsSearchUrl(item.want?.name||'',a.address));},
  async 'accept-source-address'(ctx,el) {
    const {r}=current(ctx);if(!r)return;
    try {
      const accepted=ctx.ingest.acceptSourceAddress(r.sourceId,r.idx);
      if(!accepted){toast('No complete source address to save');return;}
      toast('Address saved. Checking map coordinates…');refresh(ctx);
      const p=await ctx.ingest.resolveAcceptedAddress(r.sourceId,r.idx);
      if(p&&ctx.state.openReview?.sourceId===r.sourceId)afterPin(ctx,p);
      else if(!p){toast('Address saved in Inbox. Map coordinates pending.');if(ctx.state.openReview?.sourceId===r.sourceId)refresh(ctx);}
    }catch(e){toast(String(e.message||e),6000);}
  },
  async 'resolve-accepted-address'(ctx,el) {
    const {r}=current(ctx);if(!r)return;
    if(el.disabled)return;el.disabled=true;
    try{const p=await ctx.ingest.resolveAcceptedAddress(r.sourceId,r.idx);if(p&&ctx.state.openReview?.sourceId===r.sourceId)afterPin(ctx,p);else if(!p){toast('Address is saved. Coordinates are still unavailable.');if(ctx.state.openReview?.sourceId===r.sourceId)refresh(ctx);}}
    catch(e){toast(String(e.message||e),6000);}finally{el.disabled=false;}
  },
  'review-retry-address'(ctx) {const {r}=current(ctx);if(!r)return;closeSheet();ctx.ingest.retry(r.sourceId);toast('Looking up the source address…');},
  'choose-option'(ctx, el) {
    const { r, item } = current(ctx);
    if (!item) return;
    const o = el.dataset.src === 'extra' ? r.extra[+el.dataset.i] : item.options[+el.dataset.i];
    if (!o) return;
    const name = o.isFood || !item.want?.name ? o.name : item.want.name;
    const place = ctx.ingest.choose(r.sourceId, r.idx, { ...o, name: name || item.want?.name || 'Saved spot', by: 'picked' });
    if (place) afterPin(ctx, place);
  },
  async 'review-search'(ctx) {
    const { r, item } = current(ctx);
    const q = $('#review-q')?.value.trim();
    if (!q || !r) return;
    const address=sourceAddress(q);
    if(address){
      if($('#review-address'))$('#review-address').value=address.address;
      const name=$('#review-name')?.value.trim();
      if(!name){$('#review-name')?.focus();toast('Address found. Enter the restaurant name, then save.');return;}
      return reviewActions['save-review-details'](ctx);
    }
    const ref = refPoint(ctx, item?.want);
    try {
      const res = await ctx.geo.search(q, { lat: ref?.lat, lng: ref?.lng, limit: 8, zoom: ref ? 11 : undefined });
      const expected=sourceAddress($('#review-address')?.value||item?.want?.address);const expectedName=$('#review-name')?.value.trim()||item?.want?.name||q;
      r.extra=res.filter(p=>p.isFood&&nameSimilarity(expectedName,p.name)>=0.65&&(!expected||exactSourceAddress(expected,p))).map(p=>({...p,score:null,reasons:['Search result; verify before selecting']}));
      if (!res.length) toast('No results. Try Google Maps or drop a pin.');
      refresh(ctx);
    } catch (e) { toast(String(e.message || e)); }
  },
  async 'fix-gmaps'(ctx) {
    const { r, item } = current(ctx);
    if (!r) return;
    const enteredName=$('#review-name')?.value.trim()||item?.want?.name||'';
    const enteredAddress=$('#review-address')?.value.trim()||'';
    const enteredQuery=$('#review-q')?.value.trim()||'';
    const tagged=sourceAddress(ctx.store.source(r.sourceId)?.location);
    const near=enteredAddress || sourceAddress(enteredQuery)?.address || item?.want?.address || (tagged&&nameSimilarity(item?.want?.name,String(ctx.store.source(r.sourceId)?.location||'').split(',')[0])>=0.9?tagged.query:'') || [item?.want?.city,item?.want?.region].filter(Boolean).join(' ');
    const go = await dialog(`<h2>Fix it with Google Maps</h2><ol class="steps" style="max-width:none"><li><i>1</i><span>Google Maps opens with a search.</span></li><li><i>2</i><span>Open the right restaurant and tap <b>Share</b>.</span></li><li><i>3</i><span>Pick <b>SnowFood Radar</b>. Confirm or edit the returned restaurant name and address, then save.</span></li></ol>`,
      { actions: [{ label: 'Cancel', value: false, kind: 'ghost' }, { label: 'Open Google Maps', value: true, kind: 'primary' }] });
    if(go){if(!ctx.ingest.setMapFixTarget({sourceId:r.sourceId,reviewIndex:r.idx})){toast('Could not save the map return target');return;}ctx.native.openExternal(mapsSearchUrl(enteredName||(!near?enteredQuery:''),near));}
  },
  async 'review-drop'(ctx) {
    const { r, item } = current(ctx);
    if (!r) return;
    const keep = { ...r };
    const ref = refPoint(ctx, item?.want);
    const at = await ctx.pickOnMap(ref ? { lat: ref.lat, lng: ref.lng } : {});
    if (!at) { ctx.openReview(keep.sourceId, keep.idx); return; }
    let address = '';
    try { const rev = await ctx.geo.reverse(at.lat, at.lng); if (rev) address = rev.address; } catch { /* fine */ }
    const name = await promptDialog('Name this spot', { value: item?.want?.name || '', placeholder: 'Restaurant name', okLabel: 'Pin it' });
    if (name === null) return;
    ctx.state.openReview = keep;
    const place = ctx.ingest.choose(keep.sourceId, keep.idx, { name: name.trim() || 'Saved spot', lat: at.lat, lng: at.lng, address, kind: 'manual', isFood: true, by: 'dropped' });
    ctx.state.openReview = null;
    if (place) { toast(`Pinned ${place.name} 📍`); ctx.openPlace(place.id, { fly: false }); }
  },
  async 'review-read-post'(ctx) {
    const { r, s } = current(ctx);
    if (!r || !s || !s.url) return;
    const res = await ctx.native.openViewer(s.url, 'capture');
    if (!res || !res.ok || !res.page) { if (res && res.error && res.error !== 'cancelled') toast(res.error); return; }
    const p = res.page;
    const og = parseInstagramOg({ title: p.ogTitle || '', description: p.ogDesc || '' });
    const caption = og.caption || p.caption || [p.ogTitle, p.ogDesc].filter(Boolean).join('\n');
    closeSheet();
    ctx.ingest.retry(r.sourceId, { caption: (caption || '').slice(0, 4000), pageText: cleanPageText(p.text, 2000), location: p.location || s.location || '' });
    toast('Reading what was on the page…');
  },
  async 'review-hint'(ctx) {
    const { r } = current(ctx);
    if (!r) return;
    const hint = await promptDialog('What is the restaurant?', { body: 'A name and city is perfect, like <b>Joe\'s Pizza, Brooklyn</b>.', placeholder: 'Name, city', okLabel: 'Find it' });
    if (!hint || !hint.trim()) return;
    closeSheet();
    ctx.ingest.retry(r.sourceId, { hint: hint.trim() });
    toast('Looking again…');
  },
  'review-dismiss'(ctx) {
    const { r } = current(ctx);
    if (!r) return;
    ctx.ingest.dismiss(r.sourceId, r.idx);
    const s = ctx.store.source(r.sourceId);
    if (s && s.review.length) refresh(ctx); else { closeSheet(); toast('Dismissed'); }
  },
};
