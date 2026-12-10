import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceAddress,exactSourceAddress} from '../app/src/main/assets/www/js/engine/match.js';
import {createGeo} from '../app/src/main/assets/www/js/engine/geo.js';
import {createStore} from '../app/src/main/assets/www/js/store.js';
import {createIngest} from '../app/src/main/assets/www/js/engine/ingest.js';
import {analyzeText} from '../app/src/main/assets/www/js/engine/extract.js';
const prime='Prime Grill Restaurant, 9836 Mallard Dr, Laurel, MD 20708, USA';
const bbq="Hal & Al's BBQ Restaurant, 4238 Wilson Blvd Ste 104, Ballston Quarter Mall Level C, Arlington, VA, 22203, United States";
const fixture=(a,coords)=>({geometry:{coordinates:coords},properties:{name:a.street,osm_key:'place',osm_value:'house',housenumber:a.street.split(' ')[0],street:a.street.split(' ').slice(1).join(' '),city:a.city,state:a.region,postcode:a.zip,countrycode:'US'}});
const reply=features=>({ok:true,body:JSON.stringify({features})});
// Coordinates in these fixtures are synthetic test values, not live verified pins.
test('Prime Grill source location parses complete address',()=>{const a=sourceAddress(prime);assert.equal(a.query,'9836 Mallard Dr, Laurel, MD 20708');assert.equal(analyzeText({location:prime}).places[0].address,a.address);});
test('Hal and Al mall/suite tag keeps suite but strips mall label from geocoding query',()=>{const a=sourceAddress(bbq);assert.equal(a.query,'4238 Wilson Blvd, Arlington, VA 22203');assert.match(a.address,/Ste 104/);assert.equal(analyzeText({location:bbq}).places[0].address,a.address);});
test('wrong ZIP, state, street or city rejected',()=>{const a=sourceAddress(prime);const p={lat:39.09,lng:-76.84,city:'Laurel',region:'MD',country:'US',street:'9836 Mallard Drive',address:a.query};assert.equal(exactSourceAddress(a,p),true);for(const changed of [{city:'Hyattsville'},{region:'VA'},{street:'9836 Main Dr'},{address:'9836 Mallard Dr, Laurel, MD 20707'}])assert.equal(exactSourceAddress(a,{...p,...changed}),false);});
test('Census fallback returns labeled interpolated street result, not business proof',async()=>{const a=sourceAddress(bbq);const geo=createGeo({settings:()=>({photonUrl:'https://photon.test'}),spacingMs:0,http:async({url})=>url.startsWith('https://geocoding.geo.census.gov/')?{ok:true,body:JSON.stringify({result:{addressMatches:[{matchedAddress:'4238 WILSON BLVD, ARLINGTON, VA, 22203',coordinates:{x:-77.1,y:38.88},addressComponents:{city:'ARLINGTON',state:'VA'}}]}})}:reply([])});const p=await geo.resolveSourceAddress(a);assert.equal(p.precision,'interpolated');assert.equal(p.isFood,false);assert.match(p.address,/Ste 104/);});
test('address-only geocoding does not run when search is disabled',async()=>{const geo=createGeo({settings:()=>({placeSearch:'off'}),http:async()=>{throw Error('network should not be called')}});assert.equal(await geo.resolveSourceAddress(sourceAddress(prime)),null);});
for(const tag of [prime,bbq]){
test('source address fallback offers correct address instead of unrelated restaurant: '+tag.split(',')[0],async()=>{
 const a=sourceAddress(tag);
 let saved='',addressCalls=0;
 const wrong={name:'Prime Restaurant',lat:38.95,lng:-76.94,city:'Hyattsville',region:'Maryland',country:'US',street:'5126 Baltimore Avenue',housenumber:'5126',address:'5126 Baltimore Avenue, Hyattsville, MD 20781',isFood:true,kind:'amenity:restaurant',osm:'N99'};
 const native={available:false,loadData:()=>saved,saveData:v=>{saved=v;return true},haptic(){},http:async()=>({ok:false,status:404}),releaseMedia(){}};
 const store=createStore(native);store.load();
 const geo=createGeo({settings:()=>({photonUrl:'https://photon.test'}),spacingMs:0,http:async({url})=>{const q=new URL(url).searchParams.get('q');if(q===a.query){addressCalls++;return reply([fixture(a,[-77.1,38.88])]);}return reply([{geometry:{coordinates:[wrong.lng,wrong.lat]},properties:{name:wrong.name,city:wrong.city,state:wrong.region,countrycode:'US',street:'Baltimore Avenue',housenumber:'5126',postcode:'20781',osm_key:'amenity',osm_value:'restaurant',osm_type:'N',osm_id:99}}]);}});
 const i=createIngest({store,geo,ai:{},native,userLoc:()=>null,hasAiKey:()=>false});
 const s=store.addSource({platform:'manual',status:'review',location:tag});
 await i.retry(s.id,{location:tag});
 for(let j=0;j<300&&i.busy;j++)await new Promise(r=>setTimeout(r,5));
 assert.equal(i.busy,false);
 const src=store.source(s.id);assert.equal(src.status,'review');
 const r=src.review.find(r=>r.want.address===a.address);assert.ok(r,JSON.stringify(src.review));assert.equal(r.options.length,1);assert.equal(r.options[0].kind,'address');assert.equal(r.options[0].address,a.address);
 assert.equal(store.db.places.length,0);assert.ok(addressCalls>0);
 const p=i.choose(s.id,src.review.indexOf(r),r.options[0]);assert.equal(p.address,a.address);assert.equal(p.match.addressProvider,'Photon');
});}
