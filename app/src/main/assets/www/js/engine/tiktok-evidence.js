// Preserve the relationship between a named venue and its own address.
import {sourceAddress,nameSimilarity,normName,addressMatches,stateAbbr} from './match.js';
import {lookupCity} from '../data/cities.js';
const streetRE=/\b\d{1,6}[a-z]?\s+[\p{L}\p{N}.'’ -]{1,80}?\s(?:street|st|avenue|ave|road|rd|boulevard|blvd|drive|dr|lane|ln|court|ct|place|pl|circle|cir|highway|hwy|parkway|pkwy|way|pike|trail|marketplace|square|plaza|row|loop|terrace|ter|crossing|commons|center|mall)\b\.?(?:\s+(?:NW|NE|SW|SE|N|S|E|W)\b)?/iu;
const marker=/📍|📌|\b(?:address|addy|located at)\s*:/giu;
const clean=s=>String(s||'').replace(/[\uFE0F]/g,'').replace(/^\s*(?:see more\s*)/i,'').replace(/^[\s,;:!]+|[\s,;:!]+$/g,'').trim();
const validName=s=>s.length>=2&&s.length<=100&&/\p{L}/u.test(s)&&!streetRE.test(s)&&!/[#@]/.test(s)&&!/\b(?:restaurants|food spots|places to eat|best food|check out|address|located at)\b/i.test(s);
const key=s=>normName(s).replace(/\s/g,'');
function partialAddress(t){const street=t.match(streetRE);if(!street)return '';const zip=t.slice(street.index+street[0].length).match(/\b\d{5}(?:-\d{4})?\b/)?.[0];return [street[0].trim(),zip].filter(Boolean).join(', ');}
function beforeAddress(text){
 let n=clean(text).replace(/[\p{Extended_Pictographic}\uFE0F]+/gu,'|');
 n=n.split(/[!?;\n|]/).filter(x=>x.trim()).at(-1)||'';
 n=n.replace(/^.*\b(?:check out|checked out|stopped by|went to|visited|trying|tried|ate at|eating at|we love|at)\s+/i,'').trim();
 return clean(n.replace(/^[,.:]+|[,.:]+$/g,''));
}
export function tiktokAddressEvidence({location='',caption='',sharedText=''},analysis){
 const tag=clean(location);
 // Location tags are structured venue labels; parse the address after the name,
 // so a numeric business name (e.g. 1949 WineHouse) is not a house number.
 const comma=tag.indexOf(',');
 if(comma>0){
  const name=clean(tag.slice(0,comma)),tail=tag.slice(comma+1),a=sourceAddress(tail);
  if(validName(name)&&!lookupCity(name)&&a)return [{name,address:a.address,city:a.city,region:a.region,country:a.country,confidence:1,evidence:tag,tiktokAddress:true}];
  const partial=partialAddress(tail);
  if(validName(name)&&!lookupCity(name)&&partial)return [{name,address:partial,city:'',region:'',confidence:0.95,evidence:tag,tiktokAddress:true,addressIncomplete:true}];
 }
 const pairs=[];
 for(const raw of [...new Set([caption,sharedText].filter(Boolean))]){
  if(/\b(?:[2-9]\s+(?:spots|restaurants|places)|restaurant roundup|food tour)\b/i.test(raw))continue;
  const marks=[...raw.matchAll(marker)];
  if(marks.length!==1)continue;
  const m=marks[0],tail=raw.slice(m.index+m[0].length).split(/[#\n]/)[0].trim();
  const street=tail.match(streetRE);if(!street)continue;
  const prefix=clean(tail.slice(0,street.index).replace(/[,;:]+$/,''));
  let name=prefix||beforeAddress(raw.slice(0,m.index));
  // A handle already recognized by the existing caption reader is stronger
  // than prose before an Address: label.
  const known=(analysis.places||[]).filter(p=>p.socialHandle&&p.address);
  if(!prefix&&known.length===1)name=known[0].name;
  if(!validName(name))continue;
  const a=sourceAddress(tail.slice(street.index));
  const partial=partialAddress(tail.slice(street.index));
  // Never attach a street to a second explicit venue or a second street.
  if(streetRE.test(tail.slice(street.index+street[0].length)))continue;
  const strongOthers=(analysis.places||[]).filter(p=>p.address&&sourceAddress(p.address)&&a&&sourceAddress(p.address).query.toLowerCase()!==a.query.toLowerCase());
  if(strongOthers.length)continue;
  pairs.push({name,address:a?.address||partial,city:a?.city||'',region:a?.region||'',country:a?.country||'',confidence:0.95,evidence:raw.slice(0,600),tiktokAddress:true,addressIncomplete:!a});
 }
 if(pairs.length&&new Set(pairs.map(p=>key(p.name)+'|'+p.address.toLowerCase())).size===1)return [pairs[0]];
 return [];
}
// Incomplete street addresses may be completed by a real food listing, but
// only after name and house/street match. A candidate is never auto-pinned
// using an inferred city or ZIP.
export function partialTikTokMatches(want,places){
 return places.filter(p=>Number.isFinite(p.lat)&&Number.isFinite(p.lng)&&Math.abs(p.lat)<=90&&Math.abs(p.lng)<=180&&!(p.lat===0&&p.lng===0)&&p.isFood&&nameSimilarity(want.name,p.name)>=0.9&&addressMatches(want.address,p)&&(!want.city||key(want.city)===key(p.city))&&(!want.region||String(stateAbbr(want.region)||'').toUpperCase()===String(stateAbbr(p.region)||'').toUpperCase())&&sourceAddress(p.address));
}
