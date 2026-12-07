import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../app/src/main/assets/www/js/store.js';
import {createIngest} from '../app/src/main/assets/www/js/engine/ingest.js';
import {parseMapShareText} from '../app/src/main/assets/www/js/engine/links.js';
const url='https://www.google.com/maps/place/Example+Cafe/@37.5,-77.4,15z/data=!3d37.55!4d-77.44';
const address='119 E Leigh St, Richmond, VA 23219';
function setup(){
 let raw='',released=[];
 const native={available:false,loadData:()=>raw,saveData:v=>{raw=v;return true},haptic(){},http:async()=>({ok:false}),releaseMedia:t=>released.push(t)};
 const store=createStore(native);store.load();
 const geo={search:async()=>[],reverse:async()=>null};
 const ingest=createIngest({store,geo,ai:{},native,userLoc:()=>null,hasAiKey:()=>false});
 return {store,ingest,released};
}
test('map link with shared image fixes original review instead of creating media entry',async()=>{
 const {store,ingest,released}=setup();const s=store.addSource({platform:'media',status:'review',review:[{want:{name:''},options:[]}]});
 ingest.setMapFixTarget({sourceId:s.id,reviewIndex:0});
 const r=await ingest.handleShare({subject:'Google Maps',text:'Example Cafe\n'+address+'\n'+url,media:[{token:'preview',mime:'image/jpeg'}]});
 assert.equal(r.kind,'map');assert.ok(r.reviewReady);assert.equal(r.sourceId,s.id);
 assert.equal(store.db.sources.length,1);assert.equal(s.review[0].want.name,'Example Cafe');assert.equal(s.review[0].want.address,address);assert.equal(s.review[0].mapDraft.precise,true);assert.deepEqual(released,['preview']);
 const result=ingest.editReviewDetails(s.id,0,{name:'Corrected Cafe',address});assert.equal(result.place.name,'Corrected Cafe');
});
test('standalone map plus image produces a map pin, not a blank screenshot review',async()=>{
 const {store,ingest}=setup();const r=await ingest.handleShare({text:'Example Cafe\n'+address+'\n'+url,media:[{token:'preview',mime:'image/png'}]});
 assert.equal(r.kind,'map');assert.ok(r.ok);assert.equal(store.db.sources[0].platform,'gmaps');assert.equal(store.db.places[0].name,'Example Cafe');
});
test('share subject and inline link do not override venue name',()=>{
 assert.deepEqual(parseMapShareText('Google Maps\nExample Cafe '+url+'\n'+address),{name:'Example Cafe',address});
});
test('address-only share text is not mistaken for a restaurant name',()=>assert.deepEqual(parseMapShareText(address+'\n'+url),{name:'',address}));
