import test from 'node:test';
import assert from 'node:assert/strict';
import {createGeo} from '../app/src/main/assets/www/js/engine/geo.js';
import {sourceAddress,exactSourceAddress,addressQueryVariants} from '../app/src/main/assets/www/js/engine/match.js';
const a=sourceAddress('8036 Governor Ritchie Hwy #1C, Pasadena, MD 21122');
const p={lat:39.1,lng:-76.5,street:'8036 Ritchie Highway',address:'8036 Ritchie Highway, Pasadena, MD 21122',city:'Pasadena',region:'MD',country:'US'};
test('Pasadena Ritchie Highway alias matches full address only',()=>{
 assert.equal(exactSourceAddress(a,p),true);
 assert.ok(addressQueryVariants(a).includes('8036 Ritchie Hwy, Pasadena, MD 21122'));
 assert.equal(exactSourceAddress(a,{...p,street:'8038 Ritchie Highway'}),false);
 assert.equal(exactSourceAddress(a,{...p,city:'Annapolis'}),false);
 assert.equal(exactSourceAddress(a,{...p,address:'8036 Ritchie Hwy, Pasadena, MD 21123'}),false);
});
const arc=(type='PointAddress',number='8036')=>({score:100,address:number+' RITCHIE HWY, PASADENA, MD, 21122',location:{x:-76.5,y:39.1},attributes:{Addr_type:type,StAddr:number+' RITCHIE HWY',AddNum:number,City:'PASADENA',RegionAbbr:'MD',Postal:'21122'}});
const reply=data=>({ok:true,body:JSON.stringify(data)});
const make=http=>createGeo({settings:()=>({photonUrl:'https://photon.test'}),spacingMs:0,http});
test('Maryland state address point recovers source address despite missing POI',async()=>{
 const g=make(async({url})=>url.includes('mdgeodata.md.gov')?reply({candidates:[arc()]}):reply({features:[]}));
 const result=await g.resolveSourceAddress(a);assert.equal(result.addressProvider,'Maryland iMAP');assert.equal(result.precision,'address-point');assert.equal(result.isFood,false);assert.match(result.address,/#1C/);
});
test('state centroid and wrong house rejected',async()=>{
 const g=make(async({url})=>url.includes('mdgeodata.md.gov')?reply({candidates:[arc('Postal'),arc('PointAddress','8038')]}):reply({features:[],result:{addressMatches:[]}}));
 assert.equal(await g.resolveSourceAddress(a),null);
});
test('state outage falls back to alternate spelling in Census',async()=>{
 const g=make(async({url})=>{
  if(url.includes('mdgeodata.md.gov'))return {ok:false,status:503};
  if(url.includes('geocoding.geo.census.gov')&&new URL(url).searchParams.get('address').startsWith('8036 Ritchie'))return reply({result:{addressMatches:[{matchedAddress:'8036 RITCHIE HWY, PASADENA, MD, 21122',coordinates:{x:-76.5,y:39.1},addressComponents:{city:'PASADENA',state:'MD'}}]}});
  return reply({features:[],result:{addressMatches:[]}});
 });
 const result=await g.resolveSourceAddress(a);assert.equal(result.addressProvider,'US Census');assert.equal(result.precision,'interpolated');
});
