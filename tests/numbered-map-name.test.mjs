import test from 'node:test';
import assert from 'node:assert/strict';
import {parseMapShareText,parseMapUrl} from '../app/src/main/assets/www/js/engine/links.js';
import {createStore} from '../app/src/main/assets/www/js/store.js';
import {createIngest} from '../app/src/main/assets/www/js/engine/ingest.js';
import {sourceAddress} from '../app/src/main/assets/www/js/engine/match.js';
import {createGeo} from '../app/src/main/assets/www/js/engine/geo.js';
const name='1949 WineHouse and More Wine Bar', address='18 N Sycamore St, Petersburg, VA 23803';
// Synthetic coordinates exercise the pipeline; live provider checks are separate.
const url='https://www.google.com/maps/place/1949+WineHouse/@37.2,-77.4,16z/data=!3d37.22!4d-77.42';
test('numbered restaurant names remain names',()=>assert.deepEqual(parseMapShareText(name+'\n'+address+'\n'+url),{name,address}));
test('explicit coordinate query takes precedence over viewport',()=>{const p=parseMapUrl('https://www.google.com/maps/@37.2,-77.4,16z?q=37.22,-77.42');assert.equal(p.precise,true);assert.equal(p.lat,37.22);});
test('Google selected coordinates bypass all address geocoding',async()=>{
 let raw='';const native={available:false,loadData:()=>raw,saveData:v=>{raw=v;return true},haptic(){},releaseMedia(){}};
 const store=createStore(native);store.load();
 const ingest=createIngest({store,native,geo:{resolveSourceAddress:async()=>{throw Error('geocoder must not run')}},ai:{},userLoc:()=>null,hasAiKey:()=>false});
 const s=store.addSource({platform:'tiktok',status:'review',review:[{want:{name,address},options:[]}]});
 ingest.setMapFixTarget({sourceId:s.id,reviewIndex:0});
 const r=await ingest.handleShare({text:name+'\n'+address+'\n'+url});assert.ok(r.reviewReady);
 const result=ingest.editReviewDetails(s.id,0,{name,address});assert.equal(result.place.name,name);assert.equal(result.place.lat,37.22);assert.equal(result.place.match.by,'maps-link-confirmed');
});
test('statewide address points accept only exact Petersburg address',async()=>{
 const a=sourceAddress(address);
 const geo=createGeo({settings:()=>({}),spacingMs:0,http:async({url})=>({ok:true,body:JSON.stringify(url.includes('dsfmportal.dcr.virginia.gov')?{features:[{attributes:{ADDRNUM:'18',FULLNAME:'N SYCAMORE ST',PO_NAME:'PETERSBURG',STATE:'VA',ZIP_5:23803,STATUS:'ACTIVE'},geometry:{x:-77.42,y:37.22}}]}:{features:[],result:{addressMatches:[]}})})});
 const p=await geo.resolveSourceAddress(a);assert.equal(p.addressProvider,'Virginia statewide address points');assert.equal(p.address,address);
});
