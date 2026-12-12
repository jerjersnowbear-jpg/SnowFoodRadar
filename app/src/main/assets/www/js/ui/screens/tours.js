
import { $, esc, icon, toast, promptDialog, confirmDialog, dialog } from '../dom.js';
import { filterTours, stopKey, tourDirections, safeEvidence, findTourPlace, saveTourStop, locateTourPlace, cachedTourPoint, resolveTourPoint, planTour, tourRouteUrl, evidenceAge, tourHoursUrl, shareTourText } from '../../engine/tours.js';

import { stopAssessment, catalogReviewStats } from '../../engine/tour-audit.js';
import { CATEGORIES, REGIONS, buildDiscovery, discover } from '../../engine/tour-discovery.js';
import { US_STATES } from '../../data/cities.js';
import { routeStops, weekendPlan } from '../../engine/travel.js';
import { exportMixedTour, previewTourImport, applyTourImport } from '../../engine/tour-exchange.js';
import { distanceInfo } from '../../engine/tour-discovery.js';
import { formatWeekly } from '../../engine/tour-hours.js';
import { interpretFoodQuery } from '../../engine/smart-search.js';
import { installCatalogPoints, catalogPoint } from '../../engine/catalog-points.js';
import { cleanCustomTours, catalogRefs, combinedRefs, addCustomRef, materializeCustom, visitKey, mapTourResults, recommendTours } from '../../engine/custom-tours.js';
const model = { audit:null, index:null, catalog:null, mode:'tours', category:'', region:'', sort:'default', radius:50, unvisited:false, reviewed:false, focusStop:null, cache:new Map(), loading:false, error:'', query:'', state:'', limit:30, selected:null, detail:null, opening:false, retries:new Set(), optimized:false, resolving:false, routeError:'' };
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
    const [a,b,audit,points]=await Promise.all([read('index-1.json'),read('index-2.json'),read('audit.json'),read('coordinates.json')]);
    const index=[...a,...b];
    const files=[...new Set(index.map(t=>t.file))];
    const chunks=await Promise.all(files.map(read));files.forEach((f,i)=>model.cache.set(f,chunks[i]));
    model.catalog=buildDiscovery(chunks.flat());model.coordinateStats=installCatalogPoints(points,model.catalog);model.refs=catalogRefs(model.catalog);model.index=index;model.audit=audit;
  } catch(e) {model.error=e.message;}
  finally {model.loading=false;redraw(ctx);}
}
function progress(n,total) {return '<div class="tour-progress"><div style="width:'+Math.min(100,100*n/Math.max(1,total))+'%"></div></div>';}
let lastDiscovery=null, lastWeekend=null, pendingCoordinates=[];
export function openRouteTours(ctx){model.mode='route';model.query='';model.state='';model.region='';model.category='';model.limit=30;ctx.go('tours');}
const favorite=(ctx,id)=>!!ctx.store.settings.tourFavorites?.[id];
const modes=[['tours','All tours'],['nearby','Near me'],['stops','All stops'],['favorites','Favorites'],['progress','In progress'],['recommended','For you'],['custom','My tours'],['weekend','Build my weekend']];
function changeMode(ctx,mode){model.mode=mode;model.limit=30;model.sort=mode==='nearby'?'nearest':'default';if(mode==='nearby'){model.state='';model.region='';}redraw(ctx);}
const customs=ctx=>cleanCustomTours(ctx.store.settings.customTours);
function saveCustoms(ctx,items){ctx.store.setSetting('customTours',items);ctx.store.flush();}
function customList(ctx,node){const ts=customs(ctx);node.innerHTML='<button class="btn primary block" data-act="tour-create">+ Create a tour</button><button class="btn block" data-act="tour-import-file">Import shared tour file</button><p class="small muted">Combine catalog stops and your personal saved restaurants. Catalog visits are shared with the original tour.</p>'+ts.map(t=>'<div class="card" style="margin-bottom:10px"><div class="row"><button class="btn grow" data-act="tour-custom-open" data-id="'+esc(t.id)+'">'+esc(t.title)+' · '+t.refs.length+' stops</button><button class="btn small ghost" data-act="tour-custom-delete" data-id="'+esc(t.id)+'">Delete</button></div></div>').join('')+(!ts.length?'<p class="muted">Create a tour, then use Add to tour on any stop.</p>':'');}
function renderList(ctx) {
  const node=$('#tour-list');if(!node||!model.catalog)return;
  if(model.mode==='custom'){lastDiscovery=null;customList(ctx,node);return;}
  const result=discover(model.catalog,{query:model.query,state:model.state,region:model.region,category:model.category,mode:model.mode,sort:model.mode==='recommended'?'nearest':model.sort,includeStops:true,radius:model.radius,origin:ctx.state.loc,pointFor:s=>cachedTourPoint(ctx.store,s),visited:visited(ctx),favorites:ctx.store.settings.tourFavorites||{},audit:model.audit?.records||{},unvisited:model.unvisited,reviewed:model.reviewed,hoursFilter:model.hoursFilter,day:model.hoursDay??6,minute:model.hoursMinute??720});
  if(model.mode==='recommended')result.tours=recommendTours(result.tours,ctx.store.db.places,ctx.store.settings.tourFavorites||{});
  lastDiscovery=result;
  pendingCoordinates=result.stops.filter(r=>!cachedTourPoint(ctx.store,r.stop));
  if(model.mode==='weekend'&&ctx.state.loc)pendingCoordinates=pendingCoordinates.filter(r=>{const d=distanceInfo(r.stop,ctx.state.loc,()=>null);return d&&d.miles<=model.radius;});
  if(model.mode==='route'){result.stops=routeStops(result.stops,ctx.state.nearby.route,s=>cachedTourPoint(ctx.store,s),ctx.state.nearby.corridor*(ctx.store.settings.units==='km'?1000:1609.344));}
  if(model.mode==='weekend'){lastWeekend=weekendPlan(result.stops,ctx.state.loc,s=>cachedTourPoint(ctx.store,s),{hours:model.weekendHours||4,radius:model.radius});result.stops=lastWeekend.stops;}
  const isStops=['nearby','stops','route','weekend'].includes(model.mode),list=isStops?result.stops:result.tours;
  let html='<div class="small muted" style="margin:10px 0">'+list.length+(isStops?' distinct stops found':' tours found')+'</div>';
  if(model.mode==='weekend'){html+='<div class="card"><h3>Build my weekend</h3><label>Available time <select id="weekend-hours" class="field">'+[2,4,6,8,12].map(n=>'<option value="'+n+'" '+(n===(model.weekendHours||4)?'selected':'')+'>'+n+' hours</option>').join('')+'</select></label><p class="small muted">'+(ctx.state.loc?'Radius '+model.radius+' mi · '+lastWeekend.minutes+' estimated minutes · '+Math.round(lastWeekend.miles)+' estimated round-trip miles. Includes 45 minutes per stop. Only known coordinates; hours and budget are not verified.':'Enable location to build an itinerary.')+'</p>'+(ctx.state.loc?'':'<button class="btn" data-act="tour-location">Use my location</button>')+(list.length?'<button class="btn primary block" data-act="tour-save-weekend">Save this itinerary</button>':'')+'</div>';}
  if(model.mode==='route')html+='<p class="small muted">'+(ctx.state.nearby.route?.road?'Stops near sampled road geometry, in travel order.':'Stops near a straight-line corridor, not a road route.')+' Only known coordinates; unresolved stops are excluded.</p>';
  if(model.mode==='recommended')html+='<p class="small muted">Based on your saved foods, favorite tours and nearby known locations. Recommendations stay on your phone.</p>';
  if(isStops||model.mode==='tours'){html+='<button class="btn block" data-act="tour-map-results">View matching stops on map</button>';if(model.mode!=='nearby'&&pendingCoordinates.length&&model.mode!=='route')html+='<button class="btn block" data-act="tour-near-locate" '+(model.resolving?'disabled':'')+'>Locate up to 5 matching addresses</button><p class="tiny muted">'+pendingCoordinates.length+' candidate addresses lack usable coordinates. '+esc(model.routeError||'')+'</p>';}
  if(model.mode==='nearby'){
    html+='<p class="small muted">'+(ctx.state.loc?'Within '+model.radius+' miles of your location. City-based estimates are not restaurant coordinates; stops without location data are excluded.':'Enable location to see nearby stops.')+'</p>';
    if(!ctx.state.loc)html+='<button class="btn primary block" data-act="tour-location">Use my location</button>';
    else html+='<button class="btn block" data-act="tour-near-locate">Locate up to 5 nearby addresses</button><p class="tiny muted">Only actual address matches are saved as coordinates.</p>'+(model.routeError?'<p class="small muted">'+esc(model.routeError)+'</p>':'');
  }
  html+=list.slice(0,model.limit).map(r=>{
    if(isStops){
      const st=r.stop,m=r.members[0],d=r.distance;
      return '<article class="card" style="margin-bottom:10px"><div class="row"><div class="grow"><b>'+esc(st.name)+'</b><div class="small muted">'+esc(st.address)+'</div><div class="small">'+esc(r.dishes.join(' · '))+'</div>'+(d?'<div class="tiny muted">'+(d.kind==='city'?'Approx. '+Math.round(d.miles)+' mi to city center':d.miles.toFixed(1)+' mi straight-line to saved coordinates')+'</div>':'')+'<div class="tiny dim">'+r.members.length+' matching tour'+(r.members.length===1?'':'s')+(r.reviewed?' · Independent review available':'')+'</div></div></div><div class="tour-actions"><button class="btn small primary" data-act="tour-discovery-open" data-id="'+esc(m.tourId)+'" data-n="'+m.number+'">View stop</button><button class="btn small" data-act="tour-discovery-go" data-url="'+esc(tourDirections(st))+'">Go</button><button class="btn small" data-act="tour-add-custom" data-ref="'+esc(m.tourId+':'+m.number)+'">+ Add to tour</button></div></article>';
    }
    const t=r.tour,meta=model.index.find(x=>x.id===t.id),n=r.progress;
    return '<div class="card" style="margin-bottom:10px"><div class="row"><button class="tour-card grow" style="text-align:left" data-act="tour-open" data-id="'+esc(t.id)+'"><div class="row"><div class="tour-number">'+icon('route')+'</div><div class="grow"><b>'+esc(t.title)+'</b><div class="small muted">'+t.stops.length+' stops'+(r.matched!==t.stops.length?' · '+r.matched+' match filters':'')+(n?' · '+n+' visited':'')+'</div>'+(r.recommendReason?'<div class="tiny muted">'+esc(r.recommendReason)+'</div>':'')+'<div class="tiny dim">'+esc((meta?.states||[]).join(' · '))+'</div></div></div></button><button class="btn small ghost" data-act="tour-favorite" data-id="'+esc(t.id)+'" aria-pressed="'+favorite(ctx,t.id)+'" aria-label="'+(favorite(ctx,t.id)?'Remove favorite':'Favorite tour')+'">'+(favorite(ctx,t.id)?'★':'☆')+'</button></div>'+(n?progress(n,t.stops.length):'')+'</div>';
  }).join('');
  if(list.length>model.limit)html+='<button class="btn block" data-act="tour-more">Show more '+(isStops?'stops':'tours')+'</button>';
  if(!list.length)html+='<p class="muted">'+(model.mode==='recommended'?'Save restaurants, favorite tours or enable location to get recommendations.':'No matches. Try another category, state, radius or search.')+'</p>';
  node.innerHTML=html;
  $('#weekend-hours')?.addEventListener('change',e=>{model.weekendHours=Number(e.target.value);renderList(ctx);});
}
function listScreen(ctx) {
  const states=[...new Set(model.index.flatMap(t=>t.states))].sort();const stats=catalogReviewStats(model.audit);
  const old=$('#tour-search'), focused=old&&document.activeElement===old, pos=old?.selectionStart, scroll=screen().scrollTop, filtersOpen=$('#tour-filter-details')?.open;
  const select=(id,label,values,current)=>'<label class="small muted" for="'+id+'">'+label+'</label><select class="field" id="'+id+'">'+values.map(([v,l])=>'<option value="'+esc(v)+'" '+(String(v)===String(current)?'selected':'')+'>'+esc(l)+'</option>').join('')+'</select>';
  screen().innerHTML='<div class="tour-hero"><div class="kicker">Explore America</div><h1>Food tours</h1><div class="muted">200 curated tours · 6,000 stops</div><p class="small muted">'+stats.reviewed+' independently reviewed stops; '+stats.remaining+' awaiting independent review.</p><p class="tiny muted">'+(model.coordinateStats?.coverage||0)+' distinct venues with bundled point evidence. Additional addresses can be located on your phone.</p></div><input class="field selectable" id="tour-search" type="text" placeholder="Search tours, dishes, restaurants or addresses" aria-label="Search tours and stops" value="'+esc(model.query)+'"><button class="btn small block" data-act="tour-smart-search">Smart search</button><div class="tiny muted">Try: find pie within 50 miles, or BBQ in Virginia</div><div class="chips wrap" style="margin:12px 0">'+modes.map(([v,l])=>'<button class="btn small '+(model.mode===v?'primary':'')+'" data-act="tour-mode" data-v="'+v+'" aria-pressed="'+(model.mode===v)+'">'+l+'</button>').join('')+'</div><div class="section"><div class="section-h"><h3>Explore by food</h3><button class="btn small ghost" data-act="tour-category" data-v="">All foods</button></div><div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:6px">'+CATEGORIES.map(([v,e,l])=>'<button class="btn small '+(model.category===v?'primary':'')+'" style="white-space:normal;min-height:58px;display:block" data-act="tour-category" data-v="'+v+'" aria-pressed="'+(model.category===v)+'">'+e+'<br>'+esc(l)+'</button>').join('')+'</div></div><details id="tour-filter-details" '+(filtersOpen||model.state||model.region||model.unvisited||model.reviewed||model.hoursFilter?'open':'')+' style="margin:12px 0"><summary>Location, sorting & filters</summary><div style="display:grid;gap:8px;margin-top:10px">'+select('tour-region','Region',[['','All regions'],...Object.keys(REGIONS).map(x=>[x,x])],model.region)+select('tour-state','State',[['','All states'],...states.map(x=>[x,US_STATES[x]||x])],model.state)+select('tour-sort','Sort',[['default','Catalog order'],['alpha','Alphabetical'],['nearest','Nearest known locations'],['nearcount','Most matching stops'],['progress','Most progress'],['verified','Recently independently reviewed']],model.sort)+select('tour-radius','Nearby radius (miles)',[...new Set([25,50,100,250,model.radius])].sort((a,b)=>a-b).map(x=>[x,x+' miles']),model.radius)+'<label><input type="checkbox" id="tour-unvisited" '+(model.unvisited?'checked':'')+'> Unvisited only</label><label><input type="checkbox" id="tour-reviewed" '+(model.reviewed?'checked':'')+'> Independently reviewed only</label><label><input type="checkbox" id="tour-hours-filter" '+(model.hoursFilter?'checked':'')+'> Scheduled open on selected day/time</label>'+select('tour-hours-day','Day at destination',['Sunday','Monday','Tuesday','Wednesday','Thursday','Friday','Saturday'].map((d,i)=>[i,d]),model.hoursDay??6)+select('tour-hours-time','Local time at destination',Array.from({length:24},(_,i)=>[i*60,(i%12||12)+':00 '+(i<12?'AM':'PM')]),model.hoursMinute??720)+'<p class="tiny muted">Only recent, independently reviewed weekly schedules qualify. Holiday closures and live availability are not guaranteed.</p><button class="btn small" data-act="tour-reset">Reset filters</button></div></details><div id="tour-list"></div>';
  $('#tour-search').addEventListener('input',e=>{model.query=e.target.value;model.limit=30;renderList(ctx);});
  $('#tour-search').addEventListener('keydown',e=>{if(e.key==='Enter'){e.preventDefault();void tourActions['tour-smart-search'](ctx);}});
  for(const [id,key] of [['tour-state','state'],['tour-region','region'],['tour-sort','sort'],['tour-radius','radius'],['tour-unvisited','unvisited'],['tour-reviewed','reviewed'],['tour-hours-filter','hoursFilter'],['tour-hours-day','hoursDay'],['tour-hours-time','hoursMinute']])$('#'+id).addEventListener('change',e=>{model[key]=e.target.type==='checkbox'?e.target.checked:['radius','hoursDay','hoursMinute'].includes(key)?Number(e.target.value):e.target.value;model.limit=30;renderList(ctx);});
  renderList(ctx);screen().scrollTop=scroll;if(focused){const input=$('#tour-search');input.focus();if(pos!=null)input.setSelectionRange(pos,pos);}
}
function link(url,label) {return safeEvidence(url)?'<button class="btn small ghost" data-act="tour-source" data-url="'+esc(url)+'">'+esc(label)+'</button>':'';}
function detailScreen(ctx,t) {
  const n=t.stops.filter(s=>visited(ctx)[visitKey(t,s)]).length, remaining=t.stops.filter(s=>!visited(ctx)[visitKey(t,s)]);
  const plan=planTour(remaining,s=>cachedTourPoint(ctx.store,s),ctx.state.loc);
  const ordered=model.optimized?plan.stops:remaining;
  const next=ordered[0];const mapped=t.stops.filter(s=>cachedTourPoint(ctx.store,s)).length;
  const display=t.custom&&!model.optimized?t.stops:[...ordered,...t.stops.filter(s=>visited(ctx)[visitKey(t,s)])];
  screen().innerHTML='<button class="btn small ghost" data-act="tour-back">‹ All tours</button><div class="tour-hero" style="margin-top:12px"><div class="kicker">'+esc(t.id)+'</div><h1>'+esc(t.title)+'</h1>'+(t.custom?'<button class="btn small" data-act="tour-custom-rename">Rename</button><button class="btn small" data-act="tour-custom-add-more">Add catalog stops</button><button class="btn small" data-act="tour-custom-add-personal">Add saved restaurant</button>':'')+'<div class="muted">'+n+' of '+t.stops.length+' visited</div>'+progress(n,t.stops.length)+(next?'<button class="btn primary block" data-act="tour-go" data-n="'+next.number+'">'+icon('nav')+' Navigate to next stop</button>':'<div class="small">'+(t.stops.length?'All stops visited!':'Add stops to start your tour.')+'</div>')+'</div><div class="card"><div class="row"><h3 class="grow">Plan your drive</h3><button class="btn small ghost" data-act="tour-share">'+icon('share')+' Share tour</button></div><button class="btn small" data-act="tour-export-file">Export importable tour file</button><p class="small muted">'+mapped+' of '+t.stops.length+' stops have cached coordinates. '+(model.optimized?'Nearest-stop order uses straight-line distance; unmapped stops follow the original order.':'Original tour order.')+'</p><div class="tour-actions"><button class="btn small" data-act="tour-optimize">'+(model.optimized?'Original order':'Closest stops first')+'</button><button class="btn small" data-act="tour-locate-next" '+(model.resolving||mapped===t.stops.length?'disabled':'')+'>'+(model.resolving?'Finding locations…':'Locate up to 5 stops')+'</button><button class="btn small" data-act="tour-map-detail">Map stops</button><button class="btn small primary" data-act="tour-drive" '+(!next?'disabled':'')+'>Drive next 4</button></div>'+(model.routeError?'<p class="small muted">'+esc(model.routeError)+'</p>':'')+'</div><p class="small muted">Source information is dated; check hours before leaving.</p>'+display.map(s=>{
    const done=!!visited(ctx)[visitKey(t,s)], p=s.personalId?ctx.store.place(s.personalId):findTourPlace(ctx.store.db.places,s), point=cachedTourPoint(ctx.store,s), age=evidenceAge(s), assessment=s.personalId?{label:'Your saved restaurant',findings:'Personal save; current business status has not been independently checked.',warning:true,reviewed:false}:stopAssessment(model.audit,{id:s.originalTour||t.id},{...s,number:s.originalNumber||s.number});
    return '<article class="tour-stop '+(done?'done':'')+'" id="tour-stop-'+s.number+'"><div class="row"><div class="tour-number">'+(done?'✓':s.number)+'</div><div class="grow"><h3>'+esc(s.name)+'</h3><div class="small muted selectable">'+esc(s.address)+'</div></div></div><div style="margin-top:10px"><span class="kicker">Try this</span><div>'+esc(s.dish)+'</div><div class="tiny muted">'+(point?'Coordinates cached · ':'Address available · ')+esc(age.label)+'</div><div class="small '+(assessment.warning?'muted':'')+'">'+esc(assessment.label)+'</div></div><div class="tour-actions"><button class="btn small primary" data-act="tour-go" data-n="'+s.number+'">'+icon('nav')+' Go</button><button class="btn small" data-act="'+(p?'tour-view':'tour-save')+'" data-n="'+s.number+'">'+(p?'Saved · View':icon('plus')+' Save')+'</button><button class="btn small '+(done?'ghost':'')+'" data-act="tour-visit" data-n="'+s.number+'" aria-pressed="'+done+'">'+(done?'✓ Visited':'Mark visited')+'</button>'+(t.custom?'<button class="btn small ghost" data-act="tour-custom-move" data-n="'+s.number+'" data-dir="-1" aria-label="Move stop up">↑</button><button class="btn small ghost" data-act="tour-custom-move" data-n="'+s.number+'" data-dir="1" aria-label="Move stop down">↓</button><button class="btn small ghost" data-act="tour-custom-remove" data-n="'+s.number+'">Remove</button>':'<button class="btn small" data-act="tour-add-custom" data-ref="'+esc(t.id+':'+s.number)+'">+ Add to tour</button>')+'</div><details class="tour-evidence"><summary>Source information</summary>'+(catalogPoint(s)?'<div class="small muted">Bundled coordinate evidence: '+esc(catalogPoint(s).precision)+' · '+esc(catalogPoint(s).checked)+'</div>'+link(catalogPoint(s).source,'Coordinate source'):'')+'<div><b>'+esc(assessment.label)+'</b></div><div class="selectable">'+esc(assessment.findings)+'</div>'+(formatWeekly(assessment)?'<div class="small muted">Regular weekly schedule: '+esc(formatWeekly(assessment))+' (not live; confirm holiday hours).</div>':'')+'<div class="tour-actions">'+(assessment.reviewed?link(assessment.source,'Independent source')+link(assessment.second,'Second source'):'')+'</div><div class="small muted" style="margin-top:8px">Original catalog: '+esc(s.status)+' · '+esc(s.checked)+'</div>'+(s.notes?'<div class="selectable">Original notes: '+esc(s.notes)+'</div>':'')+'<div class="tour-actions">'+link(s.operating,'Operating evidence')+link(s.menu,'Menu evidence')+'<button class="btn small ghost" data-act="tour-hours" data-n="'+s.number+'">Check current hours</button></div></details></article>';
  }).join('');
}
export function renderTours(ctx) {
  const el=screen();if(!el)return;
  if(!model.index){el.innerHTML='<h1>Food tours</h1><p class="muted">'+esc(model.error||'Loading the offline tour catalog…')+'</p>'+(model.error?'<button class="btn" data-act="tour-retry">Retry</button>':'');if(!model.error)void loadIndex(ctx);return;}
  if(model.selected && model.opening){el.innerHTML='<button class="btn small ghost" data-act="tour-back">‹ All tours</button><p class="muted">Loading stops…</p>';return;}
  if(model.selected && model.detail){if(model.detail.custom){const t=customs(ctx).find(x=>x.id===model.selected);if(!t){model.selected=null;model.detail=null;listScreen(ctx);return;}model.detail=materializeCustom(t,combinedRefs(model.refs,ctx.store.db.places));}detailScreen(ctx,model.detail);return;}
  if(model.selected && model.error){el.innerHTML='<button class="btn small ghost" data-act="tour-back">‹ All tours</button><p class="muted">'+esc(model.error)+'</p><button class="btn" data-act="tour-open" data-id="'+esc(model.selected)+'">Retry</button>';return;}
  listScreen(ctx);
}
export function closeTourDetail(ctx) {
  if(!model.selected)return false;
  model.selected=null;model.detail=null;model.error='';model.opening=false;redraw(ctx);screen().scrollTop=0;return true;
}
function openCustom(ctx,id){const t=customs(ctx).find(x=>x.id===id);if(!t)return;model.selected=id;model.detail=materializeCustom(t,combinedRefs(model.refs,ctx.store.db.places));model.opening=false;model.optimized=false;model.routeError='';redraw(ctx);}
function showResultsMap(ctx,rows){const {pins,unmapped}=mapTourResults(rows,s=>cachedTourPoint(ctx.store,s));if(!pins.length){toast('No exact pins yet. Locate addresses first; approximate city centers are not shown as restaurant pins.');return;}ctx.showTourMap(pins,unmapped,p=>{ctx.go('tours');if(p.personalId){ctx.openPlace(p.personalId);return;}model.focusStop=p.number;void tourActions['tour-open'](ctx,{dataset:{id:p.tourId}});});}
function getStop(el){return model.detail?.stops.find(s=>s.number===Number(el.dataset.n));}
export const tourActions = {
  async 'tour-smart-search'(ctx){const p=interpretFoodQuery($('#tour-search')?.value||model.query);model.query=p.query;model.mode=p.nearby?'nearby':'stops';model.sort=p.nearby?'nearest':'default';model.state=p.state;model.region='';model.category='';model.unvisited=p.unvisited;model.reviewed=false;model.hoursFilter=false;model.limit=30;if(p.radius)model.radius=p.radius;if(p.nearby&&!ctx.state.loc)await ctx.getLoc({prompt:true});redraw(ctx);},
  async 'tour-create'(ctx){const title=await promptDialog('Name your food tour',{placeholder:'Weekend pie trail',okLabel:'Create'});if(!title?.trim())return;const ts=customs(ctx);if(ts.length>=100){toast('Maximum 100 custom tours');return;}const t={id:'custom-'+Date.now().toString(36)+Math.random().toString(36).slice(2,8),title:title.trim().slice(0,80),refs:[]};saveCustoms(ctx,[...ts,t]);model.mode='custom';redraw(ctx);},
  async 'tour-add-custom'(ctx,el){const key=el.dataset.ref;if(!model.refs.has(key))return;let ts=customs(ctx);let id=await dialog('<h2>Add to your tour</h2>'+ts.map(t=>'<button class="option" data-pick="'+esc(t.id)+'">'+esc(t.title)+' · '+t.refs.length+' stops</button>').join(''),{actions:[{label:'New tour',value:'new',kind:'primary'},{label:'Cancel',value:null,kind:'ghost'}]});if(!id)return;if(id==='new'){const title=await promptDialog('Name your food tour',{placeholder:'Weekend food trail',okLabel:'Create'});if(!title?.trim()||ts.length>=100)return;id='custom-'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);ts=[...ts,{id,title:title.trim().slice(0,80),refs:[]}];}const old=ts.find(t=>t.id===id);if(!old)return;const next=addCustomRef(old,key,model.refs);saveCustoms(ctx,ts.map(t=>t.id===id?next:t));toast(next.refs.length===old.refs.length?'Already included or tour is full':'Added to '+next.title);redraw(ctx);},
  'tour-custom-open'(ctx,el){openCustom(ctx,el.dataset.id);},
  async 'tour-custom-delete'(ctx,el){const id=el.dataset.id,t=customs(ctx).find(x=>x.id===id);if(t&&await confirmDialog('Delete custom tour?', 'Your saved restaurants and original tour visits will remain.','Delete','danger')){saveCustoms(ctx,customs(ctx).filter(x=>x.id!==id));redraw(ctx);}},
  async 'tour-custom-rename'(ctx){const id=model.detail?.id,t=customs(ctx).find(x=>x.id===id);if(!t)return;const title=await promptDialog('Rename tour',{value:t.title});if(title?.trim()){saveCustoms(ctx,customs(ctx).map(x=>x.id===id?{...x,title:title.trim().slice(0,80)}:x));openCustom(ctx,id);}},
  async 'tour-custom-add-personal'(ctx){const id=model.detail?.id,t=customs(ctx).find(x=>x.id===id);if(!t)return;const q=await promptDialog('Find a saved restaurant',{placeholder:'Name, address or dish (blank = all)',okLabel:'Search'});if(q==null)return;const refs=combinedRefs(model.refs,ctx.store.db.places),terms=q.toLowerCase().trim().split(/\s+/).filter(Boolean);const matches=[...refs.entries()].filter(([k,x])=>k.startsWith('P:')&&terms.every(w=>(x.stop.name+' '+x.stop.address+' '+x.stop.dish).toLowerCase().includes(w))).slice(0,50);if(!matches.length){toast('No saved restaurants with addresses match');return;}const key=await dialog('<h2>Add saved restaurant</h2>'+matches.map(([k,x])=>'<button class="option" data-pick="'+esc(k)+'"><div><b>'+esc(x.stop.name)+'</b><div class="small muted">'+esc(x.stop.address)+'</div></div></button>').join(''),{actions:[{label:'Cancel',value:null,kind:'ghost'}]});if(!key)return;const next=addCustomRef(t,key,refs);if(next===t){toast('Already included or tour is full');return;}saveCustoms(ctx,customs(ctx).map(x=>x.id===id?next:x));openCustom(ctx,id);},
  'tour-custom-add-more'(ctx){closeTourDetail(ctx);changeMode(ctx,'stops');},
  'tour-custom-remove'(ctx,el){const s=getStop(el),id=model.detail?.id;if(!s?.originalTour)return;saveCustoms(ctx,customs(ctx).map(t=>t.id===id?{...t,refs:t.refs.filter(k=>k!==visitKey(model.detail,s))}:t));openCustom(ctx,id);},
  'tour-custom-move'(ctx,el){const s=getStop(el),id=model.detail?.id,t=customs(ctx).find(x=>x.id===id);if(!s||!t)return;const refs=[...t.refs],i=refs.indexOf(visitKey(model.detail,s)),j=i+Number(el.dataset.dir);if(i<0||j<0||j>=refs.length)return;[refs[i],refs[j]]=[refs[j],refs[i]];saveCustoms(ctx,customs(ctx).map(x=>x.id===id?{...x,refs}:x));openCustom(ctx,id);},
  async 'tour-save-weekend'(ctx){if(!lastWeekend?.stops.length)return;const title=await promptDialog('Name your itinerary',{value:'Weekend food tour',okLabel:'Save'});if(!title?.trim())return;const ts=customs(ctx);if(ts.length>=100){toast('Maximum 100 custom tours');return;}let t={id:'custom-'+Date.now().toString(36)+Math.random().toString(36).slice(2,8),title:title.trim().slice(0,80),refs:[]};for(const r of lastWeekend.stops){const m=r.members[0];t=addCustomRef(t,m.tourId+':'+m.number,model.refs);}saveCustoms(ctx,[...ts,t]);model.mode='custom';openCustom(ctx,t.id);},
  'tour-map-results'(ctx){showResultsMap(ctx,lastDiscovery?.stops||[]);},
  'tour-map-detail'(ctx){const t=model.detail;if(t)showResultsMap(ctx,t.stops.map(s=>({stop:s,members:[{tourId:s.originalTour||t.id,number:s.originalNumber||s.number}]})));},
  'tour-retry'(ctx){model.error='';void loadIndex(ctx);redraw(ctx);},
  'tour-more'(ctx){model.limit+=30;renderList(ctx);},
  'tour-mode'(ctx,el){changeMode(ctx,el.dataset.v);},
  'tour-category'(ctx,el){model.category=model.category===el.dataset.v?'':el.dataset.v;model.limit=30;redraw(ctx);},
  'tour-reset'(ctx){Object.assign(model,{query:'',state:'',region:'',category:'',sort:model.mode==='nearby'?'nearest':'default',radius:50,unvisited:false,reviewed:false,hoursFilter:false,hoursDay:6,hoursMinute:720,limit:30});redraw(ctx);},
  async 'tour-location'(ctx){await ctx.getLoc({prompt:true});redraw(ctx);},
  async 'tour-near-locate'(ctx){if(model.resolving)return;const batch=pendingCoordinates.filter(r=>!cachedTourPoint(ctx.store,r.stop)&&!model.retries.has('near:'+r.key)).slice(0,5);if(!batch.length){toast('No more untried addresses in these results');return;}model.resolving=true;let found=0;try{for(const r of batch){model.retries.add('near:'+r.key);try{if(await resolveTourPoint(ctx.store,ctx.geo,r.stop))found++;}catch{break;}}}finally{model.resolving=false;model.routeError=found+' of '+batch.length+' addresses located. Unmatched addresses remain available.';redraw(ctx);}},
  'tour-favorite'(ctx,el){const f={...(ctx.store.settings.tourFavorites||{})};if(f[el.dataset.id])delete f[el.dataset.id];else f[el.dataset.id]=true;ctx.store.setSetting('tourFavorites',f);ctx.store.flush();redraw(ctx);},
  'tour-discovery-go'(ctx,el){const u=el.dataset.url;if(u?.startsWith('https://www.google.com/maps/dir/?api=1&destination='))ctx.native.openExternal(u);},
  async 'tour-discovery-open'(ctx,el){model.focusStop=Number(el.dataset.n);await tourActions['tour-open'](ctx,el);},
  'tour-back'(ctx){closeTourDetail(ctx);},
  async 'tour-open'(ctx,el) {
    const meta=model.index.find(t=>t.id===el.dataset.id);if(!meta)return;
    model.selected=meta.id;model.detail=null;model.error='';model.opening=true;model.optimized=false;model.routeError='';redraw(ctx);screen().scrollTop=0;
    try {
      if(!model.cache.has(meta.file))model.cache.set(meta.file,await read(meta.file));
      if(model.selected!==meta.id)return;
      model.detail=model.cache.get(meta.file).find(t=>t.id===meta.id);
      if(!model.detail)throw Error('Tour not found in catalog');
      // Retry a limited number of previously saved addresses when a tour is reopened.
      const pending=model.detail.stops.map(s=>findTourPlace(ctx.store.db.places,s)).filter(p=>p&&p.lat==null&&!model.retries.has(p.id)).slice(0,3);
      for(const p of pending){model.retries.add(p.id);void locateTourPlace(ctx.store,ctx.geo,p);}
    }catch(e){if(model.selected===meta.id)model.error=e.message;}
    finally{if(model.selected===meta.id){model.opening=false;redraw(ctx);if(model.focusStop){$('#tour-stop-'+model.focusStop)?.scrollIntoView({block:'start'});model.focusStop=null;}}}
  },
  async 'tour-export-file'(ctx){const t=model.detail;if(!t||!t.stops.length){toast('Add at least one stop first');return;}if(t.stops.some(s=>s.personalId)&&!await confirmDialog('Export personal saved places?','The file includes the selected restaurant names, addresses and dishes, but not private notes, videos or visit history.','Export'))return;let raw;try{raw=exportMixedTour(t);}catch(e){toast(e.message);return;}const result=await ctx.native.saveFile('snowfood-tour-'+Date.now()+'.json','application/json',raw);if(result?.ok)toast('Tour file saved. Share this file with another SnowFood Radar user.');else if(result?.error&&result.error!=='cancelled')toast(result.error);},
  async 'tour-import-file'(ctx){const f=await ctx.native.openFile('application/json');if(!f?.ok){if(f?.error&&f.error!=='cancelled')toast(f.error);return;}const ts=customs(ctx);if(ts.length>=100){toast('Maximum 100 custom tours');return;}const id='custom-'+Date.now().toString(36)+Math.random().toString(36).slice(2,8);let result;try{result=previewTourImport(f.text,model.refs,id);}catch(e){toast(e.message);return;}if(!await confirmDialog('Import '+result.tour.title+'?',result.entries.length+' stops; '+result.personalCount+' shared personal restaurants may be added to your map without coordinates. '+result.unknown+' unavailable; '+result.duplicates+' duplicates skipped. Your existing tours will remain.','Import'))return;const imported=applyTourImport(result,ctx.store,model.refs);saveCustoms(ctx,[...customs(ctx),imported.tour]);model.mode='custom';openCustom(ctx,id);},
  async 'tour-share'(ctx){const t=model.detail;if(!t)return;if(t.stops.some(s=>s.personalId)&&!await confirmDialog('Share personal saved places?','The itinerary includes their names, addresses and dishes, but no private notes or video history.','Share'))return;ctx.native.share(shareTourText(t),t.title);},
  'tour-go'(ctx,el){const s=getStop(el);if(s)ctx.native.openExternal(tourDirections(s));},
  'tour-hours'(ctx,el){const s=getStop(el);if(s)ctx.native.openExternal(tourHoursUrl(s));},
  'tour-optimize'(ctx){model.optimized=!model.optimized;redraw(ctx);},
  'tour-drive'(ctx){const t=model.detail;if(!t)return;const left=t.stops.filter(s=>!visited(ctx)[visitKey(t,s)]);const ordered=model.optimized?planTour(left,s=>cachedTourPoint(ctx.store,s),ctx.state.loc).stops:left;const url=tourRouteUrl(ordered);if(url)ctx.native.openExternal(url);},
  async 'tour-locate-next'(ctx){
    const t=model.detail;if(!t||model.resolving)return;
    const remaining=t.stops.filter(s=>!cachedTourPoint(ctx.store,s));
    const batch=remaining.filter(s=>!model.retries.has('tour:'+stopKey(t.id,s.number))).slice(0,5);
    if(!batch.length){model.routeError='No more untried stops in this session. Try again after reopening the app.';redraw(ctx);return;}
    model.resolving=true;model.routeError='';redraw(ctx);let found=0;
    try{for(const s of batch){model.retries.add('tour:'+stopKey(t.id,s.number));try{if(await resolveTourPoint(ctx.store,ctx.geo,s))found++;}catch{break;}}}
    finally{model.resolving=false;if(model.selected===t.id){model.routeError=found+' of '+batch.length+' coordinates found. Unmatched stops retain their original addresses.';redraw(ctx);}}
  },
  'tour-source'(ctx,el){const u=safeEvidence(el.dataset.url);if(u)ctx.native.openExternal(u);},
  async 'tour-save'(ctx,el){
    const s=getStop(el), t=model.detail;if(!s||!t)return;
    if(s.personalId){toast('This is already a personal saved restaurant');return;}
    const p=saveTourStop(ctx.store,s.originalTour?{id:s.originalTour,title:s.originalTitle}:t,s.originalTour?{...s,number:s.originalNumber}:s);ctx.store.flush();toast('Saved '+p.name);redraw(ctx);
    const point=cachedTourPoint(ctx.store,s);if(point && p.lat==null){ctx.store.updatePlace(p.id,{...point,match:{by:'address',why:'cached tour street address',sourceAddress:s.address}});ctx.store.flush();}else await locateTourPlace(ctx.store,ctx.geo,p);
  },
  'tour-view'(ctx,el){const s=getStop(el);const p=s&&(s.personalId?ctx.store.place(s.personalId):findTourPlace(ctx.store.db.places,s));if(p)ctx.openPlace(p.id);},
  'tour-visit'(ctx,el){
    const s=getStop(el),t=model.detail;if(!s||!t)return;
    const key=visitKey(t,s),v={...visited(ctx)};
    if(v[key])delete v[key];else v[key]=true;
    ctx.store.setSetting('tourVisited',v);ctx.store.flush();
    const y=screen().scrollTop;redraw(ctx);screen().scrollTop=y;
  },
};
