import {US_STATES,CITIES} from '../data/cities.js';
const knownCities=new Map(CITIES.filter(c=>c.country==='US').map(c=>[c.name.toLowerCase()+'|'+c.region,c]));
const zip=a=>String(a||'').match(/\b(\d{5})(?:-\d{4})?(?:,?\s*(?:USA|US|United States(?: of America)?))?\s*$/i)?.[1]||'';
const norm=s=>String(s||'').toLowerCase().replace(/[^a-z0-9]/g,'');
const state=s=>Object.keys(US_STATES).find(k=>norm(k)===norm(s)||norm(US_STATES[k])===norm(s))||'';
const statePattern=[...Object.keys(US_STATES),...Object.values(US_STATES)].sort((a,b)=>b.length-a.length).join('|');
const suffix=new RegExp(',\\s*([^,]+),\\s*('+statePattern+')(?:\\s+\\d{5}(?:-\\d{4})?)?(?:,\\s*(?:USA|US|United States(?: of America)?))?\\s*$','i');
export function addressRegion(address) {
  const m=String(address||'').match(suffix);
  return m?{city:m[1].trim(),region:state(m[2]),country:'US'}:null;
}
export function geographicConflict(want,place,ctx={}) {
  const a=addressRegion(want.address);
  const expected=a||{city:want.city||ctx.cityRef?.name,region:want.region||ctx.cityRef?.region,country:want.country||ctx.cityRef?.country};
  const actual=addressRegion(place.address);
  const pc=norm(place.country||actual?.country), ec=norm(expected.country);
  const country=s=>['usa','unitedstates','unitedstatesofamerica'].includes(s)?'us':['uk','unitedkingdom','greatbritain','scotland'].includes(s)?'gb':s;
  if(ec&&pc&&country(ec)!==country(pc))return true;
  const er=state(expected.region),pr=state(place.region||actual?.region);
  if(er&&pr&&er!==pr)return true;
  if(er&&place.region&&!pr&&country(pc)!=='us'&&country(pc)!=='')return true;
  if(a&&actual&&(actual.region!==a.region||norm(actual.city)!==norm(a.city)))return true;
  if(a&&place.city&&norm(a.city)!==norm(place.city))return true;
  const z=a&&zip(want.address),pz=place.postcode||zip(place.address);
  if(z&&pz&&/^\d{5}/.test(pz)&&z!==String(pz).slice(0,5))return true;
  const city=a&&knownCities.get(a.city.toLowerCase()+'|'+a.region);
  if(city&&Number.isFinite(place.lat)&&Number.isFinite(place.lng)){
    const r=Math.PI/180,d=Math.sin((place.lat-city.lat)*r/2)**2+Math.cos(place.lat*r)*Math.cos(city.lat*r)*Math.sin((place.lng-city.lng)*r/2)**2;
    if(12742*Math.asin(Math.sqrt(Math.min(1,d)))>100)return true;
  }
  // A city from the post is evidence; current phone location is NOT.
  if(!a&&ctx.cityRef&&Number.isFinite(ctx.cityRef.lat)&&Number.isFinite(place.lat)){
    const r=Math.PI/180,d=Math.sin((place.lat-ctx.cityRef.lat)*r/2)**2+Math.cos(place.lat*r)*Math.cos(ctx.cityRef.lat*r)*Math.sin((place.lng-ctx.cityRef.lng)*r/2)**2;
    if(12742*Math.asin(Math.sqrt(Math.min(1,d)))>200)return true;
  }
  // A US state in a full address cannot silently match a foreign address
  // even when an older saved record omitted country metadata.
  if(a&&/\b(scotland|england|wales|united kingdom|canada|australia)\b/i.test(place.address||'')&&!actual)return true;
  return false;
}
export function repairPatch(place,sources){
  if(!place.match?.guess||!place.match.sourceAddress||!geographicConflict({address:place.match.sourceAddress},place))return null;
  const address=place.match.sourceAddress, a=addressRegion(address);
  const found=sources.flatMap(s=>s?.analysis?.places||[]).find(w=>norm(w.address)===norm(address)&&w.name);
  return {name:found?.name||'Restaurant at '+address,address,city:a?.city||'',region:a?.region||'',country:a?.country||'',lat:null,lng:null,osm:'',kind:'address',branches:[],match:{by:'address-pending',why:'corrected contradictory map match; original address retained',sourceAddress:address}};
}
