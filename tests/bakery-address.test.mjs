import test from 'node:test';
import assert from 'node:assert/strict';
import {sourceAddress,addressQueryVariants,exactSourceAddress} from '../app/src/main/assets/www/js/engine/match.js';
import {createGeo} from '../app/src/main/assets/www/js/engine/geo.js';
const a=sourceAddress('28 W Old St, Petersburg, VA 23803');
const point={attributes:{ADDRNUM:'28',FULLNAME:'WEST OLD STREET',PO_NAME:'PETERSBURG',STATE:'VA',ZIP_5:23803,STATUS:'ACTIVE'},geometry:{x:-77.4,y:37.2}};
test('expand leading direction and street type without discarding direction',()=>{
 assert.ok(addressQueryVariants(a).includes('28 West Old Street, Petersburg, VA 23803'));
 const p={lat:37.2,lng:-77.4,street:'28 WEST OLD STREET',address:a.address,city:a.city,region:a.region,country:'US'};
 assert.ok(exactSourceAddress(a,p));assert.equal(exactSourceAddress(a,{...p,street:'28 EAST OLD STREET'}),false);
});
test('statewide retrieval tolerates different directional field conventions',async()=>{
 const calls=[];
 const g=createGeo({settings:()=>({}),spacingMs:0,http:async({url})=>{
 const q=new URL(url).searchParams.get('where');calls.push(q);
 return {ok:true,body:JSON.stringify(url.includes('dsfmportal')?{features:q.includes('STREET_NAME')?[]:[point]}:{features:[],result:{addressMatches:[]}})};
 }});
 const p=await g.resolveSourceAddress(a);
 assert.equal(p.address,a.address);assert.equal(p.addressProvider,'Virginia statewide address points');assert.equal(calls.length,2);
});
test('expanded retrieval must still reject wrong street direction',async()=>{
 const g=createGeo({settings:()=>({}),spacingMs:0,http:async({url})=>({ok:true,body:JSON.stringify(url.includes('dsfmportal')?{features:[{...point,attributes:{...point.attributes,FULLNAME:'EAST OLD STREET'}}]}:{features:[],result:{addressMatches:[]}})})});
 assert.equal(await g.resolveSourceAddress(a),null);
});
test('no search setting reports a meaningful cause',async()=>{
 const report=[];const g=createGeo({settings:()=>({placeSearch:'off'}),http:async()=>{throw Error('should not call')}});
 assert.equal(await g.resolveSourceAddress(a,{report:x=>report.push(x)}),null);assert.match(report[0].status,/disabled/);
});
