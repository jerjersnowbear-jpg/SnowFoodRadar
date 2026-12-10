import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeText} from '../app/src/main/assets/www/js/engine/extract.js';
import {sourceAddress} from '../app/src/main/assets/www/js/engine/match.js';
import {createGeo} from '../app/src/main/assets/www/js/engine/geo.js';
import {createIngest} from '../app/src/main/assets/www/js/engine/ingest.js';
import {createStore} from '../app/src/main/assets/www/js/store.js';

const lead="We heard @kingstonkitchendmv had some fire Oxtail Patties, so we had to make the trip!! They were 🔥🔥. They're $10 a Patty!! Address: ";
const full=lead+'3301 Donnell Dr District Heights MD 20747 (Located in The Centre at Forestville Mall) #oxtail #dmvfoodie';
test('Kingston Kitchen caption without commas binds exact address and cleans handle',()=>{
 const a=analyzeText({caption:full,author:'Dc Cheapeats'});
 assert.equal(a.places.length,1,JSON.stringify(a.places));
 const p=a.places[0];assert.equal(p.name,'Kingston Kitchen');assert.equal(p.socialHandle,'kingstonkitchendmv');
 assert.equal(p.address,'3301 Donnell Dr, District Heights, MD 20747');assert.equal(p.city,'District Heights');assert.equal(p.region,'MD');assert.equal(p.addressIncomplete,false);
});
test('same unpunctuated address with suite retains suite',()=>{
 const a=sourceAddress('3301 Donnell Dr Suite A District Heights MD 20747');
 assert.equal(a.unit,'Suite A');assert.equal(a.query,'3301 Donnell Dr, District Heights, MD 20747');
});
test('screenshot-truncated caption retains street without inventing locality',()=>{
 const p=analyzeText({caption:lead+'3301 Donnell Dr District',author:'Dc Cheapeats'}).places[0];
 assert.equal(p.name,'Kingston Kitchen');assert.match(p.address,/3301 Donnell Dr/);assert.equal(p.addressIncomplete,true);
 assert.equal(p.city,'');assert.equal(p.region,'');
});
test('two restaurant handles do not inherit a single shared address',()=>{
 const a=analyzeText({caption:'Trying @kingstonkitchendmv and @otherpizza. Address: 3301 Donnell Dr District Heights MD 20747'});
 assert.ok(a.places.length>=2);assert.ok(a.places.every(p=>!p.socialHandle));assert.ok(a.places.every(p=>!p.address));
});
test('two explicit address labels are not collapsed to one restaurant',()=>{
 const a=analyzeText({caption:'@kingstonkitchendmv Address: 3301 Donnell Dr District Heights MD 20747\n@otherpizza Address: 100 Main St Richmond VA 23220'});
 assert.ok(a.places.length>=2);assert.ok(a.places.every(p=>!p.socialHandle));
});
test('end-to-end address resolution uses District Heights rather than hashtag region',async()=>{
 let saved='',calls=[];
 const native={available:false,loadData:()=>saved,saveData:v=>{saved=v;return true},haptic(){},http:async()=>({ok:false,status:404}),releaseMedia(){}};
 const store=createStore(native);store.load();
 const geo=createGeo({settings:()=>({photonUrl:'https://photon.test'}),spacingMs:0,http:async({url})=>{
 const q=new URL(url).searchParams.get('q');calls.push(q);
 const feature={geometry:{coordinates:[-76.9,38.85]},properties:{name:'3301 Donnell Drive',osm_key:'place',osm_value:'house',street:'Donnell Drive',housenumber:'3301',city:'District Heights',state:'Maryland',postcode:'20747',countrycode:'US'}};
 return {ok:true,body:JSON.stringify({features:q==='3301 Donnell Dr, District Heights, MD 20747'?[feature]:[]})};
 }});
 const i=createIngest({store,geo,ai:{},native,userLoc:()=>null,hasAiKey:()=>false});
 const s=store.addSource({platform:'manual',status:'review',caption:full});
 await i.retry(s.id,{caption:full});
 for(let k=0;k<300&&i.busy;k++)await new Promise(r=>setTimeout(r,5));
 const src=store.source(s.id);assert.equal(src.review.length,1,JSON.stringify(src.review));
 assert.equal(src.review[0].want.city,'District Heights');assert.equal(src.review[0].options.length,1);assert.equal(src.review[0].options[0].kind,'address');
 assert.ok(calls.includes('3301 Donnell Dr, District Heights, MD 20747'));assert.ok(calls.every(q=>!q?.includes('Washington')));
 assert.equal(store.db.places.length,0);const p=i.choose(s.id,0,src.review[0].options[0]);assert.equal(p.name,'Kingston Kitchen');
});
