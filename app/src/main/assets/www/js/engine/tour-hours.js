// Weekly hours are transcribed only from dated, independently reviewed evidence.
// They are not a real-time opening guarantee. Holiday/seasonal changes are not inferred.
const DAYS=['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
const validMinute=m=>Number.isInteger(m)&&m>=0&&m<=1440;
export function scheduleStatus(record,day,minute,now=Date.now(),stay=0){
 if(!record?.weekly||!Number.isInteger(day)||day<0||day>6||!validMinute(minute)||minute===1440||!Number.isFinite(stay)||stay<0)return 'unknown';
 const date=Date.parse(record.checked+'T00:00:00Z');
 if(!Number.isFinite(date)||date>now||now-date>30*86400000)return 'unknown';
 if(!/^Active(?: with schedule restrictions)?$/.test(record.status||''))return 'unknown';
 const intervals=record.weekly[DAYS[day]];
 if(!Array.isArray(intervals)||!intervals.every(r=>Array.isArray(r)&&r.length===2&&validMinute(r[0])&&validMinute(r[1])&&r[0]<r[1]))return 'unknown';
 return intervals.some(([a,b])=>minute>=a&&minute<b&&minute+stay<=b)?'scheduled-open':'scheduled-closed';
}
export function formatWeekly(record){
 if(!record?.weekly)return '';
 const fmt=m=>{const h=Math.floor(m/60)%24;return (h%12||12)+':'+String(m%60).padStart(2,'0')+(h<12?' AM':' PM');};
 return DAYS.map(d=>{const r=record.weekly[d];return d+': '+(Array.isArray(r)?r.length?r.map(([a,b])=>fmt(a)+' to '+fmt(b)).join(', '):'Closed':'Unknown');}).join(' · ');
}
