#!/usr/bin/env node
// Evidence-extraction benchmark only. Live link access, OCR and map verification
// must be tested separately. Input is a manually verified JSONL corpus.
import { readFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { readEvidence } from '../app/src/main/assets/www/js/engine/recognition.js';
import { normName } from '../app/src/main/assets/www/js/engine/match.js';
import { canonicalUrl, platformOf } from '../app/src/main/assets/www/js/engine/links.js';
const file=process.argv[2];if(!file)throw Error('Provide a labelled real-post JSONL file');
const corpus=(await readFile(file,'utf8')).split(/\r?\n/).filter(Boolean).map(JSON.parse);
const seen=new Set();let hits=0,extra=0,miss=0;const ms=[],failures=[];
for(const r of corpus){
 const u=new URL(r.url),key=canonicalUrl(u.href);
 if(u.protocol!=='https:'||!['tiktok','instagram','facebook','youtube'].includes(platformOf(u.href))||seen.has(key)||!r.expectedName||!r.verifiedBy||(!r.caption&&!r.ocr&&!r.transcript&&!r.location))throw Error('Invalid, unlabelled, or duplicate post: '+r.url);
 seen.add(key);
 const t=performance.now(),p=readEvidence({caption:r.caption,ocr:r.ocr,transcript:r.transcript,location:r.location,pageText:r.pageText}).places;ms.push(performance.now()-t);
 const ok=p.some(x=>normName(x.name)===normName(r.expectedName)&&(!r.expectedCity||normName(x.city)===normName(r.expectedCity))&&(!r.expectedRegion||normName(x.region)===normName(r.expectedRegion)));
 if(ok)hits++;else {miss++;failures.push({url:r.url,expected:r.expectedName,actual:p.map(x=>x.name)});}
 extra+=p.length-(ok?1:0);
}
ms.sort((a,b)=>a-b);
console.log(JSON.stringify({scope:'labelled evidence extraction, not end-to-end map accuracy',posts:corpus.length,meets500:corpus.length>=500,hits,miss,extra,recall:hits/(hits+miss||1),precision:hits/(hits+extra||1),p50ms:ms[Math.floor(ms.length*.5)]||0,p95ms:ms[Math.min(ms.length-1,Math.floor(ms.length*.95))]||0,failures},null,2));
if(corpus.length<500)process.exitCode=2;
