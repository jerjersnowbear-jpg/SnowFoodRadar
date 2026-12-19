import test from 'node:test';
import assert from 'node:assert/strict';
import { readEvidence, spokenHints, combineAiEvidence, localMatches, mergeCandidates, parseRestaurantPack, rememberCorrection, createTourRecognitionCatalog, uniqueAddressHint } from '../app/src/main/assets/www/js/engine/recognition.js';
import { createStore } from '../app/src/main/assets/www/js/store.js';
import { createIngest } from '../app/src/main/assets/www/js/engine/ingest.js';
import { readFile } from 'node:fs/promises';
import { normName } from '../app/src/main/assets/www/js/engine/match.js';
const mk=(n,other=false)=>({name:'Fixture Grill '+n,address:(100+n)+' Main St, '+(other?'Houston, TX 77001':'Richmond, VA 23219'),city:other?'Houston':'Richmond',region:other?'TX':'VA',country:'US',lat:other?29.76:37.54,lng:other?-95.37:-77.44,match:{by:'picked'}});
const storeFor=places=>({db:{places},settings:{}});

test('offline speech recognizes a lowercase explicit spoken venue and city',()=>{
 const words="today we are visiting mama lou's kitchen in richmond virginia and the food is wonderful";
 assert.match(spokenHints(words),/Richmond, VA/);
 const a=readEvidence({transcript:words});
 assert.ok(a.places.some(p=>normName(p.name)==="mama lous kitchen"&&p.city==='Richmond'&&p.evidenceSources.includes('voiceover')));
 assert.equal(spokenHints('we love eating food today'), '');
});
test('different modalities retain explicit address and evidence',()=>{
 const a=readEvidence({caption:"Restaurant: Blue Moon Kitchen\nAddress: 123 Main Street, Richmond, VA",ocr:'Blue Moon Kitchen',transcript:'we are at blue moon kitchen in richmond virginia'});
 const p=a.places.find(p=>normName(p.name)==='blue moon kitchen');
 assert.ok(p);assert.ok(p.evidenceSources.includes('voiceover'));assert.ok(p.evidenceSources.includes('on-screen text'));assert.match(p.address,/123 Main/);
 const fused=combineAiEvidence(a,{places:[{name:'Blue Moon Kitchen',confidence:0.9}],recipe:false,isFood:1});
 assert.match(fused.places[0].address,/123 Main/);
});
test('500 synthetic branch and catalog cases preserve identity and geography',()=>{
 for(let n=0;n<100;n++){
  const a=mk(n),b=mk(n,true),ctx={cityRef:{name:'Richmond',region:'VA',country:'US',lat:37.54,lng:-77.44}};
  const want={name:a.name,address:a.address,city:'Richmond',region:'VA',country:'US'};
  // 100 exact local address matches.
  assert.equal(localMatches(want,ctx,storeFor([a,b]))[0]?.place.address,a.address,n);
  // 100 wrong-state results are rejected, even identical names.
  assert.equal(localMatches(want,ctx,storeFor([b])).length,0,n);
  // 100 unlocated chain names are not resolved solely by location of user.
  assert.equal(localMatches({name:a.name},{userLoc:{lat:37.54,lng:-77.44}},storeFor([a,b])).length,0,n);
  // 100 known aliases safely resolve only with location evidence.
  const alias={...a,recognitionAliases:['Confirmed Alias '+n]};
  assert.equal(localMatches({...want,name:alias.recognitionAliases[0]},ctx,storeFor([alias]))[0]?.place.name,a.name,n);
  // 100 same-name branches with distinct coordinates are not collapsed.
  assert.equal(mergeCandidates([{place:a,score:.9,raw:.9,sim:1,reasons:[]}],[{place:b,score:.91,raw:.91,sim:1,reasons:[]}]).length,2,n);
 }
});
test('pack parser rejects non-food and preserves Overture provenance and address',()=>{
 const raw={features:[{geometry:{coordinates:[-77.44,37.54]},properties:{names:{primary:'Case Grill'},categories:{primary:'restaurant'},addresses:[{freeform:'10 Main St',locality:'Richmond',region:'US-VA',postcode:'23219',country:'US'}]}},{geometry:{coordinates:[-77,37]},properties:{name:'Unrelated',category:'school',address:'2 Main St'}}]};
 const p=parseRestaurantPack(raw);assert.equal(p.length,1);assert.equal(p[0].region,'VA');assert.match(p[0].address,/Richmond, VA 23219/);
 assert.throws(()=>parseRestaurantPack([{name:'Bad',category:'restaurant',address:'Road',lat:999,lng:0}]));
});
test('correction preserves map data, never auto-resolves name-only matches',()=>{
 let saved='';const s=createStore({loadData:()=>saved,saveData:v=>(saved=v,true)});s.load();
 const p=s.addPlace({...mk(1),notes:'Keep my notes',dishes:[{name:'Pizza',sourceIds:[]}],match:{by:'picked'}});
 rememberCorrection(s,p,['Fixture Old Name']);
 assert.equal(s.place(p.id).notes,'Keep my notes');assert.equal(s.place(p.id).dishes.length,1);
 assert.ok(s.place(p.id).recognitionAliases.includes('Fixture Old Name'));
 assert.equal(localMatches({name:'Fixture Old Name'},{},s).length,0);
 s.flush();
});
test('bundled tour catalog contributes address clues but never invents coordinates',async()=>{
 const catalog=createTourRecognitionCatalog(async url=>({ok:true,json:async()=>JSON.parse(await readFile(url,'utf8'))}));
 const c=await catalog();assert.ok(c.length>=6000);assert.ok(c.every(p=>p.lat===null||Number.isFinite(p.lat)));
 const r=c.find(p=>p.city&&p.region);assert.ok(r);
 const candidates=localMatches({name:r.name,city:r.city,region:r.region},{},storeFor([]),[r]);
 assert.equal(uniqueAddressHint(candidates),r.address);
});
test('attached media pipeline reads audio locally and can resolve its name',async()=>{
 let saved='';const native={available:true,loadData:()=>saved,saveData:v=>(saved=v,true),speechReady:()=>true,transcribeMedia:async()=>({ok:true,text:'we are at tacos el rey in houston texas'}),mediaThumb:async()=>({ok:false}),ocrMedia:async()=>({ok:true,text:''}),releaseMedia(){},haptic(){}};
 const store=createStore(native);store.load();
 const place={name:'Tacos El Rey',lat:29.76,lng:-95.37,address:'100 Main St, Houston, TX',isFood:true,kind:'amenity:restaurant',osm:'N123',city:'Houston',region:'TX',country:'US'};
 const geo={findRestaurant:async()=>[{place,score:.98,raw:.98,sim:1,reasons:['name matches','right city']}],findAddress:async()=>null};
 const ingest=createIngest({store,geo,ai:{},native,userLoc:()=>null,hasAiKey:()=>false});
 await ingest.handleShare({media:[{token:'video',mime:'video/mp4',name:'fixture.mp4'}]});
 await new Promise((resolve,reject)=>{const until=Date.now()+2000;const t=setInterval(()=>{if(!ingest.busy){clearInterval(t);resolve();}else if(Date.now()>until){clearInterval(t);reject(Error('timed out'));}},5);});
 assert.equal(store.db.sources[0].analysis.signals.voiceover,true);assert.equal(store.db.places[0].name,'Tacos El Rey');store.flush();
});

test('generic caption can recover from an expired preview using alternate public cover OCR',async()=>{
 const link='https://www.tiktok.com/@fixture/video/7312345678901234567';
 const urls=['https://cdn.example/expired.jpg','https://cdn.example/blank.jpg','https://cdn.example/sign.jpg'];
 const calls=[],caption='This was amazing! #foodreview #richmondva';
 let saved='';
 const native={available:true,loadData:()=>saved,saveData:v=>(saved=v,true),haptic(){},releaseMedia(){},
  http:async req=>{
   if(req.url.includes('/oembed?'))return {ok:true,body:JSON.stringify({title:caption,thumbnail_url:urls[0]})};
   if(req.url===link)return {ok:true,body:'<meta property="og:image" content="'+urls[2]+'"><script>{"cover":"'+urls[1]+'","desc":"'+caption+'"}</script>'};
   calls.push(req.url);
   return req.url===urls[0]?{ok:false,status:403}:{ok:true,body:req.url===urls[1]?'blank':'sign',contentType:'image/jpeg'};
  },saveThumb:async()=>({ok:true,url:'https://appassets.androidplatform.net/local/thumbs/test.jpg'}),
  ocrImage:async b=>({ok:true,text:b==='sign'?'Restaurant: Blue Moon Kitchen\nAddress: 123 Main Street, Richmond, VA 23219':''})
 };
 const p={name:'Blue Moon Kitchen',address:'123 Main Street, Richmond, VA 23219',lat:37.54,lng:-77.44,city:'Richmond',region:'VA',country:'US',isFood:true,kind:'amenity:restaurant'};
 const store=createStore(native);store.load();
 const geo={findAddress:async()=>p,findRestaurant:async()=>[{place:p,score:.98,raw:.98,sim:1,reasons:['fixture']} ]};
 const ingest=createIngest({store,geo,ai:{},native,userLoc:()=>null,hasAiKey:()=>false});
 await ingest.handleShare({text:link});
 await new Promise((resolve,reject)=>{const until=Date.now()+2000;const t=setInterval(()=>{if(!ingest.busy){clearInterval(t);resolve();}else if(Date.now()>until){clearInterval(t);reject(Error('timed out'));}},5);});
 assert.deepEqual(calls,urls);
 assert.equal(store.db.sources[0].analysis.signals.screen,true);
 assert.equal(store.db.sources[0].status,'pinned',JSON.stringify(store.db.sources[0]));
 assert.equal(store.db.places[0].name,p.name);
 store.flush();
});
