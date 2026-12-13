// All saved data lives in one JSON document on the phone (app-private storage,
// written atomically with rolling backups by the Android side).

import { emojiFor, cuisineById } from './data/food.js';
import { mergePlaceData } from './engine/duplicates.js';

export const SCHEMA = 5;

export const DEFAULT_SETTINGS = {
  autoPin: true,
  askLess: true, // pin the most likely match instead of asking (see engine/match.js decideRelaxed)
  units: 'mi',
  mapStyle: 'night',
  placeSearch: 'photon',
  photonUrl: '',
  aiModel: '',
  useAi: true,
  alertRadiusM: 1600,
  alertLiked: true,
  alertsOn: false,
  onboarded: false,
};

function blank() {
  return { schema: SCHEMA, places: [], sources: [], lists: defaultLists(), settings: { ...DEFAULT_SETTINGS }, createdAt: Date.now() };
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

export function createStore(native) {
  let db = blank();
  const listeners = new Set();
  let saveTimer = null;
  let saveError = false;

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
    out.lists = d.lists && d.lists.length ? d.lists : defaultLists();
    out.schema = SCHEMA;
    return out;
  }

  function fixPlace(p) {
    return {
      dishes: [], notes: '', status: 'want', lists: [], sourceIds: [], verdict: null, rating: null, price: '', ...p,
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
    try {
      if (native.saveData(JSON.stringify(db)) === false) throw Error('Device storage rejected the saved map');
      saveError = false;
      return true;
    } catch (e) {
      saveError = true;
      console.warn('save failed', e);
      return false;
    }
  }

  function changed(what) {
    persist();
    for (const l of listeners) { try { l(what); } catch (e) { console.error(e); } }
  }

  const api = {
    load, flush,
    get db() { return db; },
    get saveError() { return saveError; },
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
    mergePlaces(keepId,removeId) {
      const a=api.place(keepId),b=api.place(removeId);if(!a||!b)throw Error('Restaurant no longer exists');
      const merged=mergePlaceData(a,b);
      for(const s of db.sources){if((s.placeIds||[]).includes(removeId)){s.placeIds=[...new Set(s.placeIds.map(id=>id===removeId?keepId:id))];if(!merged.sourceIds.includes(s.id))merged.sourceIds.push(s.id);}}
      for(const id of merged.sourceIds){const s=api.source(id);if(s&&!s.placeIds.includes(keepId))s.placeIds.push(keepId);}
      if(Array.isArray(db.settings.customTours))db.settings.customTours=db.settings.customTours.map(t=>({...t,refs:[...new Set(t.refs.map(k=>k==='P:'+removeId?'P:'+keepId:k))]}));
      if(db.settings.tourVisited?.['P:'+removeId]){db.settings.tourVisited['P:'+keepId]=true;delete db.settings.tourVisited['P:'+removeId];}
      Object.assign(a,merged);db.places=db.places.filter(p=>p.id!==removeId);changed('all');flush();return a;
    },
    removePlace(id) {
      if(Array.isArray(db.settings.customTours))db.settings.customTours=db.settings.customTours.map(t=>({...t,refs:t.refs.filter(k=>k!=='P:'+id)}));
      if(db.settings.tourVisited)delete db.settings.tourVisited['P:'+id];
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

    addList(name, emoji) { const l = { id: uid('l'), name, emoji: emoji || '⭐' }; db.lists.push(l); changed('lists'); return l; },
    removeList(id) { db.lists = db.lists.filter((l) => l.id !== id); for (const p of db.places) p.lists = p.lists.filter((x) => x !== id); changed('lists'); },

    // Restoring a backup swaps the map, videos, lists and food tour progress;
    // every other setting on this phone stays as it is.
    replaceAll(next) {
      const { tourVisited, tourFavorites, customTours, ...rest } = next;
      const settings = { ...db.settings };
      if (tourVisited) settings.tourVisited = { ...tourVisited };
      if (tourFavorites) settings.tourFavorites = { ...tourFavorites };
      if (customTours) settings.customTours=customTours;
      db = migrate({ ...rest, settings });
      changed('all');
      flush();
    },
    mergeBackup(other) {
      const m = migrate({ ...other, tourVisited: undefined, tourFavorites:undefined,customTours:undefined });
      if(other.customTours){const own=db.settings.customTours||[];db.settings.customTours=[...own,...other.customTours.filter(t=>!own.some(x=>x.id===t.id))].slice(0,100);}
      if (other.tourFavorites) db.settings.tourFavorites = { ...(db.settings.tourFavorites||{}), ...other.tourFavorites };
      if (other.tourVisited) db.settings.tourVisited = { ...(db.settings.tourVisited || {}), ...other.tourVisited };
      const listIds = new Set(db.lists.map((l) => l.id));
      for (const l of other.lists || []) if (l && l.id && !listIds.has(l.id)) {db.lists.push(l);listIds.add(l.id);}
      const sourcesById = new Map(db.sources.map(s=>[s.id,s]));
      const sourcesByKey = new Map(db.sources.filter(s=>s.key).map(s=>[s.key,s]));
      const placesById = new Map(db.places.map(p=>[p.id,p]));
      let added = 0;
      // Remap duplicate source IDs from the imported backup to the existing
      // local source, retaining all references in newly restored places.
      const sourceMap=new Map();
      for(const s of m.sources){
        const existing=sourcesById.get(s.id)||(s.key&&sourcesByKey.get(s.key));
        if(existing){sourceMap.set(s.id,existing.id);existing.placeIds=[...new Set([...(existing.placeIds||[]),...(s.placeIds||[])])];}
        else{db.sources.push(s);sourcesById.set(s.id,s);if(s.key)sourcesByKey.set(s.key,s);sourceMap.set(s.id,s.id);added++;}
      }
      for(const p of m.places){
        const mapIds=ids=>[...new Set((ids||[]).map(id=>sourceMap.get(id)||id))];
        p.sourceIds=mapIds(p.sourceIds);
        p.dishes=(p.dishes||[]).map(d=>({...d,sourceIds:mapIds(d.sourceIds)}));
        if(!placesById.has(p.id)){db.places.push(p);placesById.set(p.id,p);added++;}
        else{const old=placesById.get(p.id);old.sourceIds=[...new Set([...(old.sourceIds||[]),...p.sourceIds])];for(const d of p.dishes){const hit=old.dishes.find(x=>x.name.toLowerCase()===d.name.toLowerCase());if(hit){hit.sourceIds=[...new Set([...(hit.sourceIds||[]),...d.sourceIds])];hit.tried=!!(hit.tried||d.tried);}else if(old.dishes.length<60)old.dishes.push(d);}}
      }
      // Rebuild bidirectional relationships; dangling references are not useful.
      const pids=new Set(db.places.map(p=>p.id)),sids=new Set(db.sources.map(s=>s.id));
      for(const p of db.places){p.sourceIds=(p.sourceIds||[]).filter(id=>sids.has(id));for(const d of p.dishes||[])d.sourceIds=(d.sourceIds||[]).filter(id=>sids.has(id));}
      for(const s of db.sources){s.placeIds=[...new Set((s.placeIds||[]).filter(id=>pids.has(id)))];for(const id of s.placeIds){const p=placesById.get(id);if(!p.sourceIds.includes(s.id))p.sourceIds.push(s.id);}}
      for(const p of db.places)for(const id of p.sourceIds){const s=sourcesById.get(id);if(!s.placeIds.includes(p.id))s.placeIds.push(p.id);}
      changed('all');
      flush();
      return added;
    },
    clearAll() { const {customTours,tourVisited,tourFavorites,tourPoints,placeSearchCache,...settings}=db.settings; db = blank(); db.settings = { ...settings }; changed('all'); flush(); },
  };
  return api;
}

export function placeCuisineLabel(p) {
  if (p.cuisine) { const c = cuisineById(p.cuisine); if (c) return c.label; }
  return p.cuisineText || '';
}
