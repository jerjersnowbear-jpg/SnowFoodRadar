import test from 'node:test';
import assert from 'node:assert/strict';
import {createIngest} from '../app/src/main/assets/www/js/engine/ingest.js';
import {sourceAddress,exactSourceAddress} from '../app/src/main/assets/www/js/engine/match.js';

const address='28 W Old St, Petersburg, VA 23803';
// Synthetic test coordinates, never production restaurant coordinates.
const point={name:'Buttery Baking House',address,street:'28 W Old St',city:'Petersburg',region:'VA',country:'US',lat:37.2,lng:-77.4,precision:'address-point',addressProvider:'fixture',kind:'address',osm:''};
const review=(name,address,extra={})=>({want:{name,address,dishes:['Pie']},savedDestination:true,addressAccepted:true,...extra});
function setup(sources=[],places=[]){
  let calls=0,id=0;
  const db={sources,places};
  const store={db,settings:{autoPin:true},source:id=>db.sources.find(s=>s.id===id),place:id=>db.places.find(p=>p.id===id),
    updateSource(id,patch){Object.assign(this.source(id),patch)},
    addSource(data){const row={id:'s'+(++id),placeIds:[],review:[],...data};db.sources.push(row);return row},
    addPlace(data){const row={...data,id:'p'+(++id),sourceIds:[],dishes:[]};db.places.push(row);return row},
    link(pid,sid,dishes){const p=this.place(pid),s=this.source(sid);if(!p.sourceIds.includes(sid))p.sourceIds.push(sid);if(!s.placeIds.includes(pid))s.placeIds.push(pid);p.dishes.push(...dishes)},
    flush:()=>true};
  const geo={resolveSourceAddress:async()=>{calls++;return point},findRestaurant:async()=>[],search:async()=>[]};
  const ingest=createIngest({store,geo,ai:{},native:{haptic(){}},userLoc:()=>null,hasAiKey:()=>false});
  return {store,geo,ingest,calls:()=>calls};
}
test('Washington, DC does not become WA when ZIP omitted',()=>{
  const a=sourceAddress('845 Upshur St, WA, DC');
  assert.equal(a.city,'Washington');assert.equal(a.region,'DC');
});
test('ZIP optional only when not supplied by the source',()=>{
  assert.ok(exactSourceAddress(sourceAddress('28 W Old St, Petersburg, VA'),point));
  assert.ok(!exactSourceAddress(sourceAddress('28 W Old St, Petersburg, VA'),{...point,address:'28 W Old St, Petersburg, VA'}));
  assert.ok(!exactSourceAddress(sourceAddress(address),{...point,address:'28 W Old St, Petersburg, VA 99999'}));
});
test('saved backlog: dedupe within a post, recover two sources into one pin, retain existing data',async()=>{
  const old={id:'old',name:'Existing venue',lat:38,lng:-77,sourceIds:[],dishes:[],status:'want'};
  const sources=[
    {id:'a',status:'review',review:[review('Buttery Baking House',address),review('Buttery Baking House',address)],placeIds:[]},
    {id:'b',status:'review',review:[review('Buttery Baking House',address)],placeIds:[]},
    {id:'c',status:'review',review:[review('Unknown Pizza','')],placeIds:[]}
  ];
  const {store,ingest,calls}=setup(sources,[old]);
  assert.equal(await ingest.recoverSaved(),2);
  assert.deepEqual(sources.map(s=>s.status),['pinned','pinned','review']);
  assert.equal(store.db.places.length,2);
  assert.equal(store.db.places[0],old);
  assert.deepEqual(store.db.places[1].sourceIds,['a','b']);
  assert.equal(calls(),1);
  assert.ok(sources[2].review[0].recoveryNextAt>Date.now());
  assert.equal(await ingest.recoverSaved(),0);
});
test('different branches with same name remain separate',async()=>{
  const s={id:'a',status:'review',review:[review('Buttery Baking House',address),review('Buttery Baking House','999 Main St, Richmond, VA 23233')],placeIds:[]};
  const {ingest,store}=setup([s]);
  assert.equal(await ingest.recoverSaved(),1);
  assert.equal(s.review.length,1);
  assert.equal(s.review[0].want.address,'999 Main St, Richmond, VA 23233');
  assert.equal(store.db.places.length,1);
});
test('Google Maps with shared name and address but no selected coordinates resolves without asking again',async()=>{
  const {ingest,store}=setup();
  const result=await ingest.handleShare({text:'Buttery Baking House\n'+address+'\nhttps://www.google.com/maps/search/?api=1&query=Buttery+Baking+House'});
  assert.equal(result.ok,true);
  assert.equal(store.db.sources[0].status,'pinned');
  assert.equal(store.db.places.length,1);
});
test('never promote a viewport-only map link without address evidence',async()=>{
  const {ingest,store}=setup();
  const result=await ingest.handleShare({text:'Unknown Pizza\nhttps://www.google.com/maps/place/Unknown+Pizza/@37.2,-77.4,17z'});
  assert.equal(result.ok,false);
  assert.equal(store.db.places.length,0);
});
