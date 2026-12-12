import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createStore} from '../app/src/main/assets/www/js/store.js';
import {filterTours,tourDirections,stopKey,safeEvidence,saveTourStop,locateTourPlace} from '../app/src/main/assets/www/js/engine/tours.js';
const root=new URL('../app/src/main/assets/www/data/tours/',import.meta.url);
const read=f=>JSON.parse(readFileSync(new URL(f,root),'utf8'));
const index=[...read('index-1.json'),...read('index-2.json')];
const tours=[...new Set(index.map(t=>t.file))].flatMap(read);
test('catalog contains all 200 original tours and 6000 ordered stops with evidence',()=>{
  assert.equal(index.length,200);assert.equal(tours.length,200);
  assert.equal(new Set(tours.map(t=>t.id)).size,200);
  for(const t of tours){assert.equal(t.stops.length,30);assert.deepEqual(t.stops.map(s=>s.number),Array.from({length:30},(_,i)=>i+1));assert.ok(t.stops.every(s=>s.name&&s.address&&s.dish&&s.checked&&s.status&&s.operating));}
  const all=tours.flatMap(t=>t.stops);assert.equal(all.length,6000);
  assert.equal(new Set(all.map(s=>s.address)).size,5238);assert.equal(new Set(all.map(s=>s.dish)).size,4640);
  assert.equal(tours[0].title,'East Coast Pie Tour');assert.equal(tours[199].title,'American Brunch Specialties');
});
test('catalog filtering, directions, and safe source links',()=>{
  assert.ok(filterTours(index,'pie','ME').some(t=>t.id==='T001'));
  assert.equal(stopKey('T001',1),'T001:1');
  assert.match(tourDirections(tours[0].stops[0]),/destination=/);
  assert.equal(safeEvidence('javascript:alert(1)'),'');
});
test('a stop saves without confirmation, deduplicates, and maps when lookup succeeds',async()=>{
  const store=createStore({loadData:()=>'',saveData:()=>true});store.load();
  const t=tours[0],s=t.stops[0],p=saveTourStop(store,t,s);
  assert.equal(p.address,s.address);assert.equal(p.lat,null);assert.equal(p.tourRefs[0].operating,s.operating);
  assert.equal(saveTourStop(store,t,s).id,p.id);assert.equal(store.db.places.length,1);
  await locateTourPlace(store,{findAddress:async()=>{throw Error('offline')}},p);assert.equal(p.lat,null);
  await locateTourPlace(store,{findAddress:async()=>({lat:44.1,lng:-69.3})},p);assert.equal(store.place(p.id).lat,44.1);store.flush();
});
