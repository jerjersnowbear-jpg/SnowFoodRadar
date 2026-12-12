import {addCustomRef,combinedRefs} from './custom-tours.js';
import {stopKey,locationKey} from './tours.js';
export function exportTour(t){
 if(t.stops.some(s=>s.personalId))throw Error('This tour contains personal saved places. Share text instead; portable catalog files cannot include private map references.');
 const refs=t.stops.map(s=>stopKey(s.originalTour||t.id,s.originalNumber||s.number));
 return JSON.stringify({format:'snowfood-tour',version:1,title:String(t.title).slice(0,80),refs},null,2);
}
export function importTour(raw,refs,id){
 if(typeof raw!=='string'||raw.length>50000)throw Error('Invalid or oversized tour file');
 let x;try{x=JSON.parse(raw);}catch{throw Error('This is not a SnowFood tour file');}
 if(!x||x.format!=='snowfood-tour'||x.version!==1||typeof x.title!=='string'||!x.title.trim()||!Array.isArray(x.refs)||!x.refs.length||x.refs.length>100)throw Error('Invalid tour file');
 if(!/^custom-[a-z0-9]{1,40}$/.test(id))throw Error('Invalid local tour ID');
 let t={id,title:x.title.trim().slice(0,80),refs:[]};
 let unknown=0,duplicates=0;
 for(const k of x.refs){if(typeof k!=='string'||!/^T\d{3}:\d{1,2}$/.test(k)||!refs.has(k)){unknown++;continue;}const next=addCustomRef(t,k,refs);if(next===t)duplicates++;t=next;}
 if(!t.refs.length)throw Error('No recognized catalog stops; update the app and retry');
 return {tour:t,unknown,duplicates};
}

// Version 2 intentionally shares no device-local IDs, pins, personal notes,
// source videos, ratings, location history, or private account information.
const safe=(v,n)=>typeof v==='string'?v.trim().slice(0,n):'';
export function exportMixedTour(t){
 if(!t.stops.some(s=>s.personalId))return exportTour(t);
 const stops=t.stops.map(s=>s.personalId?{type:'place',name:safe(s.name,200),address:safe(s.address,300),dish:safe(s.dish,200)}:{type:'catalog',ref:stopKey(s.originalTour||t.id,s.originalNumber||s.number)});
 return JSON.stringify({format:'snowfood-tour',version:2,title:safe(t.title,80),stops},null,2);
}
export function previewTourImport(raw,refs,id){
 if(typeof raw!=='string'||raw.length>150000)throw Error('Invalid or oversized tour file');
 let x;try{x=JSON.parse(raw);}catch{throw Error('This is not a SnowFood tour file');}
 if(x?.version===1){const r=importTour(raw,refs,id);return {...r,entries:r.tour.refs.map(ref=>({type:'catalog',ref})),personalCount:0};}
 if(x?.format!=='snowfood-tour'||x.version!==2||!safe(x.title,80)||!Array.isArray(x.stops)||!x.stops.length||x.stops.length>100||!/^custom-[a-z0-9]{1,40}$/.test(id))throw Error('Invalid tour file');
 const entries=[],seen=new Set();let unknown=0,duplicates=0,personalCount=0;
 for(const s of x.stops){
  let e,k;
  if(s?.type==='catalog'&&typeof s.ref==='string'&&/^T\d{3}:\d{1,2}$/.test(s.ref)&&refs.has(s.ref)){const p=refs.get(s.ref).stop;k=locationKey(p.name,p.address);e={type:'catalog',ref:s.ref};}
  else if(s?.type==='place'&&safe(s.name,200)&&safe(s.address,300)){e={type:'place',name:safe(s.name,200),address:safe(s.address,300),dish:safe(s.dish,200)};k=locationKey(e.name,e.address);}
  else{unknown++;continue;}
  if(seen.has(k)){duplicates++;continue;}seen.add(k);entries.push(e);if(e.type==='place')personalCount++;
 }
 if(!entries.length)throw Error('No recognized stops');
 return {tour:{id,title:safe(x.title,80),refs:[]},entries,personalCount,unknown,duplicates};
}
export function applyTourImport(preview,store,refs){
 let t={...preview.tour,refs:[]},added=0;
 for(const e of preview.entries){
  if(e.type==='catalog'){t=addCustomRef(t,e.ref,refs);continue;}
  const key=locationKey(e.name,e.address);
  let p=store.db.places.find(p=>!p.sample&&locationKey(p.name,p.address)===key);
  if(!p){p=store.addPlace({name:e.name,address:e.address,lat:null,lng:null,kind:'address',status:'want',dishes:e.dish?[{name:e.dish,tried:false,sourceIds:[]}]:[],match:{by:'address-pending',why:'Shared tour address; coordinates and operating status not verified',sourceAddress:e.address}});added++;}
  t=addCustomRef(t,'P:'+p.id,combinedRefs(refs,store.db.places));
 }
 return {tour:t,added};
}
