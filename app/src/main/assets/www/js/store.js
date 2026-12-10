// All saved data lives in one JSON document on the phone (app-private storage,
// written atomically with rolling backups by the Android side).

import { emojiFor, cuisineById } from './data/food.js';
import { findSamePlace } from './engine/match.js';
import { normalizeTour, normalizeTours, tourId } from './engine/tours.js';

export const SCHEMA = 5;

export const DEFAULT_SETTINGS = {
  autoPin: true,
  units: 'mi',
  mapStyle: 'night',
  appearance: 'dark',
  placeSearch: 'photon',
  photonUrl: '',
  photonFallbackUrl: '',
  aiModel: '',
  useAi: true,
  alertRadiusM: 400,
  alertsOn: false,
  onboarded: false,
};

function blank() {
  return { schema: SCHEMA, places: [], sources: [], tours: [], lists: defaultLists(), settings: { ...DEFAULT_SETTINGS }, createdAt: Date.now() };
}

function defaultLists() {
  return [
    { id: 'l-date', name: 'Date night', emoji: '🕯️' },
    { id: 'l-trip', name: 'Road trip', emoji: '🚗' },
    { id: 'l-family', name: 'With the family', emoji: '👨‍👩‍👧' },
  ];
}

export function uid(prefix = 'x') {
  return prefix + '-' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
}

// Keep all surviving relationships symmetric and remove references to missing records.
function repairLinks(db){
  const places=new Map(db.places.map(p=>[p.id,p])), sources=new Map(db.sources.map(s=>[s.id,s]));
  const ids=(v,map)=>[...new Set((Array.isArray(v)?v:[]).filter(id=>map.has(id)))];
  for(const s of db.sources)s.placeIds=ids(s.placeIds,places);
  for(const p of db.places){p.sourceIds=ids(p.sourceIds,sources);for(const d of p.dishes)d.sourceIds=ids(d.sourceIds,sources);for(const d of p.dishes)p.sourceIds=[...new Set([...p.sourceIds,...d.sourceIds])];}
  for(const s of db.sources)for(const id of s.placeIds){const p=places.get(id);if(!p.sourceIds.includes(s.id))p.sourceIds.push(s.id);}
  for(const p of db.places)for(const id of p.sourceIds){const s=sources.get(id);if(!s.placeIds.includes(p.id))s.placeIds.push(p.id);}
}

export function createStore(native) {
  let db = blank();
  const listeners = new Set();
  let saveTimer = null;

  function load() {
    try {
      const raw = native.loadData();
      if (raw) db = migrate(JSON.parse(raw));
    } catch (e) {
      console.warn('Could not read saved data', e);
    }
    return db;
  }

  function migrate(d) {
    const out = { ...blank(), ...d };
    out.settings = { ...DEFAULT_SETTINGS, ...(d.settings || {}) };
    out.places = (d.places || []).map(fixPlace);
    out.sources = (d.sources || []).map((s) => ({ placeIds: [], review: [], notes: [], ...s, status: s.status === 'working' || s.status === 'queued' ? 'queued' : s.status }));
    out.tours = normalizeTours(d.tours);
    out.lists = d.lists && d.lists.length ? d.lists : defaultLists();
    repairLinks(out);
    out.schema = SCHEMA;
    return out;
  }

  function fixPlace(p) {
    return {
      dishes: [], notes: '', status: 'want', lists: [], sourceIds: [], verdict: null, rating: null, price: '', ...p,
      dishes: Array.isArray(p.dishes) ? p.dishes.filter(d=>d && typeof d.name==='string').map(d=>({...d,sourceIds:Array.isArray(d.sourceIds)?d.sourceIds:[]})) : [],
      sourceIds: Array.isArray(p.sourceIds)?p.sourceIds:[], lists:Array.isArray(p.lists)?p.lists:[],
      emoji: p.emoji || emojiFor(p.cuisine || p.cuisineText),
    };
  }

  function persist() {
    clearTimeout(saveTimer);
    saveTimer = setTimeout(flush, 250);
  }

  function flush() {
    clearTimeout(saveTimer);
    saveTimer = null;
    try { const result = native.saveData(JSON.stringify(db)); if (result === false) throw new Error('Storage rejected save'); return true; } catch (e) { console.warn('save failed', e); return false; }
  }

  function changed(what) {
    persist();
    for (const l of listeners) { try { l(what); } catch (e) { console.error(e); } }
  }

  const api = {
    load, flush,
    get db() { return db; },
    get settings() { return db.settings; },
    subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); },
    changed,

    setSetting(k, v) { db.settings[k] = v; changed('settings'); },

    place(id) { return db.places.find((p) => p.id === id) || null; },
    source(id) { return db.sources.find((s) => s.id === id) || null; },
    sourceByKey(key) { return key ? db.sources.find((s) => s.key === key) || null : null; },

    addSource(s) {
      const src = { id: uid('s'), createdAt: Date.now(), updatedAt: Date.now(), status: 'queued', placeIds: [], review: [], notes: [], ...s };
      db.sources.unshift(src);
      changed('sources');
      return src;
    },
    updateSource(id, patch) {
      const s = api.source(id);
      if (!s) return null;
      Object.assign(s, patch, { updatedAt: Date.now() });
      changed('sources');
      return s;
    },
    removeSource(id) {
      const s = api.source(id);
      db.sources = db.sources.filter((x) => x.id !== id);
      for (const p of db.places) {
        p.sourceIds = p.sourceIds.filter((x) => x !== id);
        for (const d of p.dishes) d.sourceIds = (d.sourceIds || []).filter((x) => x !== id);
      }
      changed('sources');
      return s;
    },

    addPlace(data) {
      const p = fixPlace({ id: uid('p'), createdAt: Date.now(), updatedAt: Date.now(), ...data });
      db.places.push(p);
      changed('places');
      return p;
    },
    updatePlace(id, patch) {
      const p = api.place(id);
      if (!p) return null;
      Object.assign(p, patch, { updatedAt: Date.now() });
      if ('cuisine' in patch && !('emoji' in patch)) p.emoji = emojiFor(p.cuisine || p.cuisineText);
      changed('places');
      return p;
    },
    removePlace(id) {
      db.places = db.places.filter((p) => p.id !== id);
      for (const s of db.sources) s.placeIds = (s.placeIds || []).filter((x) => x !== id);
      changed('places');
    },

    // Attach a video to a restaurant and merge its dishes.
    link(placeId, sourceId, dishes = []) {
      const p = api.place(placeId);
      const s = api.source(sourceId);
      if (!p) return;
      if (s && !p.sourceIds.includes(sourceId)) p.sourceIds.push(sourceId);
      if (s && !s.placeIds.includes(placeId)) s.placeIds.push(placeId);
      for (const raw of dishes) {
        const name = String(raw || '').trim();
        if (!name) continue;
        const hit = p.dishes.find((d) => d.name.toLowerCase() === name.toLowerCase());
        if (hit) { if (s && !hit.sourceIds.includes(sourceId)) hit.sourceIds.push(sourceId); }
        else p.dishes.push({ name: name.charAt(0).toUpperCase() + name.slice(1), tried: false, sourceIds: s ? [sourceId] : [] });
      }
      p.updatedAt = Date.now();
      changed('places');
    },

    saveTour(value) {
      const t=normalizeTour({...value,updatedAt:Date.now()});const before=db.tours;
      if(!before.some(x=>x.id===t.id)&&before.length>=500)throw Error('Tour limit reached');
      db.tours=before.some(x=>x.id===t.id)?before.map(x=>x.id===t.id?t:x):[t,...before];
      if(!flush()){db.tours=before;throw Error('Could not save tour');}changed('tours');return t;
    },
    removeTour(id){const before=db.tours;db.tours=before.filter(t=>t.id!==id);if(!flush()){db.tours=before;throw Error('Could not remove tour');}changed('tours');},
    addList(name, emoji) { const l = { id: uid('l'), name, emoji: emoji || '⭐' }; db.lists.push(l); changed('lists'); return l; },
    removeList(id) { db.lists = db.lists.filter((l) => l.id !== id); for (const p of db.places) p.lists = p.lists.filter((x) => x !== id); changed('lists'); },

    replaceAll(next) {
      const before=db;
      const candidate=migrate(JSON.parse(JSON.stringify(next)));
      // A backup does not contain app-private media files. Never queue stale tokens.
      for(const src of candidate.sources) {
        if(src.mediaToken) {
          src.mediaToken=null;
          if(src.status==='queued') {
            src.status='review';
            src.notes=[...(Array.isArray(src.notes)?src.notes:[]),'Local media must be shared again after restore.'];
          }
        }
      }
      db=candidate;
      if(!flush()){db=before;throw new Error('Restore could not be saved; previous map retained in memory. Keep the original backup.');}
      for(const l of listeners){try{l('all');}catch(e){console.error(e);}}
      return true;
    },
    mergeBackup(other) {
      const before=db;
      db=JSON.parse(JSON.stringify(db));
      try {
      const m=migrate(JSON.parse(JSON.stringify(other)));
      const sourceMap=new Map(), placeMap=new Map(), listMap=new Map();
      let added=0;
      const unique=(items,prefix)=>{let id;do{id=uid(prefix);}while(items.some(x=>x.id===id));return id;};
      for(const l of m.lists){
        const existing=db.lists.find(x=>x.name===l.name&&x.emoji===l.emoji);
        const id=existing?.id||(db.lists.some(x=>x.id===l.id)?unique(db.lists,'l'):l.id);
        listMap.set(l.id,id);if(!existing)db.lists.push({...l,id});
      }
      for(const s of m.sources){
        const existing=db.sources.find(x=>(s.key&&x.key===s.key)||(s.url&&x.url===s.url&&x.platform===s.platform));
        const id=existing?.id||(db.sources.some(x=>x.id===s.id)?unique(db.sources,'s'):s.id);
        sourceMap.set(s.id,id);
        if(!existing){db.sources.push({...s,id,placeIds:[],mediaToken:null});added++;}
      }
      for(const p of m.places){
        const existing=findSamePlace(db.places,p);
        const id=existing?.id||(db.places.some(x=>x.id===p.id)?unique(db.places,'p'):p.id);
        placeMap.set(p.id,id);
        const srcs=p.sourceIds.map(x=>sourceMap.get(x)).filter(Boolean);
        const lists=p.lists.map(x=>listMap.get(x)).filter(Boolean);
        const dishes=p.dishes.map(d=>({...d,sourceIds:d.sourceIds.map(x=>sourceMap.get(x)).filter(Boolean)}));
        if(!existing){db.places.push({...p,id,sourceIds:srcs,lists,dishes});added++;}
        else {
          existing.sourceIds=[...new Set([...existing.sourceIds,...srcs])];
          existing.lists=[...new Set([...existing.lists,...lists])];
          for(const d of dishes){const hit=existing.dishes.find(x=>x.name.toLowerCase()===d.name.toLowerCase());if(hit){hit.sourceIds=[...new Set([...hit.sourceIds,...d.sourceIds])];hit.tried=hit.tried||d.tried;}else existing.dishes.push(d);}
        }
      }
      for(const s of m.sources){const dest=db.sources.find(x=>x.id===sourceMap.get(s.id));if(dest)dest.placeIds=[...new Set([...dest.placeIds,...s.placeIds.map(x=>placeMap.get(x)).filter(Boolean)])];}
      for(const t of m.tours){const same=db.tours.find(x=>x.id===t.id);if(same&&JSON.stringify(same)===JSON.stringify(t))continue;if(db.tours.length>=500)break;db.tours.push(same?{...t,id:tourId()}:t);added++;}
      repairLinks(db);
      if(!flush())throw new Error('Merge could not be saved; previous map retained in memory.');
      for(const l of listeners){try{l('all');}catch(e){console.error(e);}}
      return added;
      } catch(e){db=before;throw e;}
    },
    clearAll() { const settings = db.settings; db = blank(); db.settings = { ...settings }; changed('all'); flush(); },
  };
  return api;
}

export function placeCuisineLabel(p) {
  if (p.cuisine) { const c = cuisineById(p.cuisine); if (c) return c.label; }
  return p.cuisineText || '';
}
