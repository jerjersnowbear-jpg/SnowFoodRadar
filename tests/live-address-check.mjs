// Actual provider requests; no fixtures, no paid APIs, no personal locations.
import {createGeo} from '../app/src/main/assets/www/js/engine/geo.js';
import {sourceAddress,exactSourceAddress} from '../app/src/main/assets/www/js/engine/match.js';
const addresses=['2714 Marion Barry Ave SE, Washington, DC 20020','7902 Tysons One Pl, McLean, VA 22102','8036 Governor Ritchie Hwy #1C, Pasadena, MD 21122','3325 Corridor Marketplace, Laurel, MD 20724','1815 M St NW, Washington, DC 20036','119 E Leigh St, Richmond, VA 23219','119 E Leigh St, Richmond, VA','32 Halifax St, Petersburg, VA','2601 Park Ave, Richmond, VA','18 N Sycamore St, Petersburg, VA 23803','13979 Raised Antler Cir, Midlothian, VA 23112','9545 Amberdale Dr, Richmond, VA 23236'];
const http=async({url,headers,timeoutMs})=>{try{const r=await fetch(url,{headers,signal:AbortSignal.timeout(timeoutMs)});return {ok:r.ok,status:r.status,body:await r.text()};}catch{return {ok:false,status:0};}};
const g=createGeo({http,settings:()=>({}),spacingMs:1200});
let failed=0;
for(const text of addresses){
 const a=sourceAddress(text);const diagnostics=[];
 const p=await g.resolveSourceAddress(a,{report:d=>diagnostics.push(d)});
 console.log(JSON.stringify({address:text,diagnostics,result:p?{provider:p.addressProvider,precision:p.precision,lat:p.lat,lng:p.lng,address:p.address}:null}));
 if(!p||!exactSourceAddress(a,p))failed++;
}
if(failed){console.error(failed+' real addresses could not be resolved; validated APK withheld');process.exitCode=1;}
