import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../app/src/main/assets/www/js/store.js';
import {createIngest} from '../app/src/main/assets/www/js/engine/ingest.js';
const address='119 E Leigh St, Richmond, VA 23219';
const point={lat:37.55,lng:-77.44,address,street:'119 E Leigh St',city:'Richmond',region:'VA',country:'US',precision:'address-point',addressProvider:'fixture'};
function fixture(){
 let raw='',calls=[];
 const native={available:false,loadData:()=>raw,saveData:v=>{raw=v;return true},haptic(){},http:async()=>({ok:false,status:404}),releaseMedia(){}};
 const geo={findRestaurant:async()=>[],search:async()=>[],resolveSourceAddress:async a=>{calls.push(a.address);return {...point,address:a.address};}};
 const init=()=>{const store=createStore(native);store.load();return {store,ingest:createIngest({store,geo,ai:{},native,userLoc:()=>null,hasAiKey:()=>false})};};
 const f=init();const s=f.store.addSource({platform:'media',status:'review',review:[{want:{name:'',dishes:['Coffee']},options:[],why:'unreadable'}]});
 return {...f,s,init,calls};
}
test('unknown screenshot accepts manual name and full street address directly',async()=>{
 const f=fixture();f.ingest.editReviewDetails(f.s.id,0,{name:'Example Coffee',address});
 const p=await f.ingest.resolveAcceptedAddress(f.s.id,0);assert.equal(p.name,'Example Coffee');assert.equal(p.address,address);
 assert.deepEqual(f.calls,[address]);assert.ok(p.sourceIds.includes(f.s.id));assert.equal(f.s.status,'pinned');
});
test('map return survives recreation and permits renaming selected coordinates',async()=>{
 const f=fixture();assert.ok(f.ingest.setMapFixTarget({sourceId:f.s.id,reviewIndex:0}));
 const g=f.init();const r=await g.ingest.handleShare({text:'Example Cafe\n'+address+'\nhttps://www.google.com/maps/place/Example+Cafe/@37.5,-77.4,15z/data=!3d37.55!4d-77.44'});
 assert.ok(r.reviewReady);assert.equal(r.sourceId,f.s.id);assert.equal(g.store.db.places.length,0);
 const d=g.store.source(f.s.id).review[0].mapDraft;assert.equal(d.precise,true);
 const saved=g.ingest.editReviewDetails(f.s.id,0,{name:'Corrected Cafe',address:d.address});
 assert.equal(saved.place.name,'Corrected Cafe');assert.equal(saved.place.lat,37.55);assert.equal(g.store.db.sources.length,1);
});
test('viewport return cannot create a pin and corrected address gets geocoded instead',async()=>{
 const f=fixture();f.ingest.setMapFixTarget({sourceId:f.s.id,reviewIndex:0});
 const r=await f.ingest.handleShare({text:'Example Cafe\n'+address+'\nhttps://www.google.com/maps/place/Example+Cafe/@37.5,-77.4,15z'});
 assert.ok(r.reviewReady);assert.equal(f.s.review[0].mapDraft.precise,false);
 const saved=f.ingest.editReviewDetails(f.s.id,0,{name:'My Cafe',address});assert.ok(saved.review);assert.equal(f.store.db.places.length,0);
 assert.equal((await f.ingest.resolveAcceptedAddress(f.s.id,0)).name,'My Cafe');
});
test('changed address invalidates a previously selected coordinate',async()=>{
 const f=fixture();f.ingest.setMapFixTarget({sourceId:f.s.id,reviewIndex:0});
 await f.ingest.handleShare({text:'Example Cafe\n'+address+'\nhttps://www.google.com/maps/place/Example+Cafe/@37.5,-77.4,15z/data=!3d37.55!4d-77.44'});
 const saved=f.ingest.editReviewDetails(f.s.id,0,{name:'Example Cafe',address:'121 E Leigh St, Richmond, VA 23219'});
 assert.ok(saved.review);assert.equal(saved.review.mapDraft,null);assert.equal(f.store.db.places.length,0);
});
test('manual name and address survive unreadable media rescan',async()=>{
 const f=fixture();f.ingest.editReviewDetails(f.s.id,0,{name:'Example Coffee',address});
 await f.ingest.retry(f.s.id);for(let k=0;k<300&&f.ingest.busy;k++)await new Promise(r=>setTimeout(r,5));
 assert.equal(f.s.review[0].want.name,'Example Coffee');assert.equal(f.s.review[0].want.address,address);
});
