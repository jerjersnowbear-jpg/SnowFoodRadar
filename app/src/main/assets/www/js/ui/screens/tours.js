
import { $, esc, icon, toast } from '../dom.js';
import { filterTours, stopKey, tourDirections, safeEvidence, findTourPlace, saveTourStop, locateTourPlace } from '../../engine/tours.js';

const model = { index:null, cache:new Map(), loading:false, error:'', query:'', state:'', limit:30, selected:null, detail:null, opening:false, retries:new Set() };
const dataUrl = file => new URL('../../../data/tours/'+file, import.meta.url);
async function read(file) {
  const r=await fetch(dataUrl(file));
  if(!r.ok) throw Error('Tour catalog could not load');
  return r.json();
}
const active = ctx => ctx.state.tab==='tours';
const screen = () => $('#view-tours');
const visited = ctx => ctx.store.settings.tourVisited || {};
const count = (ctx,id) => Object.keys(visited(ctx)).filter(k=>k.startsWith(id+':') && visited(ctx)[k]).length;
function redraw(ctx) { if(active(ctx)) renderTours(ctx); }
async function loadIndex(ctx) {
  if(model.loading || model.index) return;
  model.loading=true; model.error='';
  try {
    const a=await Promise.all([read('index-1.json'),read('index-2.json')]);
    model.index=a.flat();
  } catch(e) {model.error=e.message;}
  finally {model.loading=false;redraw(ctx);}
}
function progress(n,total) {return '<div class="tour-progress"><div style="width:'+Math.min(100,100*n/Math.max(1,total))+'%"></div></div>';}
function renderList(ctx) {
  const node=$('#tour-list');if(!node||!model.index)return;
  const list=filterTours(model.index,model.query,model.state);
  node.innerHTML='<div class="small muted" style="margin:10px 0">'+list.length+' tours found</div>'+list.slice(0,model.limit).map(t=>{
    const n=count(ctx,t.id);
    return '<button class="card tour-card" data-act="tour-open" data-id="'+esc(t.id)+'"><div class="row"><div class="tour-number">'+icon('route')+'</div><div class="grow"><b>'+esc(t.title)+'</b><div class="small muted">'+t.count+' stops'+(n?' · '+n+' visited':'')+'</div><div class="tiny dim">'+esc(t.states.join(' · '))+'</div></div><span class="muted">›</span></div>'+(n?progress(n,t.count):'')+'</button>';
  }).join('')+(list.length>model.limit?'<button class="btn block" data-act="tour-more">Show more tours</button>':'')+(!list.length?'<p class="muted">No tours match. Try a different search or state.</p>':'');
}
function listScreen(ctx) {
  const states=[...new Set(model.index.flatMap(t=>t.states))].sort();
  screen().innerHTML='<div class="tour-hero"><div class="kicker">Explore America</div><h1>Food tours</h1><div class="muted">200 curated tours · 6,000 stops</div><p class="small">Choose a tour, find your next bite, and track your progress. Your personal map stays yours.</p></div><div class="tour-filters"><input class="field selectable" id="tour-search" type="search" placeholder="Search tours" aria-label="Search tours" value="'+esc(model.query)+'"><select class="field" id="tour-state" aria-label="Filter by state"><option value="">All states</option>'+states.map(s=>'<option value="'+esc(s)+'" '+(s===model.state?'selected':'')+'>'+esc(s)+'</option>').join('')+'</select></div><div id="tour-list"></div>';
  $('#tour-search').addEventListener('input',e=>{model.query=e.target.value;model.limit=30;renderList(ctx);});
  $('#tour-state').addEventListener('change',e=>{model.state=e.target.value;model.limit=30;renderList(ctx);});
  renderList(ctx);
}
function link(url,label) {return safeEvidence(url)?'<button class="btn small ghost" data-act="tour-source" data-url="'+esc(url)+'">'+esc(label)+'</button>':'';}
function detailScreen(ctx,t) {
  const n=count(ctx,t.id), next=t.stops.find(s=>!visited(ctx)[stopKey(t.id,s.number)]);
  screen().innerHTML='<button class="btn small ghost" data-act="tour-back">‹ All tours</button><div class="tour-hero" style="margin-top:12px"><div class="kicker">'+esc(t.id)+'</div><h1>'+esc(t.title)+'</h1><div class="muted">'+n+' of '+t.stops.length+' visited</div>'+progress(n,t.stops.length)+(next?'<button class="btn primary block" data-act="tour-go" data-n="'+next.number+'">'+icon('nav')+' Navigate to next stop</button>':'<div class="small">All stops visited!</div>')+'</div><p class="small muted">Stops follow the supplied tour order, not a time-optimized driving route. Operating information is from the imported source, not a live hours check.</p>'+t.stops.map(s=>{
    const done=!!visited(ctx)[stopKey(t.id,s.number)], p=findTourPlace(ctx.store.db.places,s);
    return '<article class="tour-stop '+(done?'done':'')+'" id="tour-stop-'+s.number+'"><div class="row"><div class="tour-number">'+(done?'✓':s.number)+'</div><div class="grow"><h3>'+esc(s.name)+'</h3><div class="small muted selectable">'+esc(s.address)+'</div></div></div><div style="margin-top:10px"><span class="kicker">Try this</span><div>'+esc(s.dish)+'</div></div><div class="tour-actions"><button class="btn small primary" data-act="tour-go" data-n="'+s.number+'">'+icon('nav')+' Go</button><button class="btn small" data-act="'+(p?'tour-view':'tour-save')+'" data-n="'+s.number+'">'+(p?'Saved · View':icon('plus')+' Save')+'</button><button class="btn small '+(done?'ghost':'')+'" data-act="tour-visit" data-n="'+s.number+'" aria-pressed="'+done+'">'+(done?'✓ Visited':'Mark visited')+'</button></div><details class="tour-evidence"><summary>Source information</summary><div>'+esc(s.status)+' · Checked '+esc(s.checked)+'</div>'+(s.notes?'<div class="selectable">'+esc(s.notes)+'</div>':'')+'<div class="tour-actions">'+link(s.operating,'Operating evidence')+link(s.menu,'Menu evidence')+'</div></details></article>';
  }).join('');
}
export function renderTours(ctx) {
  const el=screen();if(!el)return;
  if(!model.index){el.innerHTML='<h1>Food tours</h1><p class="muted">'+esc(model.error||'Loading the offline tour catalog…')+'</p>'+(model.error?'<button class="btn" data-act="tour-retry">Retry</button>':'');if(!model.error)void loadIndex(ctx);return;}
  if(model.selected && model.opening){el.innerHTML='<button class="btn small ghost" data-act="tour-back">‹ All tours</button><p class="muted">Loading stops…</p>';return;}
  if(model.selected && model.detail){detailScreen(ctx,model.detail);return;}
  if(model.selected && model.error){el.innerHTML='<button class="btn small ghost" data-act="tour-back">‹ All tours</button><p class="muted">'+esc(model.error)+'</p><button class="btn" data-act="tour-open" data-id="'+esc(model.selected)+'">Retry</button>';return;}
  listScreen(ctx);
}
export function closeTourDetail(ctx) {
  if(!model.selected)return false;
  model.selected=null;model.detail=null;model.error='';model.opening=false;redraw(ctx);screen().scrollTop=0;return true;
}
function getStop(el){return model.detail?.stops.find(s=>s.number===Number(el.dataset.n));}
export const tourActions = {
  'tour-retry'(ctx){model.error='';void loadIndex(ctx);redraw(ctx);},
  'tour-more'(ctx){model.limit+=30;renderList(ctx);},
  'tour-back'(ctx){closeTourDetail(ctx);},
  async 'tour-open'(ctx,el) {
    const meta=model.index.find(t=>t.id===el.dataset.id);if(!meta)return;
    model.selected=meta.id;model.detail=null;model.error='';model.opening=true;redraw(ctx);screen().scrollTop=0;
    try {
      if(!model.cache.has(meta.file))model.cache.set(meta.file,await read(meta.file));
      if(model.selected!==meta.id)return;
      model.detail=model.cache.get(meta.file).find(t=>t.id===meta.id);
      if(!model.detail)throw Error('Tour not found in catalog');
      // Retry a limited number of previously saved addresses when a tour is reopened.
      const pending=model.detail.stops.map(s=>findTourPlace(ctx.store.db.places,s)).filter(p=>p&&p.lat==null&&!model.retries.has(p.id)).slice(0,3);
      for(const p of pending){model.retries.add(p.id);void locateTourPlace(ctx.store,ctx.geo,p);}
    }catch(e){if(model.selected===meta.id)model.error=e.message;}
    finally{if(model.selected===meta.id){model.opening=false;redraw(ctx);}}
  },
  'tour-go'(ctx,el){const s=getStop(el);if(s)ctx.native.openExternal(tourDirections(s));},
  'tour-source'(ctx,el){const u=safeEvidence(el.dataset.url);if(u)ctx.native.openExternal(u);},
  async 'tour-save'(ctx,el){
    const s=getStop(el), t=model.detail;if(!s||!t)return;
    const p=saveTourStop(ctx.store,t,s);ctx.store.flush();toast('Saved '+p.name);redraw(ctx);
    await locateTourPlace(ctx.store,ctx.geo,p);
  },
  'tour-view'(ctx,el){const s=getStop(el);const p=s&&findTourPlace(ctx.store.db.places,s);if(p)ctx.openPlace(p.id);},
  'tour-visit'(ctx,el){
    const s=getStop(el),t=model.detail;if(!s||!t)return;
    const key=stopKey(t.id,s.number),v={...visited(ctx)};
    if(v[key])delete v[key];else v[key]=true;
    ctx.store.setSetting('tourVisited',v);ctx.store.flush();
    const y=screen().scrollTop;redraw(ctx);screen().scrollTop=y;
  },
};
