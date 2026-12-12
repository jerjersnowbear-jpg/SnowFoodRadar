import {addCustomRef} from './custom-tours.js';
import {stopKey} from './tours.js';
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
