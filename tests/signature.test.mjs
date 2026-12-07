import test from 'node:test';
import assert from 'node:assert/strict';
import {cuisineIcon,placeCard,collectionMarkup,mapPreviewMarkup,collectionCover,swipeIntent,collectionFilter,platformGlyph} from '../app/src/main/assets/www/js/ui/signature.js';
import {createStore} from '../app/src/main/assets/www/js/store.js';
const p={id:'x',name:'Cafe <unsafe>',city:'Richmond',cuisine:'pizza',status:'want',sourceIds:['s'],dishes:[{name:'Pizza & cheese'}],lists:['l']};
const ctx={store:{source:()=>({thumb:'https://example.test/cover.jpg'}),settings:{units:'mi'}},distanceTo:()=>null};
test('signature cards escape content and show real source photo',()=>{const h=placeCard(ctx,p);assert.match(h,/Cafe &lt;unsafe&gt;/);assert.match(h,/Pizza &amp; cheese/);assert.match(h,/https:\/\/example.test\/cover.jpg/);assert.match(h,/data-act="open-place"/);});
test('collection and map use same existing saved IDs',()=>{assert.match(collectionMarkup(ctx,[p],'list'),/signature-collection list/);assert.match(mapPreviewMarkup(ctx,[p]),/data-id="x"/);assert.match(collectionCover(ctx,{id:'l',name:'List',emoji:'🍽'},[p]),/1 place/);});
test('untrusted photo URI falls back to local glyph',()=>{const h=placeCard({...ctx,store:{...ctx.store,source:()=>({thumb:'javascript:bad'})}},p);assert.doesNotMatch(h,/javascript:/);assert.match(h,/cover-fallback/);});
test('cuisine glyph fallback and gesture discriminate vertical scroll',()=>{assert.notEqual(cuisineIcon('pizza'),cuisineIcon('burgers'));assert.equal(cuisineIcon('unknown'),cuisineIcon('other'));assert.equal(swipeIntent(-100,15),true);assert.equal(swipeIntent(-100,100),false);});
test('collection layout is persistent without changing place data',()=>{let raw='';const n={loadData:()=>raw,saveData:v=>{raw=v;return true}};const s=createStore(n);s.load();s.setSetting('collectionLayout','list');s.flush();const b=createStore(n);b.load();assert.equal(b.settings.collectionLayout,'list');});

test('search finds venue, city, dish and cuisine without mutating collection',()=>{const places=[p];assert.deepEqual(collectionFilter(places,'pizza richmond'),[p]);assert.deepEqual(collectionFilter(places,'cheese'),[p]);assert.deepEqual(collectionFilter(places,'missing'),[]);assert.equal(places.length,1);});
test('platform icon uses local controlled symbol',()=>{assert.match(platformGlyph('tiktok'),/#i-play/);assert.match(platformGlyph('unknown'),/#i-share/);});
