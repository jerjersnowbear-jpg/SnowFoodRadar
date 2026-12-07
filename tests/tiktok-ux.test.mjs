import test from 'node:test';
import assert from 'node:assert/strict';
import {tiktokAddressEvidence} from '../app/src/main/assets/www/js/engine/tiktok-evidence.js';
import {analyzeText} from '../app/src/main/assets/www/js/engine/extract.js';
import {sourceAddress} from '../app/src/main/assets/www/js/engine/match.js';
import {createStore} from '../app/src/main/assets/www/js/store.js';
import {createIngest} from '../app/src/main/assets/www/js/engine/ingest.js';
import {fetchPostMeta} from '../app/src/main/assets/www/js/engine/meta.js';
const stan="The best Philly Cheesesteak in Richmond, VA?! 👀 Stanley’s 📍 2601 Park Ave Richmond, VA 23220 #stanleysrva";
const jean="I love new food spots! Check out Jean’s kitchen & bakery 🧁 📍 32 Halifax St. Petersburg Virginia #foodie #petersburgva";
for(const [caption,name,street] of [[stan,'Stanley’s','2601 Park Ave'],[jean,'Jean’s kitchen & bakery','32 Halifax St']]){
 test('TikTok caption retains venue beside pin marker: '+name,()=>{
  const p=tiktokAddressEvidence({caption},analyzeText({caption}))[0];assert.equal(p.name,name);assert.ok(p.address.startsWith(street));assert.ok(p.city);
 });
}
test('numeric business name in tagged location is not a street number',()=>{
 const location='1949 WineHouse and More Wine Bar, 18 N Sycamore St, Petersburg, VA 23803, USA';
 const p=tiktokAddressEvidence({location},analyzeText({location}))[0];assert.equal(p.name,'1949 WineHouse and More Wine Bar');assert.match(p.address,/^18 N/);
});
function setup(precision='address-point'){
 let raw='',calls=0;
 const native={available:false,loadData:()=>raw,saveData:v=>{raw=v;return true},haptic(){},http:async()=>({ok:false,status:404}),releaseMedia(){}};
 const store=createStore(native);store.load();
 const geo={findRestaurant:async()=>[],resolveSourceAddress:async a=>{calls++;return {name:a.street,address:a.address,street:a.street,city:a.city,region:a.region,country:'US',lat:37.55,lng:-77.44,precision,addressProvider:'fixture'};}};
 const ingest=createIngest({store,geo,ai:{},native,userLoc:()=>null,hasAiKey:()=>false});
 return {store,ingest,calls:()=>calls};
}
async function seed(f,location){
 const s=f.store.addSource({platform:'tiktok',status:'review',location});
 await f.ingest.retry(s.id);
 for(let n=0;n<300&&f.ingest.busy;n++)await new Promise(r=>setTimeout(r,5));
 return f.store.source(s.id);
}
test('tagged TikTok automatically saves independently verified address point',async()=>{
 const f=setup(),s=await seed(f,'Buttery Baking House, 28 W Old St, Petersburg, VA 23803');
 assert.equal(s.status,'pinned');assert.equal(f.store.db.places.length,1);assert.equal(f.calls(),1);assert.equal(f.store.db.places[0].match.by,'tiktok-source-address');assert.ok(f.store.db.places[0].sourceIds.includes(s.id));
});
test('interpolated result is confirmed with one save, no repeated geocoding',async()=>{
 const f=setup('interpolated'),s=await seed(f,'Buttery Baking House, 28 W Old St, Petersburg, VA 23803');
 assert.equal(s.status,'review');assert.ok(s.review[0].resolvedAddress);
 const p=f.ingest.editReviewDetails(s.id,0,{name:s.review[0].want.name,address:s.review[0].want.address,allowIncomplete:true});
 assert.ok(p.place);assert.equal(f.calls(),1);assert.equal(p.place.match.precision,'interpolated');
});
test('full public caption supersedes shortened oEmbed text',async()=>{
 const http=async({url})=>({ok:true,body:url.includes('oembed')?JSON.stringify({title:'Great food'}):'<script>{"desc":'+JSON.stringify(stan)+'}</script>'});
 const m=await fetchPostMeta(http,'https://www.tiktok.com/@example/video/123456789','tiktok');assert.equal(m.caption,stan);
});
test('multiple pin markers never become one invented venue/address pair',()=>{
 const caption='Cafe One 📍 12 Main St, Richmond, VA 23220 Cafe Two 📍 14 Main St, Richmond, VA 23220';
 assert.deepEqual(tiktokAddressEvidence({caption},analyzeText({caption})),[]);
});

test('introductory food description is not part of restaurant name',()=>{
 const caption='Trying Half Smoke in Washington DC At Ben’s Chili Bowl\nAddress: 1213 U St NW, Washington, DC 20009';
 const p=tiktokAddressEvidence({caption},analyzeText({caption}))[0];
 assert.equal(p.name,'Ben’s Chili Bowl');
});

test('partial tagged address preserves street and ZIP without inventing city',()=>{
 const location='Kingston Kitchen, 3301 Donnell Dr, 20747';
 const p=tiktokAddressEvidence({location},analyzeText({location}))[0];
 assert.equal(p.name,'Kingston Kitchen');assert.equal(p.address,'3301 Donnell Dr, 20747');assert.equal(p.addressIncomplete,true);
});
test('partial TikTok address fills missing locality from unique matching business, one save',async()=>{
 let raw='',calls=0;
 const native={available:false,loadData:()=>raw,saveData:v=>{raw=v;return true},haptic(){},releaseMedia(){}};
 const store=createStore(native);store.load();
 const good={name:'Kingston Kitchen',address:'3301 Donnell Dr, District Heights, MD 20747',street:'3301 Donnell Dr',city:'District Heights',region:'MD',country:'US',lat:38.85,lng:-76.9,isFood:true,kind:'amenity:restaurant'};
 const geo={search:async()=>{calls++;return [{...good,address:'3303 Donnell Dr, District Heights, MD 20747',street:'3303 Donnell Dr'},good];},resolveSourceAddress:async()=>{throw Error('Do not require repeated geocoding');}};
 const ingest=createIngest({store,geo,ai:{},native,userLoc:()=>null,hasAiKey:()=>false});
 const s=store.addSource({platform:'tiktok',status:'review',location:'Kingston Kitchen, 3301 Donnell Dr, 20747'});
 await ingest.retry(s.id);
 for(let j=0;j<300&&ingest.busy;j++)await new Promise(r=>setTimeout(r,5));
 const review=s.review[0];assert.ok(review.resolvedAddress);assert.equal(review.want.address,good.address);
 assert.equal(store.db.places.length,0);
 const result=ingest.editReviewDetails(s.id,0,{name:review.want.name,address:review.want.address,allowIncomplete:true});
 assert.ok(result.place);assert.equal(result.place.address,good.address);assert.equal(calls,1);
});
test('complete explicit TikTok address avoids waiting for thumbnail download or AI',async()=>{
 let raw='';
 const native={available:true,loadData:()=>raw,saveData:v=>{raw=v;return true},haptic(){},releaseMedia(){},http:async()=>{throw Error('thumbnail should not block')}};
 const store=createStore(native);store.load();store.setSetting('useAi',true);
 const geo={resolveSourceAddress:async a=>({name:a.street,address:a.address,street:a.street,city:a.city,region:a.region,country:'US',lat:37.55,lng:-77.44,precision:'address-point',addressProvider:'fixture'})};
 const ingest=createIngest({store,geo,ai:{},native,userLoc:()=>null,hasAiKey:()=>true});
 const s=store.addSource({platform:'tiktok',status:'review',caption:stan,thumb:'https://example.invalid/cover.jpg'});
 await ingest.retry(s.id);
 for(let n=0;n<300&&ingest.busy;n++)await new Promise(r=>setTimeout(r,5));
 assert.equal(s.status,'pinned',s.error);assert.equal(store.db.places[0].name,'Stanley’s');
});
