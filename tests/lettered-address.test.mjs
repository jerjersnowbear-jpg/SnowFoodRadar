import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceAddress,exactSourceAddress,baseBuildingAddress} from '../app/src/main/assets/www/js/engine/match.js';
import {createGeo} from '../app/src/main/assets/www/js/engine/geo.js';
import {createStore} from '../app/src/main/assets/www/js/store.js';
import {createIngest} from '../app/src/main/assets/www/js/engine/ingest.js';
const address='404B N Sycamore St, Petersburg, VA 23803',a=sourceAddress(address);
const point=(num,suffix='')=>({attributes:{ADDRNUM:num,ADDRNUMSUF:suffix,FULLNAME:'N SYCAMORE ST',PO_NAME:'PETERSBURG',STATE:'VA',ZIP_5:23803,STATUS:'ACTIVE'},geometry:{x:-77.4,y:37.2}});
const make=(rows,log=[])=>createGeo({settings:()=>({}),spacingMs:0,http:async({url})=>{log.push(url);return {ok:true,body:JSON.stringify(url.includes('dsfmportal.dcr.virginia.gov')?{features:rows}:{features:[],result:{addressMatches:[]}})};}});
test('lettered house number queries statewide address points',async()=>{
 const log=[];const p=await make([point('404','B')],log).resolveSourceAddress(a);
 assert.ok(p);assert.equal(p.address,address);assert.equal(p.precision,'address-point');
 const q=new URL(log.find(u=>u.includes('dsfmportal'))).searchParams.get('where');assert.match(q,/'404B'/);assert.match(q,/SY CAMORE|SYCAMORE/);
});
test('attached and separated suffixes match but different suffix and base do not',async()=>{
 assert.equal(sourceAddress('404 B N Sycamore St, Petersburg, VA 23803').address,address);
 for(const n of ['404B','404 B']){const p=await make([point(n)]).resolveSourceAddress(a);assert.ok(p,n);}
 const p={lat:37.2,lng:-77.4,street:'404 N Sycamore St',address:'404 N Sycamore St, Petersburg, VA 23803',city:'Petersburg',region:'VA',country:'US'};
 assert.equal(exactSourceAddress(a,p),false);assert.ok(exactSourceAddress(baseBuildingAddress(a),p));
 assert.equal(await make([point('404','A')]).resolveSourceAddress(a),null);
});
test('base building is separate approximate option, not exact result',async()=>{
 const geo=make([point('404')]);assert.equal(await geo.resolveSourceAddress(a),null);
 const p=await geo.resolveBaseBuilding(a);assert.equal(p.precision,'building-approximate');assert.equal(p.buildingAddress,'404 N Sycamore St, Petersburg, VA 23803');assert.equal(p.address,address);
});
test('accepted lettered address never auto-pins the base building',async()=>{
 let raw='';const native={available:false,loadData:()=>raw,saveData:v=>{raw=v;return true},haptic(){}};const store=createStore(native);store.load();
 const ingest=createIngest({store,native,geo:make([point('404')]),ai:{},userLoc:()=>null,hasAiKey:()=>false});
 const s=store.addSource({platform:'manual',status:'review',review:[{want:{name:'Old Towne Perks',address},options:[]}]});
 ingest.acceptSourceAddress(s.id,0);assert.equal(await ingest.resolveAcceptedAddress(s.id,0),null);assert.equal(store.db.places.length,0);
 const p=s.review[0].buildingOption;assert.equal(p.precision,'building-approximate');
 const chosen=ingest.choose(s.id,0,{...p,by:'user-confirmed-building'});assert.equal(chosen.address,address);assert.equal(chosen.match.precision,'building-approximate');
});
