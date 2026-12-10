import {$,esc,icon,dialog,confirmDialog,toast,closeSheet} from '../dom.js';
import {TOUR_TYPES,tourId,normalizeStop,progress,orderedStops,moveStop,optimizeTour,stopDirections,dayRoutes,tourShareText,exportTour,importTour,hasPoint} from '../../engine/tours.js';
import {savedAddressEntries} from '../saved-destinations.js';
const type=t=>TOUR_TYPES.find(x=>x[0]===t.type)||TOUR_TYPES.at(-1);
const btn=(action,label,attrs='',kind='')=>'<button class="btn '+kind+'" data-act="'+action+'" '+attrs+'>'+label+'</button>';
const opts=(items,v)=>items.map(([id,label])=>'<option value="'+esc(id)+'" '+(String(id)===String(v)?'selected':'')+'>'+esc(label)+'</option>').join('');
const sel=(id,items,v)=>'<select class="field" id="'+id+'">'+opts(items,v)+'</select>';
const field=(id,label,value='',placeholder='')=>'<label class="lbl" for="'+id+'">'+label+'</label><input class="field selectable" id="'+id+'" value="'+esc(value)+'" placeholder="'+esc(placeholder)+'">';
const area=(id,label,value='')=>'<label class="lbl" for="'+id+'">'+label+'</label><textarea class="field selectable" id="'+id+'" rows="2">'+esc(value)+'</textarea>';
const val=(d,id)=>d.querySelector('#'+id).value.trim();
const actions=(label,read)=>[{label:'Cancel',value:null,kind:'ghost'},{label,value:read,kind:'primary'}];
const selected=ctx=>ctx.store.db.tours.find(t=>t.id===ctx.state.tourId);
const save=(ctx,t)=>{const next=ctx.store.saveTour(t);ctx.state.tourId=next.id;renderTours(ctx);return next;};
const currentStop=(ctx,el)=>selected(ctx)?.stops.find(s=>s.id===el.dataset.stop);
function changeStop(ctx,stop,patch){const t=selected(ctx);if(t&&stop)save(ctx,{...t,stops:t.stops.map(s=>s.id===stop.id?{...s,...patch}:s)});}
function choices(ctx){
 const saved=ctx.store.db.places.filter(p=>!p.sample).map(p=>({name:p.name,address:p.address||[p.city,p.region].filter(Boolean).join(', '),lat:p.lat,lng:p.lng,dishes:p.dishes.map(d=>d.name)}));
 const pending=savedAddressEntries(ctx.store.db.sources).map(({review:r})=>({name:r.want.name,address:r.want.address||[r.want.city,r.want.region].filter(Boolean).join(', '),dishes:r.want.dishes||[]}));
 return [...saved,...pending].filter(p=>p.name).sort((a,b)=>a.name.localeCompare(b.name));
}
async function editTour(ctx,t=null,preset='pie'){
 const result=await dialog('<h2>'+(t?'Edit tour':'Create a food tour')+'</h2>'+field('tour-name','Tour name',t?.name||'', 'Our pie tour')+'<label class="lbl" for="tour-type">Food category</label>'+sel('tour-type',TOUR_TYPES.map(([k,e,n])=>[k,e+' '+n]),t?.type||preset)+field('tour-author','Curator (optional)',t?.author||'')+area('tour-description','Tour description',t?.description||''),{actions:actions(t?'Save changes':'Create tour',d=>({name:val(d,'tour-name'),type:val(d,'tour-type'),author:val(d,'tour-author'),description:val(d,'tour-description')}))});
 if(!result)return;if(!result.name){toast('Enter a tour name');return;}
 save(ctx,{...(t||{id:tourId(),stops:[]}),...result});toast(t?'Tour updated':'Tour created');
}
async function editStop(ctx,stop=null,initial=null){
 const t=selected(ctx);if(!t)return;
 const list=choices(ctx),base=stop||initial||{};
 const body='<h2>'+(stop?'Edit stop':'Add a food stop')+'</h2>'+(!stop&&!initial?'<label class="lbl" for="tour-place">Choose from saved restaurants</label>'+sel('tour-place',[['','Enter manually'],...list.map((p,i)=>[String(i),p.name+' · '+p.address])],''):'')+field('stop-name','Restaurant',base.name||'','Restaurant name')+field('stop-address','Address',base.address||'','Street, city, state')+field('stop-dish','What to order',base.dish||base.dishes?.[0]?.name||base.dishes?.[0]||'','e.g. Key lime pie')+'<div id="tour-dish-suggestions" class="small muted"></div><label class="lbl" for="stop-day">Tour day</label>'+sel('stop-day',Array.from({length:30},(_,i)=>[i+1,'Day '+(i+1)]),base.day||1);
 let picked=base;
 const result=await dialog(body,{onMount:d=>{d.querySelector('#tour-place')?.addEventListener('change',ev=>{picked=ev.target.value===''?{}:list[Number(ev.target.value)];d.querySelector('#stop-name').value=picked.name||'';d.querySelector('#stop-address').value=picked.address||'';d.querySelector('#stop-dish').value=picked.dishes?.[0]||'';d.querySelector('#tour-dish-suggestions').textContent=picked.dishes?.length?'Saved dishes: '+picked.dishes.join(', '):'';});},actions:actions(stop?'Save stop':'Add stop',d=>({name:val(d,'stop-name'),address:val(d,'stop-address'),dish:val(d,'stop-dish'),day:Number(val(d,'stop-day'))}))});
 if(!result)return;if(!result.name){toast('Enter a restaurant name');return;}
 if(!stop&&t.stops.length>=200){toast('Tour has reached 200 stops');return;}
 const latest=ctx.store.db.tours.find(x=>x.id===t.id);if(!latest)return;
 const point=hasPoint(picked)&&picked.name===result.name&&picked.address===result.address?{lat:picked.lat,lng:picked.lng}:{lat:null,lng:null};
 const next=normalizeStop({...stop,...result,...point});
 save(ctx,{...latest,stops:stop?latest.stops.map(s=>s.id===stop.id?next:s):[...latest.stops,next]});
}
function card(t){const p=progress(t),ty=type(t);return '<button class="tour-card" data-act="tour-open" data-id="'+esc(t.id)+'"><span class="tour-em">'+ty[1]+'</span><div class="grow"><b>'+esc(t.name)+'</b><div class="small muted">'+esc(ty[2])+' · '+p.total+' stops · '+p.done+' visited</div><div class="tour-progress"><i style="width:'+p.percent+'%"></i></div></div><span>›</span></button>';}
function stopCard(s,i,t){const attrs='data-stop="'+esc(s.id)+'"';return '<article class="tour-stop"><div class="row"><span class="tour-number">'+(s.doneAt?'✓':i+1)+'</span><div class="grow"><h3>'+esc(s.name)+'</h3><div class="small muted">'+esc(s.address||'Address not entered')+'</div></div></div>'+(s.dish?'<div class="tour-dish">Try: '+esc(s.dish)+'</div>':'')+(s.rating?'<div class="tour-rating">'+('★'.repeat(s.rating))+' '+s.rating+'/5</div>':'')+(s.notes?'<p class="small muted">'+esc(s.notes)+'</p>':'')+'<div class="row wrap tour-stop-actions">'+btn('tour-directions','Directions',attrs)+btn('tour-visit',s.doneAt?'Visited ✓':'Mark visited',attrs,s.doneAt?'':'primary')+btn('tour-rate','Rate / notes',attrs)+'</div><details><summary>Manage stop</summary><div class="row wrap">'+btn('tour-move','↑',attrs+' data-v="-1" aria-label="Move stop up"')+btn('tour-move','↓',attrs+' data-v="1" aria-label="Move stop down"')+btn('tour-edit-stop','Edit',attrs)+btn('tour-remove-stop','Remove',attrs,'danger')+'</div></details></article>';}
export function renderTours(ctx){
 const v=$('#view-tours'),t=selected(ctx),scroll=v.scrollTop;
 if(!t){const all=ctx.store.db.tours;v.innerHTML='<div class="kicker">Food adventures</div><h1>Food tours</h1><p class="muted">Pick a theme. Plan your stops. Taste them all.</p><div class="row wrap tour-toolbar">'+btn('tour-new',icon('plus')+' Create tour','','primary')+btn('tour-import','Import tour')+'</div><h2>Choose your adventure</h2><div class="tour-categories">'+TOUR_TYPES.map(([k,e,n])=>'<button data-act="tour-new" data-v="'+k+'"><span>'+e+'</span><b>'+n+' tour</b></button>').join('')+'</div><h2>My tours</h2>'+(all.length?all.map(card).join(''):'<div class="card muted">Create your first tour or import one shared by a friend.</div>');}
 else {const p=progress(t),ty=type(t),stops=orderedStops(t),days=[...new Set(stops.map(s=>s.day))];v.innerHTML=btn('tour-back','‹ All tours','','ghost')+'<div class="tour-hero"><div class="tour-em">'+ty[1]+'</div><div class="kicker">'+esc(ty[2])+' tour</div><h1>'+esc(t.name)+'</h1>'+(t.author?'<p class="small muted">Curated by '+esc(t.author)+'</p>':'')+(t.description?'<p>'+esc(t.description)+'</p>':'')+'<div class="tour-progress"><i style="width:'+p.percent+'%"></i></div><div class="small">'+p.done+' of '+p.total+' stops visited'+(p.total&&p.done===p.total?' · Tour complete!':'')+'</div></div><div class="row wrap tour-toolbar">'+btn('tour-add-stop',icon('plus')+' Add stop','','primary')+btn('tour-share',icon('share')+' Share')+btn('tour-optimize','Reorder by distance')+'</div>'+days.map(day=>'<div class="section"><div class="section-h"><h2>Day '+day+'</h2>'+btn('tour-route','Route','data-day="'+day+'"')+'</div>'+stops.filter(s=>s.day===day).map((s,i)=>stopCard(s,i,t)).join('')+'</div>').join('')+(!stops.length?'<div class="card muted">Add a restaurant and the exact dish you want to try.</div>':'')+(stops.some(s=>s.rating)?'<div class="section"><h2>Top tastes</h2>'+stops.filter(s=>s.rating).sort((a,b)=>b.rating-a.rating).map(s=>'<p class="small">'+esc(s.dish||s.name)+' · '+s.rating+'/5</p>').join('')+'</div>':'')+'<details class="section"><summary>Tour settings</summary><div class="row wrap tour-toolbar">'+btn('tour-edit','Edit tour')+btn('tour-export','Save tour file')+btn('tour-delete','Delete tour','','danger')+'</div></details>';}
 v.scrollTop=scroll;
}
export const tourActions={
 'tour-new':(ctx,el)=>editTour(ctx,null,el.dataset.v||'pie'),
 'tour-open'(ctx,el){ctx.state.tourId=el.dataset.id;renderTours(ctx);$('#view-tours').scrollTop=0;},
 'tour-back'(ctx){ctx.state.tourId=null;renderTours(ctx);$('#view-tours').scrollTop=0;},
 'tour-edit':ctx=>editTour(ctx,selected(ctx)),
 'tour-add-stop':ctx=>editStop(ctx),
 'tour-edit-stop':(ctx,el)=>editStop(ctx,currentStop(ctx,el)),
 'tour-move'(ctx,el){const t=selected(ctx);if(t)save(ctx,moveStop(t,el.dataset.stop,Number(el.dataset.v)));},
 'tour-directions'(ctx,el){const s=currentStop(ctx,el);if(s)ctx.native.openExternal(stopDirections(s));},
 'tour-visit'(ctx,el){const s=currentStop(ctx,el);if(s){changeStop(ctx,s,{doneAt:s.doneAt?null:Date.now()});ctx.native.haptic('success');}},
 async 'tour-rate'(ctx,el){const s=currentStop(ctx,el);if(!s)return;const r=await dialog('<h2>Rate your taste</h2><label class="lbl" for="tour-rating">Dish rating</label>'+sel('tour-rating',[[0,'Not rated'],...Array.from({length:5},(_,i)=>[i+1,(i+1)+' stars'])],s.rating||0)+area('tour-notes','Memories and notes',s.notes),{actions:actions('Save rating',d=>({rating:Number(val(d,'tour-rating'))||null,notes:val(d,'tour-notes')}))});if(r)changeStop(ctx,s,r);},
 async 'tour-remove-stop'(ctx,el){const t=selected(ctx),s=currentStop(ctx,el);if(t&&s&&await confirmDialog('Remove stop?','This only removes it from this tour, not your saved map.','Remove','danger'))save(ctx,{...t,stops:t.stops.filter(x=>x.id!==s.id)});},
 async 'tour-optimize'(ctx){const t=selected(ctx);if(t&&await confirmDialog('Reorder by distance?','Uses straight-line distance, not live driving time. Keeps the first stop, day groups, visited stops and stops without coordinates in place.','Reorder')){save(ctx,optimizeTour(t));toast('Tour order updated');}},
 async 'tour-route'(ctx,el){const t=selected(ctx);if(!t)return;const urls=dayRoutes(t,Number(el.dataset.day));if(!urls.length){toast('All stops for this day are visited');return;}if(urls.length===1){ctx.native.openExternal(urls[0]);return;}const n=await dialog('<h2>Route sections</h2><p class="muted small">Open each section in order. Long routes are split for Google Maps.</p>'+urls.map((u,i)=>'<button class="btn block" data-pick="'+i+'">Section '+(i+1)+'</button>').join(''),{actions:[{label:'Close',value:null}]});if(n!==null)ctx.native.openExternal(urls[Number(n)]);},
 'tour-share'(ctx){const t=selected(ctx);if(t)ctx.native.share(tourShareText(t),t.name);},
 async 'tour-export'(ctx){const t=selected(ctx);if(!t)return;const r=await ctx.native.saveFile('snowfood-tour.json','application/json',exportTour(t));if(r?.ok)toast('Tour file saved. Send it to a friend.');else if(r?.error&&r.error!=='cancelled')toast(r.error);},
 async 'tour-import'(ctx){const r=await ctx.native.openFile('application/json');if(!r?.ok)return;try{const t=importTour(r.text);if(await confirmDialog('Import '+t.name+'?',t.stops.length+' stops. Adds a new tour without changing your map.','Import')){save(ctx,t);toast('Tour imported');}}catch(e){toast(e.message);}},
 async 'tour-delete'(ctx){const t=selected(ctx);if(t&&await confirmDialog('Delete tour?','Your restaurants and videos stay saved.','Delete','danger')){ctx.store.removeTour(t.id);ctx.state.tourId=null;renderTours(ctx);}},
 async 'tour-from-place'(ctx,el){const p=ctx.store.place(el.dataset.id);if(!p)return;const tours=ctx.store.db.tours;if(!tours.length){ctx.go('tours');await editTour(ctx);if(selected(ctx))await editStop(ctx,null,p);return;}const id=await dialog('<h2>Add to tour</h2>'+tours.map(t=>'<button class="btn block" data-pick="'+esc(t.id)+'">'+esc(t.name)+'</button>').join(''),{actions:[{label:'Cancel',value:null},{label:'New tour',value:'new'}]});if(!id)return;ctx.go('tours');if(id==='new'){ctx.state.tourId=null;await editTour(ctx);}else ctx.state.tourId=id;if(selected(ctx))await editStop(ctx,null,p);}
};
