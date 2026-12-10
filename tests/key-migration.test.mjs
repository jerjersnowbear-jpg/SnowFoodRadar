import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../app/src/main/assets/www/js/store.js';
import {backupJson,parseBackup} from '../app/src/main/assets/www/js/ui/exports.js';

function fixture(){
 let saved='',fail=false;
 const store=createStore({loadData:()=>saved,saveData:v=>{if(fail)return false;saved=v;return true;}});
 store.load();return {store,saved:()=>saved,fail:()=>{fail=true;}};
}
function legacy(){
 return {schema:5,places:[{id:'p1',name:'Example BBQ',lat:37.54,lng:-77.43,status:'been',notes:'Try brisket',rating:5,lists:['l-trip'],sourceIds:['s1'],dishes:[{name:'Brisket',tried:true,sourceIds:['s1']}]}],sources:[{id:'s1',url:'https://example.com/video',platform:'web',status:'pinned',placeIds:['p1'],notes:[]},{id:'s2',status:'queued',mediaToken:'old-file',placeIds:[],notes:[]}],lists:[{id:'l-trip',name:'Road trip',emoji:'🚗'}],settings:{alertsOn:false}};
}
test('old shared-key backup restores into a clean private-key installation data store',()=>{
 const f=fixture();const text=backupJson(legacy(),{version:'0.5.2'});
 assert.equal(f.store.replaceAll(parseBackup(text)),true);
 const db=JSON.parse(f.saved());assert.equal(db.places.length,1);assert.equal(db.sources.length,2);
 assert.equal(db.places[0].notes,'Try brisket');assert.equal(db.places[0].rating,5);assert.equal(db.places[0].dishes[0].tried,true);
 assert.deepEqual(db.places[0].sourceIds,['s1']);assert.deepEqual(db.sources[0].placeIds,['p1']);assert.equal(db.lists[0].id,'l-trip');
 assert.equal(db.sources[1].mediaToken,null);assert.equal(db.sources[1].status,'review');
});
test('duplicate IDs in external backup are rejected before restore',()=>{
 const b=legacy();b.sources.push({...b.sources[0]});assert.throws(()=>parseBackup(JSON.stringify(b)),/duplicate/);
});
test('failed replacement preserves previous in-memory and saved records',()=>{
 const f=fixture();f.store.addPlace({id:'original',name:'Original'});f.store.flush();const before=f.saved();f.fail();
 assert.throws(()=>f.store.replaceAll(legacy()),/could not be saved/);assert.ok(f.store.place('original'));assert.equal(f.saved(),before);
});
test('failed merge rolls back previous records',()=>{
 const f=fixture();f.store.addPlace({id:'original',name:'Original'});f.store.flush();const before=f.saved();f.fail();
 assert.throws(()=>f.store.mergeBackup(legacy()),/could not be saved/);assert.equal(f.store.db.places.length,1);assert.equal(f.saved(),before);
});
