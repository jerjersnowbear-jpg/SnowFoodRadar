export function stopAssessment(audit,tour,stop,now=Date.now()) {
  const record=audit?.records?.[tour.id+':'+stop.number];
  if(!record)return {reviewed:false,label:'Not independently rechecked',warning:true,checked:stop.checked,findings:'Original catalog evidence only. Confirm hours before visiting.',source:stop.operating,second:''};
  const date=Date.parse(record.checked+'T00:00:00Z'),stale=!Number.isFinite(date)||now-date>30*86400000||date>now;
  return {...record,reviewed:true,label:record.status+' (as of '+record.checked+')',warning:stale||record.status!=='Active',stale};
}
export function catalogReviewStats(audit){const n=Object.keys(audit?.records||{}).length;return {reviewed:n,remaining:Math.max(0,6000-n),total:6000};}
