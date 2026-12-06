import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceAddress,exactSourceAddress} from '../app/src/main/assets/www/js/engine/match.js';
import {analyzeText} from '../app/src/main/assets/www/js/engine/extract.js';
import {createGeo} from '../app/src/main/assets/www/js/engine/geo.js';
const addr='3325 Corridor Marketplace, Laurel, MD 20724';
const tag="Catherine's Restaurant, "+addr+', USA';
test('Catherine location tag preserves full Marketplace street address',()=>{
 const a=sourceAddress(tag);assert.ok(a);assert.equal(a.address,addr);
 const p=analyzeText({location:tag}).places.find(x=>/Catherine/i.test(x.name));
 assert.ok(p);assert.equal(p.address,addr);
});
test('uncommon street suffixes and abbreviations retain exact identity',()=>{
 for(const street of ['Corridor Marketplace','Market Plaza','Liberty Square','Town Center','River Crossing','Main Promenade','Oak Crescent','Market Row']){
  const a=sourceAddress('3325 '+street+', Laurel, MD 20724');
  assert.ok(a,street);assert.equal(a.street,'3325 '+street);
 }
 const a=sourceAddress(addr);
 const p={lat:39.1,lng:-76.8,street:'3325 CORRIDOR MARKETPLACE',city:'Laurel',region:'MD',country:'US',address:addr};
 assert.equal(exactSourceAddress(a,p),true);
 assert.equal(exactSourceAddress(a,{...p,street:'3325 Corridor Road'}),false);
 assert.equal(exactSourceAddress(a,{...p,street:'3327 Corridor Marketplace'}),false);
 assert.equal(exactSourceAddress(a,{...p,address:'3325 Corridor Marketplace, Laurel, MD 20707'}),false);
});
test('Marketplace address resolves via state provider independently of restaurant listing',async()=>{
 const a=sourceAddress(addr);
 const geo=createGeo({settings:()=>({}),spacingMs:0,http:async({url})=>({ok:true,body:JSON.stringify(url.includes('mdgeodata.md.gov')?{candidates:[{score:100,address:addr,location:{x:-76.8,y:39.1},attributes:{Addr_type:'PointAddress',AddNum:'3325',StAddr:'3325 Corridor Marketplace',City:'Laurel',RegionAbbr:'MD',Postal:'20724'}}]}:{features:[],result:{addressMatches:[]}})})});
 const p=await geo.resolveSourceAddress(a);assert.equal(p.addressProvider,'Maryland iMAP');assert.equal(p.address,addr);
});
