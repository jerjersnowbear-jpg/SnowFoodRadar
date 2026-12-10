// Inbox: everything you've sent, what's still being worked on, and what needs a quick check.

import { $, esc, icon, toast, promptDialog, confirmDialog, dialog, timeAgo, safeImg } from '../dom.js';
import { PLATFORMS } from '../../engine/links.js';

const SHOW = { pinned: 30 };
import {isSavedReview as savedReview,savedAddressEntries,addressDirections} from '../saved-destinations.js';
const allSaved=s=>!!s.review?.length&&s.review.every(savedReview);

function item(ctx, s) {
  const pl = PLATFORMS[s.platform] || PLATFORMS.web;
  const thumb = safeImg(s.thumb);
  const places = s.placeIds.map((id) => ctx.store.place(id)).filter(Boolean);
  const status = {
    queued: ['queued', '⏳ Waiting its turn'],
    working: ['working', `📡 ${s.step || 'Working'}…`],
    pinned: ['pinned', places.length ? '📍 On your map' : '📍 Pinned'],
    review: ['review', allSaved(s) ? '✓ Saved' : 'Confirm place'],
    notfood: ['notfood', '🤔 Didn\'t look like food'],
    failed: ['failed', '⚠️ Couldn\'t read it'],
    dismissed: ['failed', 'Dismissed'],
  }[s.status] || ['failed', s.status];
  const text = allSaved(s)?s.review.map(r=>[r.want?.name,r.want?.address].filter(Boolean).join(' · ')).join(' / '):s.caption || s.title || s.hint || (s.url ? s.url : 'Shared media');
  const venue=places[0]?.name||s.review?.find(r=>r.want?.name)?.want?.name||'';
  return `
  <div class="item ${s.status === 'review' ? 'review' : ''} ${s.status === 'working' ? 'working' : ''} ${allSaved(s)?'saved-destination':''}">
    <div class="thumb">${thumb ? `<img src="${esc(thumb)}" alt="" loading="lazy">` : s.status === 'working' ? '<div class="radar mini"><div class="sweep"></div></div>' : platformEmoji(s.platform)}</div>
    <div class="grow">
      <div class="row wrap" style="gap:6px"><span class="plat"><i style="background:${pl.color}"></i>${esc(pl.label)}</span><span class="small muted ell" style="max-width:45%">${esc(s.author || '')}</span><span class="tiny dim">${timeAgo(s.createdAt)}</span></div>
      ${venue?`<div class="item-title">${esc(venue)}</div>`:''}
      <div class="small clamp2 muted" style="margin-top:5px">${esc(text)}</div>
      <div class="status ${status[0]}" style="margin-top:6px">${esc(status[1])}</div>
      ${places.length ? `<div class="placechips">${places.map((p) => `<button data-act="open-place" data-id="${p.id}">${esc(p.emoji)} ${esc(p.name)}</button>`).join('')}</div>` : ''}
      ${s.status === 'review' ? `<button class="btn small ${allSaved(s)?'ghost':'amber'}" style="margin-top:8px" data-act="open-review" data-id="${s.id}" data-i="${Math.max(0,s.review.findIndex(r=>!savedReview(r)))}">${allSaved(s)?'View saved place':'Confirm place'}${s.review.length > 1 ? ` (${s.review.length})` : ''}</button>` : ''}
      ${s.status === 'failed' || s.status === 'notfood' || s.status === 'dismissed' ? `<div class="row" style="margin-top:8px"><button class="btn small" data-act="hint-source" data-id="${s.id}">Name the place</button>${s.status === 'failed' ? `<button class="btn small ghost" data-act="retry-source" data-id="${s.id}">Retry</button>` : ''}</div>` : ''}
      ${s.status === 'failed' && s.error ? `<div class="why" style="margin-top:6px">${esc(s.error)}</div>` : ''}
      ${s.notes && s.notes.length && s.status === 'failed' ? `<div class="why" style="margin-top:6px">${esc(s.notes.slice(0, 2).join(' · '))}</div>` : ''}
    </div>
    <button class="icon-btn" style="width:34px;height:34px;border:0;background:transparent" data-act="source-menu" data-id="${s.id}" aria-label="More">⋮</button>
  </div>`;
}

export function savedAddressCard({source:s,review:r,index}){
 const w=r.want||{},thumb=safeImg(s.thumb),pl=PLATFORMS[s.platform]||PLATFORMS.web;
 const go=addressDirections(w);
 return '<div class="item saved-destination"><div class="thumb">'+(thumb?'<img src="'+esc(thumb)+'" alt="" loading="lazy">':platformEmoji(s.platform))+'</div><div class="grow"><div class="row wrap"><span class="plat">'+esc(pl.label)+'</span><span class="status pinned">✓ Saved</span></div><div class="item-title">'+esc(w.name||'Saved restaurant')+'</div><div class="small muted">'+esc(w.address||[w.city,w.region].filter(Boolean).join(', '))+'</div><div class="row wrap" style="margin-top:8px;gap:6px">'+
 (go?'<button class="btn small primary" data-act="saved-directions" data-id="'+esc(s.id)+'" data-i="'+index+'">Directions</button>':'')+
 (s.url&&/^https?:\/\//i.test(s.url)&&!['gmaps','applemaps'].includes(s.platform)?'<button class="btn small ghost" data-act="open-url" data-url="'+esc(s.url)+'">Watch</button>':'')+
 '<button class="btn small ghost" data-act="open-review" data-id="'+esc(s.id)+'" data-i="'+index+'">Edit</button></div></div></div>';
}
function platformEmoji(p) {
  return { tiktok: '🎵', instagram: '📸', facebook: '📘', youtube: '▶️', gmaps: '🗺️', media: '🎞️', manual: '✍️' }[p] || '🔗';
}

export function renderInbox(ctx) {
  const all = ctx.store.db.sources;
  const groups = {
    review: all.filter((s) => s.status === 'review' && !allSaved(s)),
    addresses: savedAddressEntries(all),
    working: all.filter((s) => s.status === 'working' || s.status === 'queued'),
    pinned: all.filter((s) => s.status === 'pinned'),
    other: all.filter((s) => ['failed', 'notfood', 'dismissed'].includes(s.status)),
  };
  const ai = !!ctx.native.getSecret('gemini') && ctx.store.settings.useAi;
  const v = $('#view-inbox');
  const prevEl = v.querySelector('#add-url');
  const prevInput = prevEl?.value || '';
  const hadFocus = prevEl && document.activeElement === prevEl;
  const scroll = v.scrollTop;
  v.innerHTML = `
    <div class="kicker">Your food discoveries</div>
    <h1>Inbox</h1>
    <p class="muted" style="margin:6px 0 16px">Find it. Share it. Save it.</p>
    <div class="import-panel">
    <div class="add-bar"><input id="add-url" class="field selectable" type="text" inputmode="url" autocapitalize="off" autocorrect="off" spellcheck="false" aria-label="Restaurant video link" placeholder="Paste a link" value="${esc(prevInput)}" enterkeyhint="go"><button class="btn primary" data-act="add-url" aria-label="Add video">Add</button></div><p id="add-feedback" class="small muted" role="status" aria-live="polite" hidden></p>
    <div class="add-tools">
      <button class="btn" data-act="add-media">${icon('photo')} Screenshot / video</button>
      <button class="btn" data-act="bulk">${icon('stack')} Rescue old saves</button>
    </div>
    <details><summary>How video reading works</summary><div class="tiny dim" style="margin-top:8px">${ai ? '✨ AI reading is on (Gemini).' : 'Free reader: captions + on-screen text + imported transcripts. Open a saved post’s menu to add a transcript. Gemini is optional.'}</div></details></div>
    ${groups.review.length ? `<div class="section"><div class="section-h"><h2>Confirm places</h2><span class="muted small">${groups.review.length}</span></div>${groups.review.map((s) => item(ctx, s)).join('')}</div>` : ''}

    ${groups.working.length ? `<div class="section"><div class="section-h"><h2>On the radar</h2><span class="muted small">${groups.working.length}</span></div>${groups.working.map((s) => item(ctx, s)).join('')}</div>` : ''}
    <div class="section" id="saved-added"><div class="section-h"><h2>Added</h2><span class="muted small">${groups.pinned.length+groups.addresses.length}</span></div>
      ${groups.addresses.map(savedAddressCard).join('')}
      ${groups.pinned.length ? groups.pinned.slice(0, SHOW.pinned).map((s) => item(ctx, s)).join('') : groups.addresses.length?'':'<div class="card muted small">Nothing yet. Your first share will show up here.</div>'}
      ${groups.pinned.length > SHOW.pinned ? `<button class="btn block" data-act="show-more">Show ${Math.min(30, groups.pinned.length - SHOW.pinned)} more</button>` : ''}
    </div>
    ${groups.other.length ? `<div class="section"><div class="section-h"><h2>Set aside</h2><span class="muted small">${groups.other.length}</span></div>${groups.other.map((s) => item(ctx, s)).join('')}</div>` : ''}
  `;
  const input = v.querySelector('#add-url');
  v.scrollTop = scroll;
  if (hadFocus) { input.focus(); input.setSelectionRange(input.value.length, input.value.length); }
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); inboxActions['add-url'](ctx); } });
}

export const inboxActions = {
  'saved-directions'(ctx,el){const r=ctx.store.source(el.dataset.id)?.review?.[Number(el.dataset.i)];if(!savedReview(r))return;const url=addressDirections(r.want);if(url)ctx.native.openExternal(url);},
  async 'add-url'(ctx) {
    const input = $('#add-url');
    const text = (input?.value || '').trim();
    if (!text) { const feedback=$('#add-feedback');if(feedback){feedback.hidden=false;feedback.textContent='Paste a link first';} toast('Paste a link first'); return; }
    const r = await ctx.ingest.handleShare({ text });
    input.value = '';
    if (r.kind === 'map') { if (r.ok) { toast('Pinned from map link'); ctx.openPlace(r.placeId); } else toast(r.error); return; }
    const added = r.created.filter((c) => !c.duplicate).length;
    if (!added && r.created.length) toast('Already saved');
    else if (added) toast(added > 1 ? `Scanning ${added} links…` : 'Scanning…');
    else toast('No link found in that text');
    renderInbox(ctx);
  },
  async 'add-media'(ctx) {
    if (!ctx.native.available) { toast('Pick screenshots and videos in the Android app'); return; }
    const r = await ctx.native.pickMedia();
    if (!r || !r.ok || !r.items || !r.items.length) { if (r && r.error && r.error !== 'cancelled') toast(r.error); return; }
    await ctx.ingest.handleShare({ media: r.items });
    toast(r.items.length > 1 ? `Scanning ${r.items.length} files…` : 'Scanning…');
  },
  async bulk(ctx) {
    const text = await promptDialog('Rescue old saves', {
      body: 'Paste every link you have been hoarding: one per line, or a whole note or chat full of them. Duplicates are skipped and each one is scanned in turn.',
      placeholder: 'https://www.tiktok.com/@…\nhttps://www.instagram.com/reel/…', multiline: true, okLabel: 'Scan them',
    });
    if (!text) return;
    const r = ctx.ingest.bulkImport(text);
    toast(r.total ? `Queued ${r.added} new${r.dupes ? `, ${r.dupes} already saved` : ''}` : 'No links found');
    renderInbox(ctx);
  },
  'show-more'(ctx) { SHOW.pinned += 30; renderInbox(ctx); },
  'retry-source'(ctx, el) { ctx.ingest.retry(el.dataset.id); toast('Trying again…'); },
  async 'hint-source'(ctx, el) {
    const hint = await promptDialog('What is the restaurant?', { body: 'A name and city is perfect, like <b>Golden Wok, Silver Spring</b>.', placeholder: 'Name, city', okLabel: 'Find it' });
    if (!hint || !hint.trim()) return;
    ctx.ingest.retry(el.dataset.id, { hint: hint.trim() });
    toast('Looking…');
  },
  async 'source-menu'(ctx, el) {
    const s = ctx.store.source(el.dataset.id);
    if (!s) return;
    const choice = await dialog(`<h2>${esc(PLATFORMS[s.platform]?.label || 'Post')}</h2><p class="small muted clamp2">${esc(s.caption || s.url || '')}</p>`, {
      actions: [
        ...(s.url ? [{ label: 'Open', value: 'open', kind: '' }] : []),
        { label: 'Re-scan', value: 'rescan', kind: '' },
        { label: 'Add transcript', value: 'transcript', kind: '' },
        { label: 'Delete', value: 'delete', kind: 'danger' },
      ],
    });
    if (choice === 'open') ctx.native.openExternal(s.url);
    else if (choice === 'transcript') {
      if (s.status==='working' || s.status==='queued') {toast('This post is already processing');return;}
      const mode=await dialog('<h2>Add spoken evidence</h2><p class="small muted">Import a plain-text transcript made on your device or computer, or paste the spoken words. No AI key needed.</p>',{actions:[{label:'Paste',value:'paste'},{label:'Open .txt',value:'file'}]});
      let transcript;
      if(mode==='file'){const r=await ctx.native.openFile('text/plain'); if(!r?.ok)return; transcript=r.text;}
      else if(mode==='paste')transcript=await promptDialog('Video transcript',{value:s.transcript||'',multiline:true,okLabel:'Scan'});
      if(typeof transcript!=='string'||!transcript.trim())return;
      if(transcript.length>30000){toast('Transcript limit is 30,000 characters');return;}
      const ok=await ctx.ingest.retry(s.id,{transcript:transcript.trim()});toast(ok?'Transcript queued':'Post is already processing');
    }
    else if (choice === 'rescan') { ctx.store.updateSource(s.id, { caption: '', thumb: s.thumb }); ctx.ingest.retry(s.id); toast('Scanning again…'); }
    else if (choice === 'delete') {
      if (await confirmDialog('Delete this video?', s.placeIds.length ? 'Its pins stay on the map.' : 'It will be removed from your Inbox.', 'Delete', 'danger')) {
        ctx.store.removeSource(s.id);
        toast('Deleted');
      }
    }
  },
};
