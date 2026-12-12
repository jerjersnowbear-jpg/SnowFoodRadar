import {isGoogleMapsUrl,parseMapUrl} from './links.js';
import {validPoint,locationKey} from './tours.js';
import {geographicConflict} from './geography.js';
const clean=(v,n=300)=>typeof v==='string'?v.trim().slice(0,n):'';
function csvRows(raw){
 const rows=[];let row=[],cell='',quoted=false;
 for(let i=0;i<raw.length;i++){const c=raw[i];if(quoted){if(c==='"'&&raw[i+1]==='"'){cell+='"';i++;}else if(c==='"')quoted=false;else cell+=c;}else if(c==='"'&&!cell)quoted=true;else if(c===','){row.push(cell);cell='';}else if(c==='\r'||c==='\n'){if(c==='\r'&&raw[i+1]==='\n')i++;row.push(cell);rows.push(row);row=[];cell='';}else cell+=c;}
 if(quoted)throw Error('Incomplete quoted CSV field');if(cell||row.length)rows.push([...row,cell]);return rows;
}
function entry(name,address,notes,url,point){
 name=clean(name,200);address=clean(address);notes=clean(notes,4000);url=clean(url,2000);
 if(url){try{if(!/^https:\/\//i.test(url)||!isGoogleMapsUrl(url))url='';}catch{url='';}}
 let parsed=null;try{if(url)parsed=parseMapUrl(url);}catch{}
 name=name||clean(parsed?.name,200);if(!name)return null;
 let p=validPoint(point)&&!(point.lat===0&&point.lng===0)?point:parsed?.precise&&validPoint(parsed)?parsed:null;
 if(p&&geographicConflict({address},p))p=null;
 return {name,address,notes,url,lat:p?.lat??null,lng:p?.lng??null};
}
export function parseMapsExport(raw){
 if(typeof raw!=='string'||raw.length>8*1024*1024)throw Error('File too large (8 MB maximum)');
 raw=raw.replace(/^\uFEFF/,'').trim();let candidates=[];
 if(raw.startsWith('{')){
  let x;try{x=JSON.parse(raw);}catch{throw Error('Invalid JSON file');}
  if(x.type!=='FeatureCollection'||!Array.isArray(x.features))throw Error('Expected Google Maps Saved Places GeoJSON');
  candidates=x.features.slice(0,5000).map(f=>{const p=f?.properties||{},l=p.Location||p.location||{},g=f?.geometry;const c=g?.type==='Point'&&Array.isArray(g.coordinates)?{lng:g.coordinates[0],lat:g.coordinates[1]}:null;return entry(l['Business Name']||l.name||p.Title||p.name,l.Address||l.address||p.address,p.Note||p.note||p.Comment||p.comment,p['Google Maps URL']||p.google_maps_url,c);});
 }else{
  const rows=csvRows(raw);const i=rows.findIndex(r=>r.some(v=>v.trim().toLowerCase()==='title')&&r.some(v=>v.trim().toLowerCase()==='url'));
  if(i<0||i>5)throw Error('Expected Google Takeout CSV with Title and URL columns');
  const head=rows[i].map(v=>v.trim().toLowerCase()),get=(r,k)=>r[head.indexOf(k)]||'';
  candidates=rows.slice(i+1,i+5001).map(r=>r.length>head.length?null:entry(get(r,'title'),get(r,'address'),[get(r,'note'),get(r,'comment')].filter(Boolean).join('\n'),get(r,'url'),null));
 }
 const rows=candidates.filter(Boolean);if(!rows.length)throw Error('No importable saved places found');return {rows,skipped:candidates.length-rows.length,mapped:rows.filter(validPoint).length};
}
export function importMapsRows(store,rows,listName){
 const list=store.addList(clean(listName,40)||'Google Maps import','📍');let added=0,existing=0;
 for(const r of rows){
  const source= r.url&&store.sourceByKey('maps-import:'+r.url);
  const p=(source?.placeIds||[]).map(id=>store.place(id)).find(Boolean)|| (r.address&&store.db.places.find(p=>locationKey(p.name,p.address)===locationKey(r.name,r.address)));
  if(p){existing++;store.updatePlace(p.id,{lists:[...new Set([...(p.lists||[]),list.id])]});if(r.url&&!source){const s=store.addSource({url:r.url,originalUrl:r.url,key:'maps-import:'+r.url,platform:'gmaps',status:'pinned',sharedText:r.name});store.link(p.id,s.id,[]);}continue;}
  const spot=store.addPlace({name:r.name,address:r.address,notes:r.notes,lat:r.lat,lng:r.lng,status:'want',lists:[list.id],kind:'address',match:{by:validPoint(r)?'imported-pin':'address-pending',why:'User-selected Google Maps export; operating status not verified',sourceAddress:r.address}});
  if(r.url){const s=store.addSource({url:r.url,originalUrl:r.url,key:'maps-import:'+r.url,platform:'gmaps',status:'pinned',sharedText:r.name});store.link(spot.id,s.id,[]);}
  added++;
 }
 store.flush();return {added,existing,listId:list.id};
}
