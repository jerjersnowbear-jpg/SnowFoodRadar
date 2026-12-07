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

function refresh(ctx,preserveDraft=false) {
  const r = ctx.state.openReview;
  if (!r) return;
  const s = ctx.store.source(r.sourceId);
  if (!s || !s.review.length) { closeSheet(); return; }
  r.idx = Math.min(r.idx, s.review.length - 1);
  const draft=preserveDraft?{name:$('#review-name')?.value,address:$('#review-address')?.value,expanded:!!$('#review-help')?.open}:null;
  updateSheet(html(ctx, s, r.idx, r.extra,draft));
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

export function html(ctx, s, idx, extra=[],draft=null) {
  const r = s.review[idx];
  const want = r.want || {};
  const ref = refPoint(ctx, want);
  const pl = PLATFORMS[s.platform] || PLATFORMS.web;
  const thumb = safeImg(s.thumb);
  const watchable=/^https?:\/\//i.test(s.url||'')&&!['gmaps','applemaps','manual','media'].includes(s.platform);
  const evidence = want.evidence || s.caption || s.hint || s.ocr || '';
  const tag=sourceAddress(s.location);
  const addr=sourceAddress(want.address)||(tag&&nameSimilarity(want.name,String(s.location||'').split(',')[0])>=0.9?tag:null);
  const opts=(r.options||[]).map((o,i)=>({...o,originalIndex:i})).filter(o=>o.kind==='address'||(o.isFood&&o.score>=0.55&&nameSimilarity(want.name,o.name)>=0.68&&!(o.reasons||[]).some(r=>/conflict|invalid coordinates/i.test(r))&&(!addr||exactSourceAddress(addr,o))));
  const choices=s.platform==='tiktok'&&!r.savedDestination&&!r.addressAccepted&&!r.resolvedAddress&&!r.mapDraft?.precise&&opts.length>1?opts.slice(0,4):[];
  return `
  <div class="kicker">${s.review.length>1?'Place '+(idx+1)+' of '+s.review.length:'Want to go'}</div>
  <h2 style="margin:4px 0 12px">${r.savedDestination||r.addressAccepted?'Saved place':'Save a place'}</h2>
  <div class="row" style="gap:12px;margin-bottom:12px"><div class="src" style="padding:0;border:0"><div class="thumb">${thumb?`<img src="${esc(thumb)}" alt="">`:'🍴'}</div></div><div class="grow"><b>${esc(want.name||'New restaurant')}</b><div class="small muted">${esc([pl.label,s.author].filter(Boolean).join(' · '))}</div>${watchable?`<button class="btn small ghost" style="margin-top:4px;padding:5px 0;min-height:36px;border:0;justify-content:flex-start" data-act="open-url" data-url="${esc(s.url)}">${icon('play')} Watch it again</button>`:''}</div></div>
  <label class="lbl" for="review-name">Restaurant name</label><input class="field selectable" id="review-name" value="${esc(draft?.name??want.name??'')}" placeholder="Restaurant name" maxlength="160">
  <label class="lbl" for="review-address">Address <span class="muted tiny">(if known)</span></label><textarea class="field selectable" id="review-address" rows="2" maxlength="500" style="min-height:64px" placeholder="Street, city, state">${esc(draft?.address??(addr?.address||want.address||''))}</textarea>
  <p class="small muted" style="margin:10px 0 14px">${r.savedDestination||r.addressAccepted?'Saved in your collection. Map location pending.':(r.mapDraft?.precise||r.resolvedAddress)?'Location found. Ready to save.':'We’ll find the map location for you.'}</p>
  <button class="btn primary block" data-act="save-review-details">${r.savedDestination||r.addressAccepted?'Save changes':'Save place'}</button>
  ${choices.length?`<div style="margin-top:14px"><b>Which location?</b><div class="small muted">These locations match the video. Tap the correct one to save.</div>${choices.map(o=>`<button class="btn block" style="margin-top:8px;text-align:left;justify-content:flex-start" data-act="choose-option" data-src="opt" data-i="${o.originalIndex}"><span><b>${esc(o.name)}</b><span class="small muted" style="display:block">${esc(o.address||[o.city,o.region].filter(Boolean).join(', '))}</span></span></button>`).join('')}</div>`:''}
  <details id="review-help" ${draft?.expanded?'open':''} style="margin-top:16px;border-top:1px solid var(--line)"><summary style="padding:14px 0;cursor:pointer;font-weight:600">More options <span class="muted small">· location help</span></summary>
  <div class="small muted" style="margin-bottom:12px">${esc(r.why||'')}</div>
  <button class="btn block" data-act="paste-selected-coordinates">Paste coordinates</button>
  ${r.buildingOption?`<div class="card small" style="margin-bottom:10px"><b>Building location found</b><div class="selectable">${esc(r.buildingOption.buildingAddress)}</div><div class="small muted">The lettered unit was not verified. Keep your original address and use this approximate building location only if it is correct.</div><button class="btn primary block" style="margin-top:10px" data-act="confirm-base-building">Use approximate building pin</button></div>`:''}
  ${r.lookupDiagnostics?.length?`<div class="card small" style="margin-bottom:10px"><b>Address lookup results</b>${r.lookupDiagnostics.map(d=>`<div class="tiny muted">${esc(d.provider)}: ${esc(d.status)}</div>`).join('')}</div>`:''}
  <button class="btn block" data-act="review-retry-address" style="margin-bottom:10px">Recheck saved caption and address</button>
  ${opts.filter(o=>!choices.includes(o)).map((o) => optionHtml(ctx, o, o.originalIndex, ref, 'opt')).join('')}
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
  </div>
  <details style="margin-top:12px"><summary>Original post details</summary><div class="evidence selectable">${esc(evidence.slice(0,600))}</div></details></details>`;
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
    if(!name){$('#review-name')?.focus();toast('Enter a restaurant name');return;}
    let saved;
    try{
      if(el)el.disabled=true;
      saved=ctx.ingest.editReviewDetails(r.sourceId,r.idx,{name,address,allowIncomplete:true});
    }catch(e){toast(String(e.message||e),6000);if(el)el.disabled=false;return;}
    closeSheet();
    toast(saved.place?'Saved to your map':'Saved to Want to go');
    if(saved.place||!saved.review?.addressAccepted)return;
    try{await ctx.ingest.resolveAcceptedAddress(r.sourceId,r.idx);}
    catch(e){console.warn('Saved place location lookup failed',e);}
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
      refresh(ctx,true);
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
