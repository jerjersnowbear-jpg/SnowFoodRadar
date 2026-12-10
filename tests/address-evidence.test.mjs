import test from 'node:test';
import assert from 'node:assert/strict';
import {analyzeText} from '../app/src/main/assets/www/js/engine/extract.js';
import {featureToPlace,scoreCandidate,decide} from '../app/src/main/assets/www/js/engine/match.js';

const p=featureToPlace({geometry:{coordinates:[-77.02874,38.91696]},properties:{name:"Ben's Chili Bowl",osm_type:'N',osm_id:1,osm_key:'amenity',osm_value:'restaurant',street:'U Street Northwest',housenumber:'1213',city:'Washington',state:'District of Columbia',countrycode:'US',postcode:'20009'}});
test('one-letter street in source tag is complete address evidence',()=>{
 const location="Ben’s Chili Bowl, 1213 U St NW, Washington, DC 20009";
 const want=analyzeText({location}).places[0];
 assert.equal(want.address,'1213 U St NW, Washington, DC 20009');
 const decision=decide([{place:p,...scoreCandidate(want,p,{cityRef:want.cityRef,text:location})}]);
 assert.equal(decision.auto,true,decision.why);
});
test('same source tag with a conflicting street number is not auto-pinned',()=>{
 const location="Ben’s Chili Bowl, 1215 U St NW, Washington, DC 20009";
 const want=analyzeText({location}).places[0];
 const decision=decide([{place:p,...scoreCandidate(want,p,{cityRef:want.cityRef,text:location})}]);
 assert.equal(decision.auto,false);
});
