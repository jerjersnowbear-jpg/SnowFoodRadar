import test from 'node:test';
import assert from 'node:assert/strict';
import {exclusion,registrar} from '../app/src/main/assets/www/js/engine/radar.js';
const place={id:'a',status:'want',lat:37.2,lng:-77.4};
test('only confirmed, valid saved pins qualify',()=>{
  assert.equal(exclusion(place,{}),'');
  for(const patch of [{sample:true},{lat:null},{lat:91},{lng:-181},{lng:NaN},{id:''},{match:{guess:true}},{match:{branchGuess:true}},{status:'been',verdict:'no'}])
    assert.ok(exclusion({...place,...patch},{}));
  const liked={...place,status:'been',verdict:'yes'};
  assert.equal(exclusion(liked,{}),'');
  assert.ok(exclusion(liked,{alertLiked:false}));
});
test('permission check waits for native response and newer setup wins',async()=>{
  const events=[];
  let release;
  const register=registrar(()=>new Promise(resolve=>{events.push('write');release=resolve}),x=>events.push(x));
  const first=register();
  await Promise.resolve();
  const second=register(), latest=register();
  assert.deepEqual(events,['write']);
  release('stale');
  await first;
  await second;
  await Promise.resolve();
  assert.deepEqual(events,['write','write']);
  release('ready');
  assert.equal(await latest,'ready');
  assert.deepEqual(events,['write','write','ready']);
});
test('registration recovers after failure',async()=>{
  let tries=0;
  const register=registrar(async()=>{if(!tries++)throw Error('offline');return 'ok'},()=>{});
  await assert.rejects(register());
  assert.equal(await register(),'ok');
});
