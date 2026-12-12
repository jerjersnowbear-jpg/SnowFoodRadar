// Run: node tools/catalog-review.mjs 50 > review-queue.json
// Generates a prioritized, deduplicated queue. It does not claim that a URL response proves operation.
import {readFileSync} from 'node:fs';
const root=new URL('../app/src/main/assets/www/data/tours/',import.meta.url);
const read=f=>JSON.parse(readFileSync(new URL(f,root),'utf8'));
const audit=read('audit.json'), index=[...read('index-1.json'),...read('index-2.json')];
const venues=new Map();
for(const tour of [...new Set(index.map(t=>t.file))].flatMap(read)){
  for(const s of tour.stops){
    const k=[s.name,s.address].map(x=>x.trim().toLowerCase()).join('|');
    const record=venues.get(k)||{name:s.name,address:s.address,operating:s.operating,menu:s.menu,notes:[],stops:[],reviewed:[],priority:0};
    const id=tour.id+':'+s.number,review=audit.records[id];
    record.stops.push(id);
    if(review) record.reviewed.push(id);
    if(s.notes&&!record.notes.includes(s.notes))record.notes.push(s.notes);
    if(/closed|seasonal|limited|holiday|reservation|airport|security|preorder|prepay|relocat|call ahead|event|hours/i.test(s.notes||''))record.priority=2;
    venues.set(k,record);
  }
}
const queue=[...venues.values()].filter(v=>v.reviewed.length<v.stops.length).sort((a,b)=>b.priority-a.priority||b.stops.length-a.stops.length||a.name.localeCompare(b.name));
console.log(JSON.stringify({remainingDistinctVenues:queue.length,reviewedEntries:Object.keys(audit.records).length,queue:queue.slice(0,Math.max(1,Math.min(500,Number(process.argv[2])||50)))},null,2));
