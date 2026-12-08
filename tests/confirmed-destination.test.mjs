import test from 'node:test';
import assert from 'node:assert/strict';
import {confirmationCount,savedAddressEntries,addressDirections} from '../app/src/main/assets/www/js/ui/saved-destinations.js';
import {savedAddressCard} from '../app/src/main/assets/www/js/ui/screens/inbox.js';
const w={name:'Old Towne Perks',address:'404B N Sycamore St, Petersburg, VA 23803'};
const source={id:'s',status:'review',platform:'tiktok',url:'https://www.tiktok.com/@creator/video/123',review:[{want:w,addressAccepted:true},{want:{name:'Unknown'}}]};
test('old accepted addresses count as saved without waiting on a provider',()=>{
 assert.equal(confirmationCount([{...source,review:[source.review[0]]}]),0);
 assert.equal(confirmationCount([source]),1);
 assert.equal(savedAddressEntries([source]).length,1);
});
test('confirmed address card has directions, original video and edit without pending warning',()=>{
 const h=savedAddressCard(savedAddressEntries([source])[0]);
 assert.match(h,/✓ Saved/);assert.match(h,/404B N Sycamore St/);assert.match(h,/Directions/);assert.match(h,/Watch/);
 assert.doesNotMatch(h,/pending|Confirm place|coordinate/i);
});
test('directions use the confirmed street, never invented coordinates',()=>{
 assert.equal(new URL(addressDirections(w)).searchParams.get('destination'),w.address);
 assert.equal(addressDirections({}), '');
});
