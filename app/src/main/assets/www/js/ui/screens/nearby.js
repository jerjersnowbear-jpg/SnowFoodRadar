import { exclusion } from '../../engine/radar.js';
// Nearby: what's close, Surprise Me, food along a road trip, and nearby alerts.

import { $, esc, icon, toast, safeImg } from '../dom.js';
import { cuisineById } from '../../data/food.js';
import { fmtDist, radiusToMeters, corridor, detourMinutes, arc, surprisePick, haversine } from '../spatial.js';

import { roadRoute } from '../../engine/travel.js';
import { openRouteTours } from './tours.js';

const RADII = [1, 5, 10, 25, 50, 100];
const CORRIDORS = [2, 5, 10, 25];

function spotRow(ctx, p, right, extra = '') {
  const c = cuisineById(p.cuisine);
  const h = p.sourceIds.length;
  return `<button class="spot" data-act="open-place" data-id="${esc(p.id)}">
    <div class="em ${p.status === 'been' ? 'been' : ''}">${esc(p.emoji)}</div>
    <div class="grow">
      <b class="ell" style="display:block">${esc(p.name)}</b>
      <div class="small muted ell">${esc([c?.label || p.cuisineText, p.city].filter(Boolean).join(' · '))}${p.dishes[0] ? ` · ${esc(p.dishes[0].name)}` : ''}</div>
      <div class="row" style="gap:8px;margin-top:2px">${h > 1 ? `<span class="hype">🔥 ${h} videos</span>` : ''}${p.status === 'been' ? '<span class="tiny" style="color:var(--amber)">BEEN</span>' : ''}${extra}</div>
    </div>
    <div class="dist">${right}</div>
  </button>`;
}

function candidates(ctx) {
  const units = ctx.store.settings.units;
  const r = radiusToMeters(ctx.state.nearby.radius, units);
  const loc = ctx.state.loc;
  if (!loc) return { inside: [], all: [] };
  const all = ctx.store.db.places.filter((p) => p.lat != null).map((p) => ({ place: p, dist: haversine(loc, p), hype: ctx.hype(p) })).sort((a, b) => a.dist - b.dist);
  return { inside: all.filter((x) => x.dist <= r), all };
}

export function renderNearby(ctx) {
  const v = $('#view-nearby');
  const st = ctx.state.nearby;
  const units = ctx.store.settings.units;
  const head = `
    <h1>Nearby</h1>
    <div class="seg" style="margin:14px 0 16px"><button class="${st.mode === 'around' ? 'on' : ''}" data-act="nearby-mode" data-v="around">${'Around me'}</button><button class="${st.mode === 'route' ? 'on' : ''}" data-act="nearby-mode" data-v="route">Along a drive</button></div>`;
  v.innerHTML = head + alertsHtml(ctx) + (st.mode === 'route' ? routeHtml(ctx) : aroundHtml(ctx));
  const input = v.querySelector('#route-to');
  if (input) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); nearbyActions['route-search'](ctx); } });
  void units;
}

function aroundHtml(ctx) {
  const st = ctx.state.nearby;
  const units = ctx.store.settings.units;
  if (!ctx.state.loc) {
    return `<div class="card" style="text-align:center;padding:26px 18px">
      <div class="radar" style="margin:0 auto 16px;width:110px;height:110px"><div class="sweep"></div></div>
      <h2>Where are you?</h2><p class="muted small">Turn on location to see your saved spots by distance and get Surprise Me picks close by.</p>
      <button class="btn primary" data-act="nearby-locate">${icon('locate')} Use my location</button></div>`;
  }
  const { inside, all } = candidates(ctx);
  const want = inside.filter((x) => x.place.status === 'want');
  const reel = ['🌮', '🍜', '🍕', '🍔', '🍣', '🥟', '🍖', '🦀', '🍰', '🍗', '🥐', '🍦'];
  return `
    <div class="chips">${RADII.map((r) => `<button class="chip ${st.radius === r ? 'on' : ''}" data-act="nearby-radius" data-v="${r}">${r} ${units}</button>`).join('')}</div>
    <div class="surprise" style="margin-top:14px">
      <div class="kicker">Can't decide?</div>
      <h2 style="margin-top:4px">Let the radar pick</h2>
      <div class="reel" id="reel"><div class="strip" id="reel-strip">${reel.map((e) => `<div>${e}</div>`).join('')}</div></div>
      <div id="surprise-result" class="small muted" style="text-align:center;min-height:20px">${want.length ? `${want.length} want-to-go ${want.length === 1 ? 'spot' : 'spots'} within ${st.radius} ${units}` : `No want-to-go spots within ${st.radius} ${units} yet`}</div>
      <button class="btn amber block" style="margin-top:12px" data-act="surprise" ${inside.length ? '' : 'disabled'}>${icon('dice')} Surprise me</button>
    </div>
    <div class="section"><div class="section-h"><h2>Within ${st.radius} ${units}</h2><span class="muted small">${inside.length}</span></div>
      ${inside.length ? inside.slice(0, 60).map((x) => spotRow(ctx, x.place, fmtDist(x.dist, units))).join('')
        : all.length ? `<div class="card small muted">Nothing saved this close. Closest: <b>${esc(all[0].place.name)}</b>, ${fmtDist(all[0].dist, units)} away.</div>${spotRow(ctx, all[0].place, fmtDist(all[0].dist, units))}`
          : '<div class="card small muted">No spots yet. Share a food video to start your map.</div>'}
    </div>`;
}

function routeHtml(ctx) {
  const st = ctx.state.nearby;
  const units = ctx.store.settings.units;
  const r = st.route;
  let list = '';
  if (r) {
    const max = radiusToMeters(st.corridor, units);
    const hits = ctx.store.db.places.filter((p) => p.lat != null).map((p) => ({ p, ...corridor(p, r.from, r.to) })).filter((x) => x.off <= max).sort((a, b) => a.t - b.t);
    const total = haversine(r.from, r.to);
    list = `
      <div class="chips" style="margin-top:12px">${CORRIDORS.map((c) => `<button class="chip ${st.corridor === c ? 'on' : ''}" data-act="route-corridor" data-v="${c}">≤ ${c} ${units} off route</button>`).join('')}</div>
      <div class="section"><div class="section-h"><h2>${hits.length} ${hits.length === 1 ? 'stop' : 'stops'} on the way</h2><button class="btn small" data-act="route-map">${icon('map')} Map</button></div>
      ${hits.length ? hits.map((x) => spotRow(ctx, x.p, x.t < 0.02 ? 'Start' : x.t > 0.98 ? 'End' : fmtDist(x.t * total, units), `<span class="detour">+${detourMinutes(x.off)} min detour</span>`)).join('')
        : '<div class="card small muted">No saved spots near this drive. Try a wider detour.</div>'}
      <div class="tiny dim" style="margin-top:8px">Right column: how far into the drive (straight line). Detour times are rough estimates.</div></div>`;
  }
  return `
    <div class="card">
      <div class="small muted">From</div>
      <div class="row" style="margin:4px 0 12px"><b class="grow ell">${esc(r?.fromName || (ctx.state.loc ? 'My location' : 'Turn on location'))}</b>${!ctx.state.loc ? `<button class="btn small" data-act="nearby-locate">${icon('locate')}</button>` : ''}</div>
      <label class="lbl" for="route-to" style="margin-top:0">Driving to</label>
      <div class="add-bar"><input id="route-to" class="field selectable" placeholder="City or address" value="${esc(r?.toName || '')}" enterkeyhint="search"><button class="btn primary" data-act="route-search">${icon('route')}</button></div>
      <div id="route-results"></div>
    </div>
    ${r?`<div class="card"><h3>Explore the full food catalog</h3><p class="small muted">${r.road?`Road route: ${fmtDist(r.road.distance,units)} · ${Math.round(r.road.duration/60)} min (not live traffic).`:"Straight-line corridor only; configure a routing server in Settings for road geometry."}</p><button class="btn primary block" data-act="route-catalog">Find tour stops along this drive</button></div>`:""}
    ${list}`;
}

function alertsHtml(ctx) {
  const s = ctx.store.settings;
  const units = s.units;
  const radii = [400,800,1600,3200,8000,16000];
  const a=ctx.state.alertStatus;
  const lastFix=a?.lastFix?Math.max(0,Math.round((Date.now()-a.lastFix)/1000)):null;
  const lastAlert=a?.lastDelivered?new Date(a.lastDelivered).toLocaleString():'';
  const excluded = ctx.store.db.places.map(p => ({name:p.name, reason:exclusion(p,s)})).filter(x => x.reason);
  const eligible = ctx.store.db.places.length - excluded.length;
  const reasons = excluded.length ? `<details><summary>${excluded.length} excluded places</summary><div style="max-height:14rem;overflow:auto">${excluded.map(x=>`<p>${esc(x.name)} · ${esc(x.reason)}</p>`).join('')}</div></details>` : '';
  const history = (a?.history || []).map(h=>`<p>${esc(h.name)} · ${esc(new Date(h.time).toLocaleString())} · ${esc(h.mode)}</p>`).join('');

  return `
  <div class="section card">
    <div class="setting" style="padding-top:0">
      <div class="grow"><b>${icon('bell', '')} Food Radar alerts</b><span>Get a notification before passing a saved restaurant or a place you liked.</span></div>
      <label class="toggle"><input type="checkbox" data-act="toggle-alerts" ${s.alertsOn ? 'checked' : ''}><span></span></label>
    </div>
    ${s.alertsOn ? `<div class="chips">${radii.map((m) => `<button class="chip ${s.alertRadiusM === m ? 'on' : ''}" data-act="alert-radius" data-v="${m}">${fmtDist(m, units)}</button>`).join('')}</div>
    <label class="small"><input type="checkbox" data-act="alert-liked" ${s.alertLiked!==false?'checked':''}> Include places I liked</label><div class="small muted" style="margin-top:8px">${eligible} eligible saved pins. ${a?`Precise location: ${a.fine?'allowed':'missing'} · Notifications: ${a.notifications&&a.channel?'allowed':'blocked'} · Background: ${a.background?'allowed':'missing'} · Passive zones: ${a.registered??a.count??0}`:'Check permissions to see alert status.'}</div><div class="small muted" style="margin-top:6px">${a?.driving?(lastFix===null||lastFix>60?'Driving radar: waiting for a reliable GPS fix':'Driving radar: GPS fix '+lastFix+'s ago'):'Driving radar is not running.'}${lastAlert?' · Last alert: '+esc(a.lastDeliveredName||'Saved spot')+' ('+esc(lastAlert)+')':''}</div><details class="tour-evidence"><summary>Radar diagnostics</summary>${reasons}${history ? `<details><summary>Recent notifications posted</summary>${history}</details>` : ''}<div class="small muted">${a?.driving?esc(a.scanStatus||'Starting'):'Radar inactive'} · ${a?.scannedPins??0} scanned · ${a?.nearbyPins??0} in range · ${a?.coolingPins??0} recently alerted${a?.lastAccuracy>=0?' · GPS ±'+Math.round(a.lastAccuracy)+' m':''}</div><button class="btn small" data-act="alert-refresh">Refresh status</button><p class="tiny muted">An alert posted to Android may still be silenced by Do Not Disturb. Unmapped restaurants cannot trigger alerts.</p></details><div class="tour-actions"><button class="btn small" data-act="alert-check">Check / enable permissions</button><button class="btn small" data-act="alert-settings">Phone settings</button><button class="btn small primary" data-act="alert-drive">${a?.driving?'Stop driving radar':'Start driving radar'}</button></div><p class="tiny muted">Driving radar watches all eligible saved pins while active with a persistent Android notification. Passive alerts cover up to 100 zones. With background permission, location updates from other apps can refresh coverage. Alerts can be delayed by Android. Unlocated or guessed pins are excluded. Distances are straight-line, not road detours. Set up before driving.</p>` : ''}
  </div>`;
}

export const nearbyActions = {
  'nearby-mode'(ctx, el) {
    ctx.state.nearby.mode = el.dataset.v;
    if (el.dataset.v === 'around') ctx.mapView?.setRoute(null);
    renderNearby(ctx);
  },
  'nearby-radius'(ctx, el) { ctx.state.nearby.radius = +el.dataset.v; renderNearby(ctx); },
  async 'nearby-locate'(ctx) { await ctx.getLoc({ prompt: true }); renderNearby(ctx); },
  surprise(ctx) {
    const { inside } = candidates(ctx);
    const st = ctx.state.nearby;
    const pick = surprisePick(inside, { exclude: st.lastPick });
    if (!pick) return;
    st.lastPick = [pick.place.id, ...st.lastPick].slice(0, 3);
    const strip = $('#reel-strip');
    const reel = $('#reel');
    if (strip && reel) {
      const items = [...strip.children].map((d) => d.textContent);
      const seq = [];
      for (let i = 0; i < 18; i++) seq.push(items[(i * 5 + Math.floor(Math.random() * items.length)) % items.length]);
      seq.push(pick.place.emoji);
      strip.style.transition = 'none';
      strip.style.transform = 'translateY(0)';
      strip.innerHTML = seq.map((e) => `<div>${esc(e)}</div>`).join('');
      void strip.offsetHeight;
      strip.style.transition = '';
      strip.style.transform = `translateY(-${(seq.length - 1) * 74}px)`;
    }
    ctx.native.haptic('heavy');
    const units = ctx.store.settings.units;
    setTimeout(() => {
      const out = $('#surprise-result');
      if (!out) return;
      const p = pick.place;
      out.innerHTML = `<div style="color:var(--text);font:800 20px var(--display)">${esc(p.name)}</div><div>${esc(fmtDist(pick.dist, units))} away${p.dishes[0] ? ` · get the ${esc(p.dishes[0].name)}` : ''}</div>
        <div class="row" style="justify-content:center;margin-top:10px"><button class="btn small primary" data-act="open-place" data-id="${esc(p.id)}">Let's go</button></div>`;
      ctx.native.haptic('success');
    }, 1650);
  },
  async 'route-search'(ctx) {
    const q = $('#route-to')?.value.trim();
    if (!q) return;
    const box = $('#route-results');
    box.innerHTML = '<div class="small muted" style="margin-top:10px">Searching…</div>';
    try {
      const res = await ctx.geo.lookup(q, ctx.state.loc);
      box.innerHTML = res.length ? res.slice(0, 5).map((r, i) => `<button class="option" style="margin-top:8px" data-act="route-pick" data-i="${i}"><span style="font-size:20px">📍</span><div class="grow"><b class="ell" style="display:block">${esc(r.name)}</b><div class="small muted ell">${esc(r.address || '')}</div></div></button>`).join('') : '<div class="small muted" style="margin-top:10px">No match. Try a city name.</div>';
      ctx.state.nearby.routeResults = res;
    } catch (e) { box.innerHTML = `<div class="small muted" style="margin-top:10px">${esc(e.message || e)}</div>`; }
  },
  async 'route-pick'(ctx, el) {
    const r = (ctx.state.nearby.routeResults || [])[+el.dataset.i];
    if (!r) return;
    const from = ctx.state.loc || await ctx.getLoc({ prompt: true });
    if (!from) { toast('Need your location for the start of the drive'); return; }
    ctx.state.nearby.route = { from: { lat: from.lat, lng: from.lng }, to: { lat: r.lat, lng: r.lng }, fromName: 'My location', toName: r.name };
    const route=ctx.state.nearby.route;
    if(ctx.store.settings.routingUrl){try{route.road=await roadRoute(ctx.native.http,ctx.store.settings.routingUrl,route.from,route.to);}catch{toast('Road routing unavailable; using straight-line corridor');}}
    renderNearby(ctx);
  },
  'route-catalog'(ctx){openRouteTours(ctx);},
  'route-corridor'(ctx, el) { ctx.state.nearby.corridor = +el.dataset.v; renderNearby(ctx); },
  'route-map'(ctx) {
    const r = ctx.state.nearby.route;
    if (!r) return;
    ctx.go('map');
    ctx.mapView?.setRoute(r.road?.coords||arc(r.from, r.to));
    ctx.mapView?.fit([r.from, r.to]);
    toast('Route shown. Tap a pin for details.');
  },
  async 'toggle-alerts'(ctx, el) {
    const on = el.checked;
    ctx.store.setSetting('alertsOn', on);
    if (!ctx.native.available) { toast('Alerts work in the Android app'); return; }
    if (on) {
      if (!ctx.state.loc) await ctx.getLoc({ prompt: true });
      await checkRadar(ctx);
    } else {
      await ctx.native.driveRadar(false);await ctx.syncAlerts(true);ctx.state.alertStatus=await ctx.native.alertsStatus();renderNearby(ctx);
      toast('Nearby pings off');
    }
  },
  'alert-liked'(ctx,el){ctx.store.setSetting('alertLiked',el.checked);ctx.syncAlerts(true);},
  'alert-settings'(ctx){ctx.native.alertSettings();},
  async 'alert-refresh'(ctx){ctx.state.alertStatus=await ctx.native.alertsStatus();renderNearby(ctx);},
  async 'alert-check'(ctx){await ctx.getLoc({prompt:true});await checkRadar(ctx);},
  async 'alert-drive'(ctx){const a=await ctx.native.alertsStatus();if(a.driving){await ctx.native.driveRadar(false);ctx.state.alertStatus={...a,driving:false};renderNearby(ctx);return;}const fresh=await ctx.syncAlerts(true);if(!fresh?.ok||!ctx.store.settings.alertsOn){toast(fresh?.error||'Check radar setup');return;}Object.assign(a,fresh);if(!a.fine||!a.notifications||!a.channel){toast('Enable precise location and notifications first');ctx.native.alertSettings();return;}if(!a.eligible){toast('No eligible saved pins. Check your saved locations first.');return;}const r=await ctx.native.driveRadar(true);toast(r?.ok?'Driving radar requested. Check the persistent notification.':r?.error||'Could not start radar');setTimeout(async()=>{ctx.state.alertStatus=await ctx.native.alertsStatus();if(ctx.state.tab==='nearby')renderNearby(ctx);},1000);},
  'alert-radius'(ctx, el) { ctx.store.setSetting('alertRadiusM', +el.dataset.v); ctx.syncAlerts(true); },
};

async function checkRadar(ctx) {
  const result = await ctx.syncAlerts(true);
  if (!result?.ok) { toast(result?.error || 'Check radar setup'); return; }
  toast(!result.eligible ? 'No eligible pins. See Radar diagnostics.' :
    !result.fine || !result.notifications || !result.channel ? 'Check precise location and notifications in phone settings' :
    !result.background ? 'Allow location all the time for passive alerts' :
    result.count ? result.count + ' passive zones registered' : 'No passive zones registered. Try Driving Radar.');
}
