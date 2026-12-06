import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../app/src/main/assets/www/js/store.js';
import {createIngest} from '../app/src/main/assets/www/js/engine/ingest.js';
import {sourceAddress} from '../app/src/main/assets/www/js/engine/match.js';
const address='8036 Governor Ritchie Hwy #1C, Pasadena, MD 21122';
function setup(resolveSourceAddress=async()=>null){
 let raw='';
 const native={available:false,loadData:()=>raw,saveData:v=>{raw=v;return true},haptic(){},http:async()=>({ok:false,status:404}),releaseMedia(){}};
 const store=createStore(native);store.load();
 const geo={resolveSourceAddress,findRestaurant:async()=>[],findAddress:async()=>null};
 const ingest=createIngest({store,geo,ai:{},native,userLoc:()=>null,hasAiKey:()=>false});
 const s=store.addSource({platform:'manual',location:'Flame Japanese Hibachi, '+address,status:'review',review:[{want:{name:'Flame Japanese Hibachi',address,dishes:['Hibachi']},options:[],why:'No coordinates'}]});
 return {store,ingest,s,native};
}
test('accept source address without coordinates persists immediately, no fake pin',async()=>{
 const {store,ingest,s,native}=setup();
 assert.ok(ingest.acceptSourceAddress(s.id,0));assert.equal(await ingest.resolveAcceptedAddress(s.id,0),null);
 assert.equal(store.db.places.length,0);const reloaded=createStore(native);reloaded.load();
 assert.equal(reloaded.source(s.id).review[0].addressAccepted,true);assert.match(reloaded.source(s.id).review[0].want.address,/#1C/);
});
test('accepted source address becomes real pin only after exact geocoding',async()=>{
 const a=sourceAddress(address);
 const {store,ingest,s}=setup(async()=>({name:'street address',lat:39.1,lng:-76.5,address:a.address,city:a.city,region:a.region,country:'US',precision:'interpolated',addressProvider:'test'}));
 ingest.acceptSourceAddress(s.id,0);const p=await ingest.resolveAcceptedAddress(s.id,0);
 assert.ok(p);assert.equal(p.name,'Flame Japanese Hibachi');assert.equal(p.address,a.address);assert.equal(p.match.precision,'interpolated');assert.equal(store.source(s.id).status,'pinned');assert.equal(store.db.places.length,1);
 assert.equal(await ingest.resolveAcceptedAddress(s.id,0),null);
});
test('wrong geocoder address stays saved and never becomes a pin',async()=>{
 const {store,ingest,s}=setup(async()=>({lat:39.1,lng:-76.5,address:'8038 Governor Ritchie Hwy, Pasadena, MD 21122',city:'Pasadena',region:'MD',country:'US'}));
 ingest.acceptSourceAddress(s.id,0);assert.equal(await ingest.resolveAcceptedAddress(s.id,0),null);assert.equal(store.db.places.length,0);assert.ok(s.review[0].addressAccepted);
});
test('address acceptance persists across JSON reprocessing',async()=>{
 const {store,ingest,s}=setup();
 ingest.acceptSourceAddress(s.id,0);await ingest.retry(s.id);
 for(let j=0;j<300&&ingest.busy;j++)await new Promise(r=>setTimeout(r,5));
 assert.equal(store.source(s.id).status,'review');assert.ok(store.source(s.id).review.some(r=>r.addressAccepted));assert.equal(store.db.places.length,0);
});
