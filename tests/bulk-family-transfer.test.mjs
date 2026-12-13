import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../app/src/main/assets/www/js/store.js';
import {backupJson,parseBackup} from '../app/src/main/assets/www/js/ui/exports.js';
test('1,000-place family transfer retains dishes and bidirectional links and is idempotent',()=>{
 let saved='';const store=createStore({loadData:()=>saved,saveData:s=>{saved=s;return true}});
 store.load();
 const places=Array.from({length:1000},(_,i)=>({id:'p-'+i,name:'Fixture '+i,address:i+' Test Street',lat:38+i/10000,lng:-77,sourceIds:['s-'+i],dishes:[{name:'Test dish',sourceIds:['s-'+i]}]}));
 const sources=places.map((p,i)=>({id:'s-'+i,key:'fixture-'+i,url:'https://example.com/'+i,placeIds:[p.id],status:'pinned'}));
 const pack=parseBackup(backupJson({places,sources,lists:[],settings:{}}));
 assert.equal(store.mergeBackup(pack),2000);
 assert.equal(store.mergeBackup(pack),0);
 assert.equal(store.db.places.length,1000);assert.equal(store.db.sources.length,1000);
 for(const p of store.db.places){const source=store.source(p.sourceIds[0]);assert.deepEqual(source.placeIds,[p.id]);assert.deepEqual(p.dishes[0].sourceIds,[source.id]);}
 const restored=createStore({loadData:()=>saved});restored.load();assert.equal(restored.db.places.length,1000);
});
test('duplicate source keys within one transfer collapse to one source',()=>{
 const store=createStore({loadData:()=>'',saveData:()=>true});store.load();
 store.mergeBackup({places:[{id:'p-1',name:'Fixture',sourceIds:['s-2']}],sources:[{id:'s-1',key:'same'},{id:'s-2',key:'same',placeIds:['p-1']}],lists:[]});
 assert.equal(store.db.sources.length,1);assert.deepEqual(store.place('p-1').sourceIds,['s-1']);assert.deepEqual(store.source('s-1').placeIds,['p-1']);
});
