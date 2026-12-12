import {locationKey,stopKey,validPoint} from './tours.js';
import {addressRegion} from './geography.js';
import {CITIES,US_STATES} from '../data/cities.js';
import {haversine} from './match.js';
import {scheduleStatus} from './tour-hours.js';

export const CATEGORIES=[
 ['pie','🥧','Pies & pastries',/\b(pies?|pastr(y|ies)|cannoli|tarts?|strudel|kringle)\b/i],
 ['pizza','🍕','Pizza',/\b(pizza|slice shops?|pizzeria)\b/i],
 ['burgers','🍔','Burgers & hot dogs',/\b(burgers?|hot dogs?|coney dogs?|franks?|sliders?)\b/i],
 ['bbq','🍖','BBQ & steak',/\b(bbq|barbecue|brisket|smokehouse|steaks?|ribs?|smoked|pit beef)\b/i],
 ['sandwich','🥪','Sandwiches',/\b(sandwich(es)?|cheesesteaks?|hoagies|subs|po.?boys?|roast pork|italian beef|reuben|tenderloin|deli)\b/i],
 ['bakery','🥐','Bakeries & bread',/\b(baker(y|ies)|bread|bagels?|pretzels?|sourdough|biscuits?|pan dulce|croissants?|donuts?|doughnuts?)\b/i],
 ['dessert','🍦','Desserts & sweets',/\b(ice cream|desserts?|cakes?|gelato|custard|chocolate|cookies?|candy|sweets?|shakes?|cheesecake)\b/i],
 ['mexican','🌮','Mexican & Latin',/\b(tacos?|burritos?|mexican|tex-mex|sonoran|birria|tamales?|latin|cuban|puerto rican|salvadoran|peruvian|colombian)\b/i],
 ['asian','🍜','Asian cuisines',/\b(asian|korean|chinese|japanese|thai|vietnamese|filipino|indian|nepalese|ramen|noodles?|dim sum|dumplings?|teriyaki|sushi|pho|curry)\b/i],
 ['seafood','🦞','Seafood',/\b(seafood|oysters?|lobsters?|crab|clams?|chowder|fish|shrimp|crawfish)\b/i],
 ['breakfast','🥞','Breakfast & coffee',/\b(breakfast|brunch|coffee|caf[eé]s?|tea|pancakes?|waffles?|biscuits?|bagels?)\b/i],
 ['regional','🍽️','Regional & global',/.*/]
];
export const REGIONS={
 'Northeast':['ME','NH','VT','MA','RI','CT','NY','NJ','PA'],
 'Mid-Atlantic':['NY','NJ','PA','DE','MD','DC','VA','WV'],
 'Southeast':['VA','WV','KY','TN','NC','SC','GA','FL','AL','MS','LA','AR'],
 'Midwest':['OH','MI','IN','IL','WI','MN','IA','MO','ND','SD','NE','KS'],
 'Southwest':['TX','OK','NM','AZ'],
 'Mountain West':['CO','UT','NV','ID','MT','WY'],
 'Pacific':['CA','OR','WA','AK','HI'],
 'East Coast':['ME','NH','MA','RI','CT','NY','NJ','DE','MD','DC','VA','NC','SC','GA','FL']
};
const normalize=s=>String(s||'').normalize('NFKD').toLowerCase().replace(/[̀-ͯ]/g,'').replace(/[^a-z0-9]+/g,' ').trim();
const cityIndex=new Map(CITIES.filter(c=>c.country==='US').map(c=>[normalize(c.name)+'|'+c.region,c]));
export function categoriesFor(title) {
 const a=CATEGORIES.slice(0,-1).filter(c=>c[3].test(title)).map(c=>c[0]);return a.length?a:['regional'];
}
export function stopRegion(stop){return addressRegion(stop.address);}
export function distanceInfo(stop,origin,pointFor) {
 if(!validPoint(origin))return null;
 const p=pointFor(stop);
 if(validPoint(p))return {miles:haversine(origin,p)/1609.344,kind:'pin'};
 const a=stopRegion(stop),c=a&&cityIndex.get(normalize(a.city)+'|'+a.region);
 return validPoint(c)?{miles:haversine(origin,c)/1609.344,kind:'city'}:null;
}
export function buildDiscovery(tours) {
 return tours.map(t=>({...t,categories:categoriesFor(t.title),stops:t.stops.map(s=>({...s,regionInfo:stopRegion(s),search:normalize([s.name,s.address,s.dish,t.title].join(' '))}))}));
}
export function discover(catalog,opts={}) {
 const {query='',state='',region='',category='',mode='tours',sort='default',radius=50,origin=null,pointFor=()=>null,visited={},favorites={},audit={},unvisited=false,reviewed=false}=opts;
 const terms=normalize(query).split(' ').filter(Boolean), rows=[],venues=new Map();
 const geoMode=mode==='nearby', showStops=mode==='stops'||geoMode||opts.includeStops;
 for(const t of catalog){
  if(category&&!t.categories.includes(category))continue;
  if(mode==='favorites'&&!favorites[t.id])continue;
  const progress=t.stops.filter(s=>visited[stopKey(t.id,s.number)]).length;
  if(mode==='progress'&&!progress)continue;
  let matched=[], nearest=Infinity, nearestKind='', reviewedCount=0, latest='';
  for(const s of t.stops){
   const id=stopKey(t.id,s.number), review=audit[id], st=s.regionInfo?.region;
   if(state&&st!==state)continue;
   if(region&&!REGIONS[region]?.includes(st))continue;
   if(unvisited&&visited[id])continue;
   if(reviewed&&!review)continue;
   if(opts.hoursFilter&&scheduleStatus(review,opts.day,opts.minute,opts.now??Date.now())!=='scheduled-open')continue;
   if(terms.length&&!terms.every(q=>(s.search+' '+normalize(US_STATES[st]||'')+' '+normalize(t.id)).includes(q)))continue;
   const d=geoMode||sort==='nearest'||sort==='nearcount'?distanceInfo(s,origin,pointFor):null;
   if(geoMode&&(!d||d.miles>radius))continue;
   matched.push({s,d});if(d&&d.miles<nearest){nearest=d.miles;nearestKind=d.kind;}
   if(review){reviewedCount++;if(review.checked>latest)latest=review.checked;}
   if(showStops){
    const key=locationKey(s.name,s.address);let v=venues.get(key);
    if(!v){v={key,stop:s,members:[],dishes:new Set(),distance:d,reviewed:false};venues.set(key,v);}
    v.members.push({tourId:t.id,title:t.title,number:s.number});v.dishes.add(s.dish);v.reviewed ||= !!review;
   }
  }
  if(matched.length)rows.push({tour:t,matched:matched.length,progress,nearest,nearestKind,reviewedCount,latest});
 }
 const alpha=(a,b)=>a.tour.title.localeCompare(b.tour.title);
 if(sort==='alpha')rows.sort(alpha);
 else if(sort==='nearest')rows.sort((a,b)=>(a.nearest-b.nearest)||alpha(a,b));
 else if(sort==='nearcount')rows.sort((a,b)=>b.matched-a.matched||a.nearest-b.nearest||alpha(a,b));
 else if(sort==='progress'||mode==='progress')rows.sort((a,b)=>b.progress/b.tour.stops.length-a.progress/a.tour.stops.length||alpha(a,b));
 else if(sort==='verified')rows.sort((a,b)=>b.latest.localeCompare(a.latest)||b.reviewedCount-a.reviewedCount||alpha(a,b));
 const stops=[...venues.values()].map(v=>({...v,dishes:[...v.dishes]}));
 if(geoMode||sort==='nearest')stops.sort((a,b)=>(a.distance?.miles??Infinity)-(b.distance?.miles??Infinity)||a.stop.name.localeCompare(b.stop.name));
 else if(sort==='verified')stops.sort((a,b)=>Number(b.reviewed)-Number(a.reviewed)||a.stop.name.localeCompare(b.stop.name));
 else stops.sort((a,b)=>a.stop.name.localeCompare(b.stop.name));
 return {tours:rows,stops};
}
