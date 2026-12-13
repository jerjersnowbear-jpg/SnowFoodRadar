import test from 'node:test';
import assert from 'node:assert/strict';
import {createStore} from '../app/src/main/assets/www/js/store.js';
test('failed storage write is exposed and can be retried without losing in-memory map',()=>{
 let reject=true,saved='';
 const store=createStore({loadData:()=>saved,saveData:s=>{if(reject)return false;saved=s;return true;}});
 store.load();const p=store.addPlace({name:'Recovery fixture'});
 assert.equal(store.flush(),false);assert.equal(store.saveError,true);assert.equal(store.place(p.id).name,'Recovery fixture');
 reject=false;assert.equal(store.flush(),true);assert.equal(store.saveError,false);
 const restored=createStore({loadData:()=>saved});restored.load();assert.equal(restored.place(p.id).name,'Recovery fixture');
});
