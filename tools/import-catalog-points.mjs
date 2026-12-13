// Run: node tools/import-catalog-points.mjs evidence.json
// Input: {schema:1,points:[{name,address,lat,lng,precision,source,checked}]}
// Use only licensed, independently reviewed entrance/rooftop/surveyed point data.
// This tool performs structural/geographic checks, not an independent source audit.
import {readFileSync,writeFileSync} from 'node:fs';
import {validateCatalogPoints} from '../app/src/main/assets/www/js/engine/catalog-points.js';
const root=new URL('../app/src/main/assets/www/data/tours/',import.meta.url);
const read=f=>JSON.parse(readFileSync(new URL(f,root),'utf8'));
if(!process.argv[2])throw Error('Supply an evidence JSON file');
const index=[...read('index-1.json'),...read('index-2.json')],tours=[...new Set(index.map(t=>t.file))].flatMap(read);
const raw=JSON.parse(readFileSync(process.argv[2],'utf8'));
if(raw?.schema!==1||!Array.isArray(raw.points))throw Error('Invalid coordinate evidence pack');
const existing=read('coordinates.json');
// New verified batches must not erase previous evidence. Conflicts fail closed.
const result=validateCatalogPoints({schema:1,points:[...existing.points,...raw.points]},tours);
if(result.rejected.length){console.error(JSON.stringify(result.rejected,null,2));throw Error('Rejected entries; correct input before publishing');}
writeFileSync(new URL('coordinates.json',root),JSON.stringify({schema:1,points:result.points},null,2)+'\n');
console.log(JSON.stringify({accepted:result.coverage,totalDistinctVenues:result.totalVenues}));
