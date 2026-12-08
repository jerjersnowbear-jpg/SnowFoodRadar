// A confirmed destination is saved even if a coordinate provider fails.
export const isSavedReview=r=>!!(r?.savedDestination||r?.addressAccepted);
export function confirmationCount(sources){
 return sources.filter(s=>s.status==='review'&&(s.review||[]).some(r=>!isSavedReview(r))).length;
}
export function savedAddressEntries(sources){
 return sources.flatMap(s=>s.status==='review'?(s.review||[]).flatMap((r,index)=>isSavedReview(r)?[{source:s,review:r,index}]:[]):[]);
}
export function addressDirections(want){
 const destination=String(want?.address||[want?.name,want?.city,want?.region].filter(Boolean).join(', ')).trim();
 return destination?'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(destination):'';
}
