import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createStore} from '../app/src/main/assets/www/js/store.js';
const root=new URL('../app/src/main/assets/www/',import.meta.url);
const read=p=>readFileSync(new URL(p,root),'utf8');
function luminance(hex){let a=hex.match(/[a-f\d]{2}/gi).map(x=>parseInt(x,16)/255).map(x=>x<=.04045?x/12.92:((x+.055)/1.055)**2.4);return .2126*a[0]+.7152*a[1]+.0722*a[2]}
function contrast(a,b){let x=luminance(a),y=luminance(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)}
test('refresh palette meets normal text contrast for primary text, secondary text and main buttons',()=>{
 for(const [a,b] of [['f4f7f1','11191a'],['b4c5bd','192525'],['a0b2a9','192525'],['09261b','62dfb2'],['172b23','f7f6f0'],['476055','fffefa'],['536e60','fffefa'],['ffffff','08744f']])assert.ok(contrast(a,b)>=4.5,a+' '+b);
});
test('appearance defaults to existing dark look and persists in backups',()=>{
 let raw='';const native={loadData:()=>raw,saveData:v=>{raw=v;return true}};
 const a=createStore(native);a.load();assert.equal(a.settings.appearance,'dark');a.setSetting('appearance','light');a.flush();const b=createStore(native);b.load();assert.equal(b.settings.appearance,'light');
});
test('refresh stylesheet is local and preserves the original base stylesheet',()=>{
 const html=read('index.html');assert.ok(html.indexOf('css/app.css')<html.indexOf('css/refresh.css'));assert.doesNotMatch(read('css/refresh.css'),/@import|https?:\/\//);
});
test('review retains original video and primary save actions with troubleshooting collapsed',()=>{
 const s=read('js/ui/screens/review.js');assert.match(s,/review-source/);assert.match(s,/Watch it again/);assert.match(s,/data-act="save-review-details"/);assert.match(s,/<details id="review-help"/);
});
