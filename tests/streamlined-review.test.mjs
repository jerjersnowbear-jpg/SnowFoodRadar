import test from 'node:test';
import assert from 'node:assert/strict';
import {html} from '../app/src/main/assets/www/js/ui/screens/review.js';
import {createIngest} from '../app/src/main/assets/www/js/engine/ingest.js';
import {createStore} from '../app/src/main/assets/www/js/store.js';
const address='404B N Sycamore St, Petersburg, VA 23803';
function fixture(){
 let raw='';
 const native={available:false,loadData:()=>raw,saveData:v=>{raw=v;return true},haptic(){}};
 const store=createStore(native);store.load();
 const ingest=createIngest({store,native,geo:{resolveSourceAddress:async()=>null},ai:{},userLoc:()=>null,hasAiKey:()=>false});
 const s=store.addSource({platform:'tiktok',status:'review',review:[{want:{name:'Old Towne Perks',address},options:[],lookupDiagnostics:[{provider:'Photon',status:'no exact address'}]}]});
 return {native,store,ingest,s};
}
test('review shows one primary action, hides recovery controls',()=>{
 const f=fixture(),h=html({store:f.store,state:{}},f.s,0);
 const [primary,advanced]=h.split('<details id="review-help"');
 assert.equal((primary.match(/<button /g)||[]).length,1);
 assert.match(primary,/Save place/);assert.match(primary,/Old Towne Perks/);
 assert.doesNotMatch(primary,/Photon|coordinates|lookup results|Recheck|Google Maps/i);
 assert.match(advanced,/^\s+style=/);assert.match(advanced,/Paste coordinates/);
});
test('incomplete destination persists without invented coordinates',()=>{
 const f=fixture();const result=f.ingest.editReviewDetails(f.s.id,0,{name:'Old Towne Perks',address:'Petersburg, VA',allowIncomplete:true});
 assert.ok(result.review.savedDestination);assert.equal(result.review.addressAccepted,false);
 assert.equal(f.store.db.places.length,0);const reload=createStore(f.native);reload.load();
 assert.equal(reload.source(f.s.id).review[0].want.address,'Petersburg, VA');
});
test('save with exact address survives provider failure',async()=>{
 const f=fixture();f.ingest.editReviewDetails(f.s.id,0,{name:'Old Towne Perks',address,allowIncomplete:true});
 assert.equal(await f.ingest.resolveAcceptedAddress(f.s.id,0),null);
 assert.equal(f.s.review[0].savedDestination,true);assert.equal(f.store.db.places.length,0);
 assert.match(html({store:f.store,state:{}},f.s,0),/Save changes/);
});
test('expanded recovery preserves draft and escapes text',()=>{
 const f=fixture();const h=html({store:f.store,state:{}},f.s,0,[],{name:'New <Cafe>',address:'Partial & address',expanded:true});
 assert.match(h,/New &lt;Cafe&gt;/);assert.match(h,/Partial &amp; address/);assert.match(h,/id="review-help" open/);
});

test('original video is directly accessible without expanding recovery options',()=>{
 const f=fixture();const url='https://www.tiktok.com/@creator/video/123456789';
 const h=html({store:f.store,state:{}},{...f.s,url},0);
 const [primary]=h.split('<details id="review-help"');
 assert.equal((primary.match(/<button /g)||[]).length,2);
 assert.equal((primary.match(/class="btn primary block"/g)||[]).length,1);
 assert.match(primary,/data-act="open-url" data-url="https:\/\/www\.tiktok\.com\/@creator\/video\/123456789"/);
 assert.match(primary,/Watch it again/);
 assert.match(primary,/Save place/);
});
test('map links and screenshots without video links do not display video playback',()=>{
 const f=fixture();
 for(const s of [{...f.s,platform:'gmaps',url:'https://maps.google.com/'},{...f.s,platform:'media',url:''},{...f.s,url:'javascript:alert(1)'}]){
  assert.doesNotMatch(html({store:f.store,state:{}},s,0),/Watch it again/);
 }
});

test('genuinely ambiguous TikTok branches show as simple choices before More options',()=>{
 const f=fixture(),s={...f.s,review:[{want:{name:"Joe's Pizza",address:''},options:[
 {name:"Joe's Pizza",address:'123 Main St, New York, NY 10001',isFood:true,score:.9,kind:'amenity:restaurant',reasons:[]},
 {name:"Joe's Pizza",address:'456 Main St, New York, NY 10001',isFood:true,score:.9,kind:'amenity:restaurant',reasons:[]}
 ]}]};
 const h=html({store:f.store,state:{}},s,0);const [primary]=h.split('<details id="review-help"');
 assert.match(primary,/Which location/);assert.match(primary,/123 Main St/);assert.match(primary,/456 Main St/);
 assert.equal((primary.match(/data-act="choose-option"/g)||[]).length,2);
});
