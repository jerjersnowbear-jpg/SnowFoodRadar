// Signature visuals are local, data-driven, and never manufacture restaurant facts.
import {esc, safeImg, icon} from './dom.js';
import {cuisineById} from '../data/food.js';
import {fmtDist} from './spatial.js';
const paths={
 pizza:'M5 3c6-2 10-1 14 3L9 21 5 3zM6 7c4-1 7 0 10 2M10 11h.1M12 15h.1',
 burgers:'M3 10c0-5 4-7 9-7s9 2 9 7H3zM3 14h18M4 17h16c0 3-2 4-4 4H8c-2 0-4-1-4-4zM8 7h.1M12 6h.1M16 7h.1',
 mexican:'M2 17c0-8 5-12 10-12s10 4 10 12H2zM4 13l4-2 4 2 4-2 4 2',
 noodles:'M3 12h18c-1 6-4 9-9 9s-8-3-9-9zM8 9l13-6M11 9l11-3M7 9c-3-3 3-4 0-7',
 seafood:'M3 12c4-6 9-7 14-2l4-4v12l-4-4c-5 5-10 4-14-2zM7 11h.1',
 sushi:'M4 7c0-2 16-2 16 0v10c0 4-16 4-16 0zM4 7c0 4 16 4 16 0M10 7h4',
 bbq:'M4 9c0 7 3 9 8 9s8-2 8-9H4zM9 18l-2 4M15 18l2 4M8 6c-2-2 2-3 0-5M14 6c-2-2 2-3 0-5',
 bakery:'M3 13c0-6 5-9 9-9s9 3 9 9l-3 5H6l-3-5zM7 6l3 5M12 4l2 6M17 6l2 5',
 coffee:'M3 6h14v8c0 5-14 5-14 0V6zM17 7h2c4 0 4 6-2 6M2 21h18M7 3h.1M12 3h.1',
 chicken:'M5 5c3-3 8-3 11 0s3 7 0 10l-4 3-2-2-4 4c-2 2-5-1-3-3l4-4-2-2c-2-2-2-4 0-6z',
 default:'M5 3v7c0 4 6 4 6 0V3M8 3v18M17 3c-4 4-4 9 0 9h2V3M19 12v9'
};
export function cuisineIcon(id){const k=({sandwiches:'burgers',chinese:'noodles',japanese:'sushi',korean:'bbq',thai:'noodles',dessert:'bakery',cafe:'coffee'})[id]||id;return '<svg class="food-glyph" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linecap="round" stroke-linejoin="round"><path d="'+(paths[k]||paths.default)+'"/></svg>';}
export const brandMark=()=>'<svg class="signature-mark" viewBox="0 0 48 48" aria-hidden="true"><circle cx="24" cy="24" r="21" fill="none" stroke="currentColor" opacity=".25" stroke-width="1.5"/><circle cx="24" cy="24" r="15" fill="none" stroke="currentColor" opacity=".35" stroke-width="1.5"/><path d="M24 8v16l14-8" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M24 11c-7 0-12 5-12 12 0 8 12 19 12 19s12-11 12-19c0-7-5-12-12-12z" fill="currentColor"/><path d="M19 17v6c0 3 5 3 5 0v-6m-2.5 0v13m7-13c-3 3-3 7 0 7v6" fill="none" stroke="var(--primary-ink)" stroke-width="1.8" stroke-linecap="round"/></svg>';
export function coverFor(ctx,p){return (p.sourceIds||[]).map(id=>safeImg(ctx.store.source(id)?.thumb)).find(Boolean)||'';}
export function coverMarkup(ctx,p,cls=''){
 const src=coverFor(ctx,p);
 return '<div class="signature-cover '+esc(cls)+'">'+
 (src?'<img class="signature-photo" loading="lazy" alt="" src="'+esc(src)+'">':'')+
 '<div class="cover-fallback" aria-hidden="true">'+cuisineIcon(p.cuisine)+'</div>'+
 '</div>';
}
export function placeCard(ctx,p,compact=false){
 const meta=[cuisineById(p.cuisine)?.label||p.cuisineText,p.city].filter(Boolean).join(' · ');
 const d=ctx.distanceTo?.(p);
 return '<button class="signature-place '+(compact?'compact':'')+'" data-act="open-place" data-id="'+esc(p.id)+'">'+
 coverMarkup(ctx,p)+
 '<div class="signature-place-info"><strong>'+esc(p.name)+'</strong><span class="small muted">'+esc(meta||'Saved place')+'</span>'+
 (p.dishes?.[0]?'<span class="signature-dish">'+esc(p.dishes[0].name)+'</span>':'')+
 '<span class="signature-card-foot"><span>'+icon(p.status==='been'?'check':'bookmark')+' '+(p.status==='been'?'Visited':'Want to go')+'</span>'+(d!=null?'<span>'+esc(fmtDist(d,ctx.store.settings.units))+'</span>':'')+'</span></div></button>';
}
export function collectionFilter(places,query){
 const tokens=String(query||'').trim().toLowerCase().split(/\s+/).filter(Boolean);
 return places.filter(p=>{const hay=[p.name,p.city,p.address,cuisineById(p.cuisine)?.label,p.cuisineText,...(p.dishes||[]).map(d=>d.name)].join(' ').toLowerCase();return tokens.every(t=>hay.includes(t));});
}
export function platformGlyph(platform){
 return icon(({tiktok:'play',instagram:'photo',facebook:'share',youtube:'play',gmaps:'map',applemaps:'map',media:'photo',manual:'edit'})[platform]||'share');
}
export function collectionMarkup(ctx,places,layout='gallery'){
 if(!places.length)return '<div class="signature-empty">'+brandMark()+'<h3>Your next favorite starts here</h3><p class="muted">Share a food video to start your collection.</p></div>';
 return '<div class="signature-collection '+(layout==='list'?'list':'gallery')+'">'+places.map(p=>placeCard(ctx,p,layout==='list')).join('')+'</div>';
}
export function mapPreviewMarkup(ctx,places){
 return places.slice(0,30).map(p=>placeCard(ctx,p,true)).join('');
}
export function collectionCover(ctx,list,places){
 const hits=places.filter(p=>p.lists?.includes(list.id));
 return '<button class="signature-list-cover" data-act="show-list" data-v="'+esc(list.id)+'">'+
 (hits[0]?coverMarkup(ctx,hits[0]):'<div class="signature-cover"><div class="cover-fallback">'+esc(list.emoji)+'</div></div>')+
 '<strong>'+esc(list.name)+'</strong><span class="muted small">'+hits.length+' '+(hits.length===1?'place':'places')+'</span></button>';
}
// Gestures disclose a real button, never silently save an inferred address.
export function swipeIntent(dx,dy){return dx < -70 && Math.abs(dx)>Math.abs(dy)*1.6;}
export function wireSignature(){
 document.addEventListener('error',e=>{if(e.target?.matches?.('img.signature-photo'))e.target.classList.add('image-failed');},true);
 document.addEventListener('load',e=>{if(e.target?.matches?.('img.signature-photo'))e.target.classList.add('image-ready');},true);
 let start=null;
 document.addEventListener('touchstart',e=>{const card=e.target.closest('.swipe-review');if(card&&e.touches.length===1)start={card,x:e.touches[0].clientX,y:e.touches[0].clientY};else start=null;},{passive:true});
 document.addEventListener('touchend',e=>{if(!start)return;const t=e.changedTouches[0],s=start;start=null;if(t&&swipeIntent(t.clientX-s.x,t.clientY-s.y)){s.card.classList.add('swipe-revealed');(s.card.querySelector('[data-act="quick-save-review"]')||s.card.querySelector('[data-act="open-review"]'))?.focus({preventScroll:true});}},{passive:true});
 document.addEventListener('touchcancel',()=>{start=null;},{passive:true});
}
