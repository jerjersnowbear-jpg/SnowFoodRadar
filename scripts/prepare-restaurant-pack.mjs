#!/usr/bin/env node
// Convert an official Overture place extract into bounded, importable local packs.
// Usage: node scripts/prepare-restaurant-pack.mjs release input.geojson output-dir
import { readFile,writeFile,mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { parseRestaurantPack } from '../app/src/main/assets/www/js/engine/recognition.js';
const [release,input,out]=process.argv.slice(2);
if(!release||!input||!out)throw Error('Usage: node scripts/prepare-restaurant-pack.mjs RELEASE INPUT.geojson OUT_DIR');
const raw=JSON.parse(await readFile(input,'utf8'));
if(raw.type!=='FeatureCollection'||!Array.isArray(raw.features))throw Error('Expected official Overture GeoJSON FeatureCollection');
const metadata={source:'Overture Maps Foundation',release,documentation:'https://docs.overturemaps.org/',license:'https://docs.overturemaps.org/attribution/'};
await mkdir(out,{recursive:true});
let unique=new Map();
for(let i=0;i<raw.features.length;i+=25000){
 const features=raw.features.slice(i,i+25000);
 let rows;
 try {rows=parseRestaurantPack({metadata,features});} catch(e){if(e.message.includes('No geocoded restaurant records'))continue;throw e;}
 for(const p of rows){
  const key=[p.catalogId||p.name,p.address,p.lat,p.lng].join('|');
  unique.set(key,p);
 }
}
const groups=new Map();
for(const p of unique.values()){
 const key=(p.country+'-'+p.region).toUpperCase().replace(/[^A-Z0-9-]/g,'')||'UNKNOWN';
 if(!groups.has(key))groups.set(key,[]);
 groups.get(key).push(p);
}
for(const [region,rows] of groups){
 for(let i=0;i<rows.length;i+=25000){
  const path=join(out,'restaurants-'+region+'-'+(1+i/25000)+'.json');
  await writeFile(path,JSON.stringify({metadata,places:rows.slice(i,i+25000)}));
  console.log(path,Math.min(25000,rows.length-i));
 }
}
console.log(JSON.stringify({total:unique.size,regions:groups.size,release}));
if(!unique.size)process.exitCode=1;
