import test from 'node:test';import assert from 'node:assert/strict';import {readFileSync} from 'node:fs';import {scheduleStatus,formatWeekly} from '../app/src/main/assets/www/js/engine/tour-hours.js';import {discover,buildDiscovery} from '../app/src/main/assets/www/js/engine/tour-discovery.js';
const a=JSON.parse(readFileSync(new URL('../app/src/main/assets/www/data/tours/audit.json',import.meta.url),'utf8')).records,now=Date.parse('2026-12-12T15:00:00Z');
test('regular hours are dated, local and conservative',()=>{const r=a['T001:2'];assert.equal(scheduleStatus(r,6,720,now),'scheduled-open');assert.equal(scheduleStatus(r,1,720,now),'scheduled-closed');assert.equal(scheduleStatus(r,6,900,now),'scheduled-closed');assert.equal(scheduleStatus(r,6,880,now,45),'scheduled-closed');assert.equal(scheduleStatus(r,6,720,now+31*86400000),'unknown');assert.match(formatWeekly(r),/Mon: Closed/);});
test('conflicting and seasonal records cannot claim scheduled opening',()=>{for(const k of ['T001:9','T001:13','T112:14','T179:30','T047:18'])assert.equal(scheduleStatus(a[k],6,720,now),'unknown');});
test('scheduled-open filter excludes closed and unknown',()=>{const c=buildDiscovery([{id:'T001',title:'Pie',stops:[1,2,3].map(number=>({number,name:'Venue '+number,address:number+' Main St, Portland, ME 04101',dish:'Pie'}))}]);const r=discover(c,{mode:'stops',audit:a,hoursFilter:true,day:1,minute:720,now});assert.deepEqual(r.stops.map(v=>v.stop.number),[3]);});
test('U Street overnight service ends at 4 am on Saturday and Sunday only',()=>{
  const reviewed=Date.parse('2026-12-13T14:00:00Z');
  for (const id of ['T005:9','T197:22']) {
    for (const day of [6,0]) {
      assert.equal(scheduleStatus(a[id],day,239,reviewed),'scheduled-open');
      assert.equal(scheduleStatus(a[id],day,240,reviewed),'scheduled-closed');
    }
    assert.equal(scheduleStatus(a[id],1,90,reviewed),'scheduled-closed');
  }
  for (const id of ['T003:1','T061:8','T094:10','T156:20'])
    assert.equal(scheduleStatus(a[id],5,720,reviewed),'unknown');
});
