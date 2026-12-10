// Offline food-tour itineraries. Stops are snapshots, independent of map IDs.
export const TOUR_TYPES=[['pie','🥧','Pie'],['sandwich','🥪','Sandwich'],['cake','🍰','Cake'],['pizza','🍕','Pizza'],['hotdog','🌭','Hot dog'],['donut','🍩','Donut'],['bbq','🍖','BBQ'],['burger','🍔','Burger'],['coffee','☕','Coffee'],['icecream','🍦','Ice cream'],['taco','🌮','Taco'],['custom','🍴','Custom']];
const str=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
const number=(v,min,max,fallback)=>typeof v==='number'&&Number.isInteger(v)&&v>=min&&v<=max?v:fallback;
const date=v=>typeof v==='number'&&Number.isFinite(v)&&v>0?v:null;
export const tourId=()=>globalThis.crypto?.randomUUID?.()||Date.now().toString(36)+'-'+Math.random().toString(36).slice(2);
export function hasPoint(p){return Number.isFinite(p?.lat)&&Number.isFinite(p?.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180&&!(p.lat===0&&p.lng===0);}
export function normalizeStop(s={}){
 const point=hasPoint(s);
 return {id:str(s.id,100)||tourId(),name:str(s.name,160),address:str(s.address,500),dish:str(s.dish,160),day:number(s.day,1,30,1),lat:point?s.lat:null,lng:point?s.lng:null,doneAt:date(s.doneAt),rating:number(s.rating,1,5,null),notes:str(s.notes,2000)};
}
export function normalizeTour(t={}){
 const seen=new Set();
 const stops=(Array.isArray(t.stops)?t.stops:[]).slice(0,200).filter(s=>s&&typeof s==='object').map(normalizeStop).filter(s=>s.name).map(s=>{if(seen.has(s.id))s.id=tourId();seen.add(s.id);return s;});
 return {id:str(t.id,100)||tourId(),name:str(t.name,100)||'Food tour',type:TOUR_TYPES.some(x=>x[0]===t.type)?t.type:'custom',description:str(t.description,2000),author:str(t.author,100),createdAt:date(t.createdAt)||Date.now(),updatedAt:date(t.updatedAt)||Date.now(),stops};
}
export function normalizeTours(ts){
 const seen=new Set();return (Array.isArray(ts)?ts:[]).slice(0,500).filter(t=>t&&typeof t==='object').map(normalizeTour).filter(t=>{if(seen.has(t.id))return false;seen.add(t.id);return true;});
}
export function progress(t){const done=t.stops.filter(s=>s.doneAt).length;return {done,total:t.stops.length,percent:t.stops.length?Math.round(done/t.stops.length*100):0};}
export function orderedStops(t){return [...t.stops].sort((a,b)=>a.day-b.day);}
export function moveStop(t,id,delta){
 const stops=[...t.stops],i=stops.findIndex(s=>s.id===id);if(i<0)return t;
 const same=stops.map((s,i)=>({s,i})).filter(x=>x.s.day===stops[i].day);
 const n=same.findIndex(x=>x.i===i)+delta;
 if(n<0||n>=same.length)return t;const j=same[n].i;[stops[i],stops[j]]=[stops[j],stops[i]];return {...t,stops};
}
function dist(a,b){const r=Math.PI/180, x=(b.lat-a.lat)*r,y=(b.lng-a.lng)*r;const h=Math.sin(x/2)**2+Math.cos(a.lat*r)*Math.cos(b.lat*r)*Math.sin(y/2)**2;return 6371*2*Math.asin(Math.sqrt(Math.min(1,h)));}
export function optimizeTour(t){
 // Nearest-neighbor geographic ordering, not live road travel times.
 // Keep first stop and completed/unlocated stops fixed. Never move across days.
 const stops=[...t.stops];
 for(const day of new Set(stops.map(s=>s.day))){
  const slots=stops.map((s,i)=>({s,i})).filter(x=>x.s.day===day);
  if(slots.length<3)continue;
  let prev=slots[0].s;
  const runs=[];
  let run=[];
  for(const slot of slots.slice(1)){if(!hasPoint(slot.s)||slot.s.doneAt){if(run.length)runs.push({run,prev});run=[];prev=slot.s;}else run.push(slot);}
  if(run.length)runs.push({run,prev});
  for(const x of runs){if(!hasPoint(x.prev))continue;let anchor=x.prev;const left=x.run.map(v=>v.s);
   for(const slot of x.run){left.sort((a,b)=>dist(anchor,a)-dist(anchor,b));anchor=left.shift();stops[slot.i]=anchor;}
  }
 }
 return {...t,stops};
}
export function stopDestination(s){return s.address|| (hasPoint(s)?s.lat+','+s.lng:s.name);}
export function stopDirections(s){return 'https://www.google.com/maps/dir/?api=1&destination='+encodeURIComponent(stopDestination(s));}
export function dayRoutes(t,day){
 const s=orderedStops(t).filter(s=>s.day===day&&!s.doneAt);
 if(!s.length)return [];
 if(s.length===1)return [stopDirections(s[0])];
 const urls=[];
 for(let i=0;i<s.length-1;i+=3){const group=s.slice(i,i+4),q=new URLSearchParams({api:'1',origin:stopDestination(group[0]),destination:stopDestination(group.at(-1)),travelmode:'driving'});if(group.length>2)q.set('waypoints',group.slice(1,-1).map(stopDestination).join('|'));urls.push('https://www.google.com/maps/dir/?'+q);}
 return urls;
}
export function tourShareText(t){
 return [t.name,t.author?'Curated by '+t.author:'',t.description,...orderedStops(t).map((s,i)=>'Day '+s.day+' · Stop '+(i+1)+': '+s.name+(s.dish?' | Try: '+s.dish:'')+(s.address?'\n'+s.address:'')+'\n'+stopDirections(s))].filter(Boolean).join('\n\n');
}
export function exportTour(t){
 const copy=normalizeTour(t);
 return JSON.stringify({format:'snowfood-tour',version:1,tour:{...copy,stops:copy.stops.map(({notes,doneAt,rating,...s})=>({...s,notes:'',doneAt:null,rating:null}))}},null,2);
}
export function importTour(raw){
 if(typeof raw!=='string'||raw.length>500000)throw Error('Tour file is too large');
 const j=JSON.parse(raw);
 if(j?.format!=='snowfood-tour'||j.version!==1||!j.tour||typeof j.tour.name!=='string'||!j.tour.name.trim()||!Array.isArray(j.tour.stops)||j.tour.stops.length>200)throw Error('Not a supported SnowFood tour file');
 if(j.tour.stops.some(s=>!s||typeof s.name!=='string'||!s.name.trim()))throw Error('Tour contains an invalid stop');
 const t=normalizeTour(j.tour);return {...t,id:tourId(),createdAt:Date.now(),updatedAt:Date.now(),stops:t.stops.map(s=>({...s,id:tourId(),doneAt:null,rating:null,notes:''}))};
}
