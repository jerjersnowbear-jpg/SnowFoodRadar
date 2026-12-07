import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../app/src/main/assets/www/js/store.js';
import {createIngest} from '../app/src/main/assets/www/js/engine/ingest.js';
import {sourceAddress} from '../app/src/main/assets/www/js/engine/match.js';
const tag="Bub and Pop's, 1815 M St NW, District of Columbia, District of Columbia 20036-2503, USA";
const corrected='1815 M St NW, Washington, DC 20036';
test('full state name and repeated DC locality normalized',()=>assert.equal(sourceAddress(tag)?.address,corrected));
test('full state names normalized only in locality field',()=>assert.equal(sourceAddress('3325 Corridor Marketplace, Laurel, Maryland 20724')?.address,'3325 Corridor Marketplace, Laurel, MD 20724'));
function fixture(){
 let raw='',calls=[];
 const native={available:false,loadData:()=>raw,saveData:v=>{raw=v;return true},haptic(){},http:async()=>({ok:false,status:404}),releaseMedia(){}};
 const store=createStore(native);store.load();
 let response=null;
 const geo={findRestaurant:async()=>[],resolveSourceAddress:async a=>{calls.push(a.address);return response;}};
 const ingest=createIngest({store,geo,ai:{},native,userLoc:()=>null,hasAiKey:()=>false});
 const s=store.addSource({platform:'manual',status:'review',location:tag,review:[{want:{name:"Bub and Pop's",address:'1815 M St NW, District of Columbia, Di'},options:[{name:'wrong'}]}]});
 return {store,ingest,s,native,calls,respond:p=>response=p};
}
test('edit clears old suggestions, retains original post and persists corrected address',async()=>{
 const f=fixture();
 const r=f.ingest.editSourceAddress(f.s.id,0,corrected);
 assert.equal(r.want.address,corrected);assert.equal(r.userCorrected,true);assert.deepEqual(r.options,[]);
 assert.equal(f.s.location,tag);assert.equal(await f.ingest.resolveAcceptedAddress(f.s.id,0),null);
 assert.deepEqual(f.calls,[corrected]);
 const reload=createStore(f.native);reload.load();
 assert.equal(reload.source(f.s.id).review[0].want.address,corrected);
 assert.equal(reload.source(f.s.id).addressCorrections[0].address,corrected);
});
test('invalid edit leaves saved address unchanged',()=>{
 const f=fixture();assert.throws(()=>f.ingest.editSourceAddress(f.s.id,0,'1815 M St'),/complete street/);
 assert.equal(f.s.review[0].want.address,'1815 M St NW, District of Columbia, Di');
});
test('correction survives a full caption rescan',async()=>{
 const f=fixture();const edit='1817 M St NW, Washington, DC 20036';
 f.ingest.editSourceAddress(f.s.id,0,edit);
 await f.ingest.retry(f.s.id);
 for(let j=0;j<300&&f.ingest.busy;j++)await new Promise(r=>setTimeout(r,5));
 const reviews=f.store.source(f.s.id).review;
 assert.ok(reviews.some(r=>r.userCorrected&&r.want.address===edit));
 assert.ok(!reviews.some(r=>r.want.name==="Bub and Pop's"&&r.want.address===corrected));
});
test('corrected address resolves and keeps source provenance',async()=>{
 const f=fixture();
 f.ingest.editSourceAddress(f.s.id,0,corrected);
 f.respond({name:'address',address:corrected,street:'1815 M St NW',city:'Washington',region:'DC',country:'US',lat:38.9,lng:-77.04,addressProvider:'fixture',precision:'address-point'});
 const p=await f.ingest.resolveAcceptedAddress(f.s.id,0);
 assert.equal(p.address,corrected);assert.equal(p.match.by,'corrected-address');assert.ok(p.sourceIds.includes(f.s.id));assert.equal(f.s.status,'pinned');
});
