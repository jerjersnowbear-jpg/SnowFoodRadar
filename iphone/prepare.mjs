import fs from 'node:fs/promises';
import path from 'node:path';
import {build} from 'esbuild';
const from='../app/src/main/assets/www',to='www';
await fs.rm(to,{recursive:true,force:true});await fs.cp(from,to,{recursive:true});
await build({entryPoints:['bridge-ios.mjs'],bundle:true,format:'esm',platform:'browser',target:'safari16',outfile:to+'/js/bridge.js'});
await fs.writeFile(to+'/js/ios-start.js',"import {initIOS} from './bridge.js'; await initIOS(); await import('./main.js');");
async function change(p,fn){const full=path.join(to,p);let s=await fs.readFile(full,'utf8');await fs.writeFile(full,fn(s));}
await change('index.html',s=>s.replace('src="js/main.js"','src="js/ios-start.js"').replace('interactive-widget=resizes-content','').replace("worker-src 'self' blob:","worker-src 'self' blob:"));
await change('js/main.js',s=>s.replace('Pick <b>Crave Radar</b>. The first time it may be under <b>More</b>: press and hold it and choose <b>Pin</b> so it is always first.','Copy the post link. Open Crave Radar, tap Videos, and paste it.').replace('if (!native.available) return;','if (!native.available || native.ios) return;'));
await change('js/ui/screens/nearby.js',s=>s.replace('function alertsHtml(ctx) {','function alertsHtml(ctx) { if(ctx.native.ios)return \'<div class="card muted small">iPhone preview: nearby search works while the app is open. Background restaurant alerts are not enabled in this build.</div>\';'));
await change('js/ui/screens/you.js',s=>s.replace('<div class="card" style="margin-top:10px">\n        <h3>✨ AI that watches your videos</h3>','${ctx.native.ios ? \'<div class="card muted small">Optional AI and secure key storage are planned for a later iPhone build.</div>\' : `<div class="card" style="margin-top:10px">\n        <h3>✨ AI that watches your videos</h3>').replace('      ${FEATURES.metaSignIn','      ` }\n      ${FEATURES.metaSignIn'));
await change('js/ui/screens/inbox.js',s=>s.replace("if (!ctx.native.available) { toast('Pick screenshots and videos in the Android app'); return; }","if (ctx.native.ios || !ctx.native.available) { toast('Direct media import is not available in this iPhone preview. Paste a post link instead.'); return; }"));
for(const p of ['js/ui/screens/you.js','js/ui/screens/nearby.js','js/main.js','js/ui/screens/inbox.js']){await build({entryPoints:[to+'/'+p],bundle:false,write:false,format:'esm',logLevel:'error'});}
console.log('Shared UI, data catalog and iOS bridge prepared.');
