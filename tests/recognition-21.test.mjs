import test from 'node:test';
import assert from 'node:assert/strict';
import { localMatches,wordmarkEvidence,mergeRestaurantPacks,parseRestaurantPack,readEvidence } from '../app/src/main/assets/www/js/engine/recognition.js';
const location={name:'Richmond',region:'VA',country:'US',lat:37.54,lng:-77.44};
const p={name:'Moon Garden Kitchen',address:'123 Main St, Richmond, VA 23219',city:'Richmond',region:'VA',country:'US',lat:37.54,lng:-77.44,kind:'amenity:restaurant',provider:'regional data pack',websites:['moongarden.example'],phones:['8045550123']};
const b={...p,address:'500 Main St, Houston, TX 77001',city:'Houston',region:'TX',lat:29.76,lng:-95.37,phones:['7135550123']};
const store=(rows=[])=>({db:{places:[]},settings:{recognitionPack:rows}});
const empty={places:[],recipe:false,isFood:0,city:location};
test('chain website alone cannot choose a branch',()=>{
 assert.equal(localMatches({name:p.name},{text:'www.moongarden.example',userLoc:{lat:37.54,lng:-77.44}},store([p,b])).length,0);
 assert.equal(localMatches({name:p.name},{cityRef:location,text:'www.moongarden.example'},store([p,b]))[0].place.address,p.address);
});
test('branch phone number is indexed and independently read',()=>{
 assert.equal(localMatches({name:p.name},{text:'Call (804) 555-0123'},store([p,b]))[0].place.address,p.address);
 assert.equal(localMatches({name:p.name},{cityRef:{name:'Houston',region:'TX',country:'US'},text:'Call (804) 555-0123'},store([p,b])).some(x=>x.place.address===p.address),false);
});
test('wordmark in otherwise unrecognised screen text uses actual post location',()=>{
 const ctx={ocr:'MOON GARDEN KITCHEN\nOPEN DAILY',caption:'Richmond, VA'};
 const out=wordmarkEvidence(ctx,empty,store([p,b]));
 assert.equal(out.places[0].name,p.name);
 assert.equal(out.places[0].city,'Richmond');
 assert.equal(out.places[0].address,'');
 assert.equal(wordmarkEvidence(ctx,{...empty,city:null},store([p,b])).places.length,0);
 assert.equal(wordmarkEvidence(ctx,{...empty,recipe:true},store([p,b])).places.length,0);
});
test('wordmark cannot use the phone location to infer the video location',()=>{
 assert.equal(wordmarkEvidence({ocr:p.name,userCity:'Richmond, VA'},{...empty,city:null},store([p,b])).places.length,0);
});
test('regional imports combine and deduplicate without losing geography or contacts',()=>{
 const raw={metadata:{source:'Overture Maps Foundation',release:'fixture'},places:[p]};
 const one=parseRestaurantPack(raw);
 assert.equal(one[0].dataSource,'Overture Maps Foundation');
 const out=mergeRestaurantPacks(one,[{...one[0],phones:['8045550199']},b]);
 assert.equal(out.length,2);
 assert.equal(out[0].phones.length,2);
 assert.equal(out[1].region,'TX');
 assert.equal(one[0].phones.length,1);
});
test('index is reused for stable packs but picks up replaced arrays and corrected saved locations',()=>{
 const s=store([p,b]);const ctx={cityRef:location};
 assert.equal(localMatches({name:p.name},ctx,s).length,1);
 s.settings.recognitionPack=[b];
 assert.equal(localMatches({name:p.name},ctx,s).length,0);
 s.db.places=[{...p,match:{by:'picked'},recognitionAliases:['Moon Garden Cafe']}];
 assert.equal(localMatches({name:'Moon Garden Cafe'},ctx,s)[0].place.name,p.name);
});
