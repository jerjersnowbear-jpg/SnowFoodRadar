import { parseRestaurantPack, mergeRestaurantPacks } from '../../engine/recognition.js';
// You: food passport, stats, lists, and settings (AI key, map, backups, credits).

import { $, esc, icon, toast, dialog, confirmDialog, promptDialog } from '../dom.js';
import { cuisineById } from '../../data/food.js';
import { PLATFORMS } from '../../engine/links.js';
import { backupJson, parseBackup, kml, csv } from '../exports.js';
import { loadSamples, clearSamples } from '../sample.js';
import { FEATURES } from '../../config.js';
import { matchMode, MATCH_MODES } from '../../engine/policy.js';
import { routingBase } from '../../engine/travel.js';
import { duplicateCandidates } from '../../engine/duplicates.js';
import { parseMapsExport, importMapsRows } from '../../engine/maps-import.js';

function hashDeg(id) { let h = 0; for (const c of String(id)) h = (h * 31 + c.charCodeAt(0)) | 0; return (Math.abs(h) % 17) - 8; }

export function renderYou(ctx) {
  const db = ctx.store.db;
  const s = db.settings;
  const been = db.places.filter((p) => p.status === 'been').sort((a, b) => (b.visitedAt || 0) - (a.visitedAt || 0));
  const cities = new Set(db.places.map((p) => [p.city, p.region].filter(Boolean).join(',')).filter(Boolean));
  const cuisines = {};
  for (const p of db.places) if (p.cuisine && cuisineById(p.cuisine)) cuisines[p.cuisine] = (cuisines[p.cuisine] || 0) + 1;
  const topC = Object.entries(cuisines).sort((a, b) => b[1] - a[1]).slice(0, 5);
  const maxC = topC.length ? topC[0][1] : 1;
  const creators = {};
  for (const src of db.sources) if (src.author && src.placeIds.length && !src.sample) {
    const k = src.author;
    creators[k] = creators[k] || { n: 0, plat: src.platform };
    creators[k].n++;
  }
  const topCreators = Object.entries(creators).sort((a, b) => b[1].n - a[1].n).slice(0, 5);
  const videos = db.sources.filter((x) => x.placeIds.length).length;
  const stamps = been.slice(0, 30);
  const slots = Math.max(10, Math.ceil((stamps.length + 1) / 5) * 5);
  const key = ctx.native.getSecret('gemini');
  const signins = ctx.native.signinStatus();
  const info = ctx.native.info();

  $('#view-you').innerHTML = `
    <div class="kicker">Your food passport</div>
    <h1 style="margin-top:4px">${db.places.length} ${db.places.length === 1 ? 'spot' : 'spots'} on your radar</h1>
    <div class="stats" style="margin-top:16px">
      <div class="stat"><b>${db.places.length - been.length}</b><span>Want to go</span></div>
      <div class="stat"><b style="color:var(--amber)">${been.length}</b><span>Been there</span></div>
      <div class="stat"><b>${videos}</b><span>Videos</span></div>
      <div class="stat"><b>${cities.size}</b><span>Cities</span></div>
      <div class="stat"><b>${Object.keys(cuisines).length}</b><span>Cuisines</span></div>
      <div class="stat"><b>${Object.keys(creators).length}</b><span>Creators</span></div>
    </div>

    <div class="section"><div class="section-h"><h2>Stamps</h2><span class="muted small">${been.length} visited</span></div>
      <div class="passport">${Array.from({ length: slots }, (_, i) => {
        const p = stamps[i];
        return p ? `<button class="stamp" style="--r:${hashDeg(p.id)}deg" data-act="open-place" data-id="${esc(p.id)}" aria-label="${esc(p.name)}">${esc(p.emoji)}</button>` : `<div class="stamp empty">${i === stamps.length ? '＋' : ''}</div>`;
      }).join('')}</div>
      <div class="tiny dim" style="margin-top:8px">Mark a spot "Been here" to stamp it.</div>
    </div>

    ${topC.length ? `<div class="section"><h2 style="margin-bottom:12px">What you crave</h2>${topC.map(([id, n]) => {
      const c = cuisineById(id);
      return `<div class="row" style="margin-bottom:10px"><span style="width:28px;font-size:20px">${c.emoji}</span><span class="small" style="width:110px">${esc(c.label)}</span><div class="bar grow"><i style="width:${Math.round((n / maxC) * 100)}%"></i></div><span class="small muted" style="width:24px;text-align:right">${n}</span></div>`;
    }).join('')}</div>` : ''}

    ${topCreators.length ? `<div class="section"><h2 style="margin-bottom:10px">Creators you trust</h2>${topCreators.map(([name, c]) => `<div class="row" style="padding:8px 0;border-bottom:1px solid var(--line)"><span class="plat"><i style="background:${(PLATFORMS[c.plat] || PLATFORMS.web).color}"></i>${esc((PLATFORMS[c.plat] || PLATFORMS.web).label)}</span><b class="grow ell">${esc(name)}</b><span class="small muted">${c.n} ${c.n === 1 ? 'spot' : 'spots'}</span></div>`).join('')}</div>` : ''}

    <div class="section"><div class="section-h"><h2>Lists</h2><button class="btn small ghost" data-act="new-list-you">${icon('plus')} New</button></div>
      <div class="chips wrap">${db.lists.map((l) => {
        const n = db.places.filter((p) => p.lists.includes(l.id)).length;
        return `<button class="chip" data-act="show-list" data-v="${esc(l.id)}">${esc(l.emoji)} ${esc(l.name)} <span class="dim">${n}</span></button>`;
      }).join('')}</div>
    </div>

    <div class="section" id="settings"><div class="kicker">Settings</div>
      <div class="card" style="margin-top:10px">
        <h3>✨ AI that watches your videos</h3>
        <p class="small muted" style="margin:6px 0 10px">Optional. With a free Google Gemini key, Crave Radar reads captions and cover images with AI, and for videos you share as files it watches the clip and listens to the voiceover. Without a key, the free reader combines captions, on-screen text, and optional offline audio on your phone.</p>
        <div class="row wrap">${key ? `<span class="chip on">Key saved ••••${esc(key.slice(-4))}</span><button class="btn small" data-act="ai-test">Test</button><button class="btn small danger" data-act="ai-remove">Remove</button>` : `<button class="btn small primary" data-act="ai-key">Add Gemini key</button><button class="btn small ghost" data-act="ai-help">How to get one</button>`}</div>
        ${key ? `<div class="setting"><div class="grow"><b>Use AI</b><span>Turn off to use only the free reader.</span></div><label class="toggle"><input type="checkbox" data-act="set-bool" data-k="useAi" ${s.useAi ? 'checked' : ''}><span></span></label></div>
        <div class="setting"><div class="grow"><b>Model</b><span>${esc(s.aiModel || 'Automatic (latest Flash)')}</span></div><button class="btn small" data-act="ai-model">Change</button></div>` : ''}
      </div>

      <div class="card">
        <h3>Restaurant recognition 2.0</h3>
        <p class="small muted">Uses your confirmed restaurants, food tour catalog, on-screen text and available post clues. Optional English speech model reads attached video audio locally.</p>
        <div class="setting"><div class="grow"><b>Offline voice recognition</b><span>${ctx.native.speechReady?.()?'Model installed; video audio stays on this phone.':'Optional 40 MB model download; no account needed.'}</span></div><button class="btn small" data-act="${ctx.native.speechReady?.()?'speech-remove':'speech-download'}">${ctx.native.speechReady?.()?'Remove':'Download'}</button></div>
        ${ctx.native.speechReady?.()?'<div class="setting"><div class="grow"><b>Read video audio</b></div><label class="toggle"><input type="checkbox" data-act="set-bool" data-k="offlineSpeech" '+(s.offlineSpeech!==false?'checked':'')+'><span></span></label></div>':''}
        <div class="setting"><div class="grow"><b>Regional restaurant data</b><span>${(s.recognitionPack||[]).length} imported records (50,000 max); add Overture food-place JSON/GeoJSON extracts. Import is optional; listings are not live verification.</span></div><button class="btn small" data-act="recognition-pack">Import</button></div>
        ${s.recognitionPack?.length?'<button class="btn small ghost" data-act="recognition-clear">Remove data pack</button>':''}
        <a href="#" data-act="open-url" data-url="https://docs.overturemaps.org/guides/places/">Overture Maps data and attribution</a>
      </div>

      ${FEATURES.metaSignIn || signins.instagram || signins.facebook ? `<div class="card">
        <h3>📸 Instagram and Facebook (optional)</h3>
        <p class="small muted" style="margin:6px 0 10px">Some posts only show their caption to signed-in people. Sign in here once and Crave Radar reads those posts the way your browser would. You type your password into Instagram or Facebook's own page; Crave Radar never sees it.</p>
        <div class="row wrap">
          <button class="btn small ${signins.instagram ? '' : 'primary'}" data-act="signin" data-v="instagram">${signins.instagram ? '✓ Instagram' : 'Sign in to Instagram'}</button>
          <button class="btn small ${signins.facebook ? '' : 'primary'}" data-act="signin" data-v="facebook">${signins.facebook ? '✓ Facebook' : 'Sign in to Facebook'}</button>
          ${signins.instagram || signins.facebook ? '<button class="btn small danger" data-act="signout">Sign out</button>' : ''}
        </div>
      </div>` : ''}

      <div class="card">
        <div class="setting" style="display:block"><b>Restaurant matching</b><p class="small muted">Choose how much you want to verify.</p><div class="seg" aria-label="Restaurant matching mode">${[['best','Best guess'],['balanced','Balanced'],['verify','Verify all']].map(([v,label])=>`<button class="${matchMode(s)===v?'on':''}" aria-pressed="${matchMode(s)===v}" data-act="match-mode" data-v="${v}">${label}</button>`).join('')}</div><p class="small muted">${({best:'Save the most likely match; change it any time.',balanced:'Save clear matches and complete addresses; ask about ambiguous branches.',verify:'Review each automatically detected restaurant before saving.'})[matchMode(s)]}</p></div>
        <div class="setting"><div class="grow"><b>Map look</b></div><div class="seg" style="width:170px"><button class="${s.mapStyle !== 'day' ? 'on' : ''}" data-act="map-style" data-v="night">Night</button><button class="${s.mapStyle === 'day' ? 'on' : ''}" data-act="map-style" data-v="day">Day</button></div></div>
        <div class="setting"><div class="grow"><b>Distance</b></div><div class="seg" style="width:170px"><button class="${s.units !== 'km' ? 'on' : ''}" data-act="set-units" data-v="mi">Miles</button><button class="${s.units === 'km' ? 'on' : ''}" data-act="set-units" data-v="km">Km</button></div></div>
        <div class="setting"><div class="grow"><b>Offline search cache</b><span>Previously found map results can be reused for 90 days if the network fails.</span></div><button class="btn small" data-act="clear-search-cache">Clear</button></div>
        <div class="setting"><div class="grow"><b>Road routing server</b><span>${s.routingUrl?esc(s.routingUrl):"Optional self-hosted OSRM server; off by default."}</span></div><button class="btn small" data-act="road-routing-settings">Change</button></div>
        <div class="setting"><div class="grow"><b>Place search</b><span>${s.placeSearch === 'off' ? 'Off: you place every pin yourself.' : s.photonUrl ? 'Your server: ' + esc(s.photonUrl) : 'Photon (OpenStreetMap), with local search cache'}</span></div><button class="btn small" data-act="place-search">Change</button></div>
      </div>

      <div class="card">
        <h3>Import Google Maps</h3><p class="small muted">Unzip your Google Takeout download and choose a Saved CSV or Saved Places JSON file. Import only a list of food places you want on your radar.</p><button class="btn block" data-act="import-maps-export">Import saved places</button><h3 style="margin-top:18px">Map cleanup</h3><p class="small muted">Review exact name-and-address duplicates. Merging preserves linked videos, dishes, notes and visits.</p><button class="btn block" data-act="review-duplicates">Find duplicate restaurants</button><h3 style="margin-top:18px">Backups</h3>
        <p class="small muted" style="margin:6px 0 10px">Your map lives on this phone. Save a backup before switching phones or uninstalling.</p>
        <div class="add-tools" style="margin-top:0">
          <button class="btn" data-act="export-json">Save backup</button>
          <button class="btn" data-act="import-json">Restore</button>
          <button class="btn" data-act="export-kml">Google My Maps</button>
          <button class="btn" data-act="export-csv">Spreadsheet</button>
        </div>
      </div>

      <div class="card">
        <div class="setting"><div class="grow"><b>Sample spots</b><span>Made-up places for exploring the app.</span></div>${db.places.some((p) => p.sample) ? '<button class="btn small" data-act="clear-samples">Remove</button>' : '<button class="btn small" data-act="load-samples">Add</button>'}</div>
        <div class="setting"><div class="grow"><b>Erase everything</b><span>Deletes every spot and video on this phone.</span></div><button class="btn small danger" data-act="erase-all">Erase</button></div>
      </div>

      <div class="card credits">
        <b style="color:var(--text)">Crave Radar ${esc(info.version || '')}</b><br>
        <a href="#" data-act="open-url" data-url="https://jerjersnowbear-jpg.github.io/SnowFoodRadar/">Privacy policy</a><br><br>Map data © <a href="#" data-act="open-url" data-url="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a> (ODbL). Map tiles by <a href="#" data-act="open-url" data-url="https://openfreemap.org">OpenFreeMap</a>. Place search by <a href="#" data-act="open-url" data-url="https://photon.komoot.io">Photon (komoot)</a>. Map engine <a href="#" data-act="open-url" data-url="https://maplibre.org">MapLibre GL JS</a>. On-device text reading by Google ML Kit. Offline English audio: Vosk (Apache 2.0). Optional imported Overture Maps place data is subject to its published licenses. Optional AI by Google Gemini with your own key. Fonts: Bricolage Grotesque and DM Sans (SIL OFL).<br><br>
        Privacy: your map, notes and videos stay on this phone. To read a post, the phone opens the public link you shared. Restaurant names go to the place-search server, with your rough area (about 1 km) to rank nearby results; your exact position never leaves the phone. With a Gemini key, the post's text, cover image and any video you share go to Google to be read. On Google's free tier Google may use that content to improve its products; a key with billing turned on keeps it out of that. Your Gemini key is encrypted on this phone.
      </div>
    </div>`;
}

async function saveExport(ctx, name, mime, text) {
  const r = await ctx.native.saveFile(name, mime, text);
  if (r && r.ok) toast('Saved');
  else if (r && r.error && r.error !== 'cancelled') toast(r.error);
}

const stamp = () => new Date().toISOString().slice(0, 10);

export const youActions = {
  async 'speech-download'(ctx){if(!ctx.native.available)return toast('Available in the Android app');if(!await confirmDialog('Download offline English recognition?','Downloads the 40 MB Vosk model from its official provider. After installation, audio from attached video files is processed on this phone. Use Wi-Fi if preferred.','Download'))return;toast('Downloading speech model…',4000);const r=await ctx.native.prepareSpeech();if(r.ok){ctx.store.setSetting('offlineSpeech',true);ctx.store.flush();toast('Offline speech is ready');}else toast(r.error||'Model could not be downloaded');renderYou(ctx);},
  async 'speech-remove'(ctx){if(!await confirmDialog('Remove offline speech model?','Captions, OCR and existing saved restaurants remain.','Remove'))return;const r=await ctx.native.removeSpeech();toast(r.ok?'Offline model removed':r.error);renderYou(ctx);},
  async 'recognition-pack'(ctx){const f=await ctx.native.openFile('*/*');if(!f?.ok)return;try{const added=parseRestaurantPack(f.text);const old=ctx.store.settings.recognitionPack||[];const rows=mergeRestaurantPacks(old,added);if(!await confirmDialog('Import restaurant data?',added.length+' geographically indexed food places; '+rows.length+' total after merging. Your saved map stays intact.','Import'))return;ctx.store.setSetting('recognitionPack',rows);if(!ctx.store.flush()){ctx.store.setSetting('recognitionPack',old);ctx.store.flush();throw Error('Data pack was not saved. Check device storage.');}toast(rows.length+' restaurant records available offline');renderYou(ctx);}catch(e){toast(e.message);}},
  async 'recognition-clear'(ctx){if(await confirmDialog('Remove regional database?','Your saved restaurants and videos are unaffected.','Remove')){ctx.store.setSetting('recognitionPack',[]);ctx.store.flush();renderYou(ctx);}},

  async 'import-maps-export'(ctx){const f=await ctx.native.openFile('*/*');if(!f?.ok){if(f?.error&&f.error!=='cancelled')toast(f.error);return;}let data;try{data=parseMapsExport(f.text);}catch(e){toast(e.message);return;}const name=await promptDialog('Import Google Maps list',{body:data.rows.length+' saved places; '+data.mapped+' supplied coordinates; '+(data.rows.length-data.mapped)+' without coordinates. These are your imported places, not independently verified restaurants. Existing map entries are retained.',value:'Google Maps import',okLabel:'Import'});if(!name?.trim())return;const r=importMapsRows(ctx.store,data.rows,name);toast(r.added+' added; '+r.existing+' already saved');renderYou(ctx);},
  async 'review-duplicates'(ctx){const pairs=duplicateCandidates(ctx.store.db.places);if(!pairs.length){toast('No strong duplicate matches found');return;}const i=await dialog('<h2>Possible duplicates</h2><p class="small muted">Select one pair to review. No restaurants are automatically deleted.</p>'+pairs.slice(0,50).map((p,i)=>'<button class="option" data-pick="'+i+'"><div><b>'+esc(p.name)+'</b><div class="small muted">'+esc(p.address)+'</div></div></button>').join(''),{actions:[{label:'Cancel',value:null,kind:'ghost'}]});if(i==null)return;const p=pairs[Number(i)];if(!p)return;const a=ctx.store.place(p.keep),b=ctx.store.place(p.remove);if(!a||!b)return;if(await confirmDialog('Merge these two saved spots?',esc(p.name)+' · '+esc(p.address)+'<br>Both entries’ videos and food history will be retained.','Merge')){try{ctx.store.mergePlaces(p.keep,p.remove);toast('Duplicate merged');renderYou(ctx);}catch(e){toast(e.message);}}},
  async 'road-routing-settings'(ctx){const v=await promptDialog('Road routing server',{body:'Optional HTTPS OSRM-compatible server you control or have permission to use. Route requests send your approximate start and destination coordinates. Leave blank to turn off.',value:ctx.store.settings.routingUrl||'',placeholder:'https://routing.example.com'});if(v==null)return;const base=routingBase(v.trim());if(v.trim()&&!base){toast('Enter a valid HTTPS base URL');return;}ctx.store.setSetting('routingUrl',base);ctx.store.flush();renderYou(ctx);},
  'clear-search-cache'(ctx){ctx.geo.clearCache();ctx.store.setSetting('placeSearchCache',{});ctx.store.flush();renderYou(ctx);toast('Saved search cache cleared');},
  'match-mode'(ctx,el) { const v=el.dataset.v; if(!MATCH_MODES.includes(v))return; ctx.store.setSetting('matchMode',v); ctx.store.setSetting('autoPin',v!=='verify');ctx.store.setSetting('askLess',v==='best');ctx.store.flush();renderYou(ctx);toast('Matching preference saved'); },
  'show-list'(ctx, el) { ctx.state.filter = { status: 'all', cuisine: null, list: el.dataset.v }; ctx.go('map'); ctx.refreshMap(); setTimeout(() => ctx.mapView?.fit(ctx.visiblePlaces()), 200); },
  async 'new-list-you'(ctx) {
    const name = await promptDialog('New list', { placeholder: 'e.g. Anniversary dinner', okLabel: 'Create' });
    if (name && name.trim()) ctx.store.addList(name.trim().slice(0, 40), '⭐');
  },
  async 'ai-key'(ctx) {
    const v = await promptDialog('Gemini API key', { body: 'Paste the key from <b>aistudio.google.com</b> → Get API key. It stays on this phone and is never included in backups.', placeholder: 'AIza…', okLabel: 'Save' });
    if (!v || !v.trim()) return;
    ctx.native.setSecret('gemini', v.trim());
    renderYou(ctx);
    youActions['ai-test'](ctx);
  },
  async 'ai-help'() {
    await dialog(`<h2>Get a free Gemini key</h2><ol class="steps" style="max-width:none">
      <li><i>1</i><span>Open <b>aistudio.google.com</b> and sign in with a Google account.</span></li>
      <li><i>2</i><span>Tap <b>Get API key</b>, then <b>Create API key</b>.</span></li>
      <li><i>3</i><span>Copy it and paste it here.</span></li></ol>
      <p class="small muted">Google's free tier has daily limits. If you hit them, Crave Radar falls back to the free reader until the limit resets.</p>`, { actions: [{ label: 'Got it', value: true, kind: 'primary' }] });
  },
  async 'ai-test'(ctx) {
    toast('Checking the key…');
    try { const m = await ctx.ai.test(); toast(`AI ready (${m})`); } catch (e) { toast(String(e.message || e), 4000); }
  },
  async 'ai-remove'(ctx) {
    if (!(await confirmDialog('Remove the Gemini key?', 'Crave Radar will use the free reader.', 'Remove', 'danger'))) return;
    ctx.native.setSecret('gemini', '');
    renderYou(ctx);
  },
  async 'ai-model'(ctx) {
    const v = await promptDialog('Gemini model', { body: 'Leave empty for automatic (recommended). Example: gemini-flash-latest', value: ctx.store.settings.aiModel || '', placeholder: 'Automatic' });
    if (v !== null) ctx.store.setSetting('aiModel', v.trim());
  },
  async signin(ctx, el) {
    if (!ctx.native.available) { toast('Sign-in works in the Android app'); return; }
    const url = el.dataset.v === 'facebook' ? 'https://m.facebook.com/login/' : 'https://www.instagram.com/accounts/login/';
    await ctx.native.openViewer(url, 'signin');
    renderYou(ctx);
    const st = ctx.native.signinStatus();
    toast(st[el.dataset.v] ? 'Signed in' : 'Not signed in');
  },
  async signout(ctx) {
    if (!(await confirmDialog('Sign out of Instagram and Facebook?', 'This only affects Crave Radar, not the Instagram or Facebook apps.', 'Sign out', 'danger'))) return;
    await ctx.native.clearSignins();
    renderYou(ctx);
    toast('Signed out');
  },
  'set-bool'(ctx, el) { ctx.store.setSetting(el.dataset.k, el.checked); },
  'map-style'(ctx, el) { ctx.store.setSetting('mapStyle', el.dataset.v); ctx.mapView?.setMode(el.dataset.v); },
  'set-units'(ctx, el) { ctx.store.setSetting('units', el.dataset.v); },
  async 'place-search'(ctx) {
    const s = ctx.store.settings;
    const v = await dialog(`<h2>Place search</h2><p class="small muted">Crave Radar finds restaurants on OpenStreetMap through a Photon server. The free public server asks for fair use, which a personal app easily meets. You can point to your own Photon server instead, or turn search off and place pins yourself.</p>
      <label class="lbl">Custom Photon server (optional)</label><input class="field selectable" id="ps-url" placeholder="https://photon.example.com" value="${esc(s.photonUrl || '')}">`,
    { actions: [{ label: 'Turn off', value: 'off', kind: 'danger' }, { label: 'Save', kind: 'primary', value: (d) => ({ url: d.querySelector('#ps-url').value.trim() }) }] });
    if (!v) return;
    if (v === 'off') { ctx.store.setSetting('placeSearch', 'off'); return; }
    if (v.url && !/^https:\/\//.test(v.url)) { toast('Server must start with https://'); return; }
    ctx.store.setSetting('photonUrl', v.url);
    ctx.store.setSetting('placeSearch', 'photon');
  },
  'export-json'(ctx) { saveExport(ctx, `snowfood-backup-${stamp()}.json`, 'application/json', backupJson(ctx.store.db, ctx.native.info())); },
  'export-kml'(ctx) { saveExport(ctx, `snowfood-map-${stamp()}.kml`, 'application/vnd.google-earth.kml+xml', kml(ctx.store.db)); },
  'export-csv'(ctx) { saveExport(ctx, `snowfood-spots-${stamp()}.csv`, 'text/csv', csv(ctx.store.db)); },
  async 'import-json'(ctx) {
    const r = await ctx.native.openFile('application/json');
    if (!r || !r.ok) { if (r && r.error && r.error !== 'cancelled') toast(r.error); return; }
    let data;
    try { data = parseBackup(r.text); } catch (e) { toast(String(e.message || e)); return; }
    const how = await dialog(`<h2>Restore backup</h2><p class="muted">${data.places.length} spots and ${data.sources.length} videos in this file.</p><p class="small muted"><b>Merge</b> adds anything missing. <b>Replace</b> swaps your current map for the backup.</p>`,
      { actions: [{ label: 'Cancel', value: null, kind: 'ghost' }, { label: 'Replace', value: 'replace', kind: 'danger' }, { label: 'Merge', value: 'merge', kind: 'primary' }] });
    if (how === 'merge') toast(`Added ${ctx.store.mergeBackup(data)} items`);
    else if (how === 'replace') { ctx.store.replaceAll(data); toast('Backup restored'); }
  },
  'clear-samples'(ctx) { toast(`Removed ${clearSamples(ctx.store)} sample spots`); },
  async 'erase-all'(ctx) {
    if (!(await confirmDialog('Erase everything?', 'Every spot, video and note on this phone is deleted. Save a backup first if you might want it back.', 'Erase', 'danger'))) return;
    ctx.store.setSetting('alertsOn',false);
    ctx.store.clearAll();
    if (ctx.native.available) {
      await ctx.native.driveRadar(false);
      const cleared = await ctx.syncAlerts(true);
      if (!cleared?.ok) { toast('Map erased. Check radar settings to finish clearing alerts.'); return; }
      ctx.state.alertStatus = cleared;
    }
    toast('Erased');
  },
};
