// Backups and exports: JSON (full restore), KML (Google My Maps / Google Earth), CSV (spreadsheets).

import { placeCuisineLabel } from '../store.js';

const xml = (s) => String(s ?? '').replace(/[<>&"']/g, (c) => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;', '"': '&quot;', "'": '&apos;' }[c]));

function sourcesOf(db, p) {
  return p.sourceIds.map((id) => db.sources.find((s) => s.id === id)).filter(Boolean);
}

export function backupJson(db, appInfo) {
  return JSON.stringify({ app: 'SnowFood Radar', appVersion: appInfo?.version || '', exportedAt: new Date().toISOString(), ...db }, null, 1);
}

export function parseBackup(text) {
  const j = JSON.parse(text);
  if (!j || !Array.isArray(j.places) || !Array.isArray(j.sources)) throw new Error('This is not a SnowFood Radar backup');
  if(j.schema != null && (!Number.isInteger(j.schema)||j.schema<1||j.schema>5))throw new Error('Unsupported backup schema');
  for(const [label,items] of [['restaurant',j.places],['source',j.sources],['list',j.lists||[]]]){
    if(!Array.isArray(items))throw new Error('Invalid '+label+' records');
    const ids=new Set();
    for(const item of items){
      if(!item||typeof item.id!=='string'||!item.id.trim()||ids.has(item.id))throw new Error('Invalid or duplicate '+label+' ID');
      ids.add(item.id);
    }
  }
  return j;
}

export function kml(db) {
  const folder = (title, list) => `<Folder><name>${xml(title)}</name>${list.map((p) => {
    const srcs = sourcesOf(db, p);
    const desc = [
      placeCuisineLabel(p),
      p.address,
      p.dishes.length ? 'Order: ' + p.dishes.map((d) => d.name + (d.tried ? ' (tried)' : '')).join(', ') : '',
      p.notes ? 'Notes: ' + p.notes : '',
      ...srcs.filter((s) => s.url).map((s) => `${s.platform}: ${s.url}`),
    ].filter(Boolean).join('\n');
    return `<Placemark><name>${xml(p.emoji + ' ' + p.name)}</name><styleUrl>#${p.status}</styleUrl><description>${xml(desc)}</description><Point><coordinates>${p.lng},${p.lat},0</coordinates></Point></Placemark>`;
  }).join('')}</Folder>`;
  const want = db.places.filter((p) => p.status !== 'been' && p.lat != null);
  const been = db.places.filter((p) => p.status === 'been' && p.lat != null);
  return `<?xml version="1.0" encoding="UTF-8"?>
<kml xmlns="http://www.opengis.net/kml/2.2"><Document><name>SnowFood Radar</name>
<Style id="want"><IconStyle><color>ffb1d654</color></IconStyle></Style>
<Style id="been"><IconStyle><color>ff47b5ff</color></IconStyle></Style>
${folder('Want to go', want)}
${folder('Been there', been)}
</Document></kml>`;
}

export function csv(db) {
  const q = (v) => {
    let s = String(v ?? '');
    if(typeof v==='string' && /^(?:[\s\uFEFF]*[=+\-@]|[\t\r\n])/.test(s)) s="'"+s;
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  const rows = [['Name', 'Status', 'Cuisine', 'Address', 'City', 'Latitude', 'Longitude', 'Dishes', 'Videos', 'Links', 'Notes', 'Would go back', 'Stars']];
  for (const p of db.places) {
    const srcs = sourcesOf(db, p);
    rows.push([p.name, p.status === 'been' ? 'Been there' : 'Want to go', placeCuisineLabel(p), p.address, p.city, p.lat, p.lng,
      p.dishes.map((d) => d.name).join('; '), srcs.length, srcs.map((s) => s.url).filter(Boolean).join(' '), p.notes, p.verdict || '', p.rating || '']);
  }
  return rows.map((r) => r.map(q).join(',')).join('\n');
}

export function directionsUrl(p) {
  return `https://www.google.com/maps/dir/?api=1&destination=${p.lat},${p.lng}`;
}

export function mapsSearchUrl(name, near) {
  return 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([name, near].filter(Boolean).join(' '));
}
