// The street map: OpenFreeMap vector tiles (free, no key) rendered by MapLibre,
// with emoji pins, clusters, an optional heat map and a route line.
// If the tiles can't load (offline), falls back to the bundled world outline.

/* global maplibregl */
import { esc } from './dom.js';

const STYLES = {
  night: 'https://tiles.openfreemap.org/styles/positron',
  day: 'https://tiles.openfreemap.org/styles/liberty',
};
const EMPTY = { type: 'FeatureCollection', features: [] };

export function nightify(style) {
  const C = { bg: '#0B1419', land: '#0E1B21', water: '#0D2733', green: '#0F201C', building: '#13232B', road: '#1C2B33', major: '#26363E', motorway: '#3A3527', casing: '#0B1419', rail: '#1B2A31', border: '#2E4A55', label: '#8FA6AE', city: '#C9D6D9', roadLabel: '#6F858D', waterLabel: '#4E7F8F' };
  for (const L of style.layers || []) {
    const sl = L['source-layer'] || '';
    const id = L.id || '';
    L.paint = L.paint || {};
    L.layout = L.layout || {};
    if (L.type === 'background') L.paint['background-color'] = C.bg;
    else if (L.type === 'fill') {
      delete L.paint['fill-pattern'];
      let c = C.land;
      if (sl === 'water' || /water|ocean|lake/.test(id)) c = C.water;
      else if (sl === 'park' || sl === 'landcover' || /park|wood|grass|forest|green|cemetery/.test(id)) c = C.green;
      else if (sl === 'building' || /building/.test(id)) c = C.building;
      else if (sl === 'aeroway') c = C.building;
      L.paint['fill-color'] = c;
      L.paint['fill-outline-color'] = c;
    } else if (L.type === 'fill-extrusion') {
      L.paint['fill-extrusion-color'] = C.building;
      L.paint['fill-extrusion-opacity'] = 0.6;
    } else if (L.type === 'line') {
      delete L.paint['line-pattern'];
      let c = C.road;
      if (sl === 'waterway' || /water|river|stream/.test(id)) c = C.water;
      else if (sl === 'boundary' || /boundary|admin/.test(id)) c = C.border;
      else if (/casing|outline/.test(id)) c = C.casing;
      else if (/rail|transit|subway/.test(id)) c = C.rail;
      else if (/motorway|trunk/.test(id)) c = C.motorway;
      else if (/primary|secondary/.test(id)) c = C.major;
      L.paint['line-color'] = c;
    } else if (L.type === 'symbol') {
      if (sl === 'poi' || sl === 'aerodrome_label' || sl === 'mountain_peak' || sl === 'housenumber') { L.layout.visibility = 'none'; continue; }
      let c = C.label;
      if (sl === 'place' && /city|capital|town|state|country/.test(id)) c = C.city;
      else if (sl === 'transportation_name') c = C.roadLabel;
      else if (sl === 'water_name' || /water/.test(id)) c = C.waterLabel;
      L.paint['text-color'] = c;
      L.paint['text-halo-color'] = C.bg;
      L.paint['text-halo-width'] = 1.3;
      if (L.layout['icon-image']) L.paint['icon-opacity'] = 0.35;
    } else if (L.type === 'circle') {
      L.paint['circle-color'] = C.label;
    } else if (L.type === 'raster' || L.type === 'hillshade') {
      L.layout.visibility = 'none';
    }
  }
  return style;
}

function dayTweak(style) {
  for (const L of style.layers || []) {
    if (L['source-layer'] === 'poi' && L.type === 'symbol') { L.paint = L.paint || {}; L.paint['icon-opacity'] = 0.55; L.paint['text-opacity'] = 0.7; }
  }
  return style;
}

function offlineStyle() {
  return {
    version: 8,
    sources: { world: { type: 'geojson', data: 'data/world.geojson' } },
    layers: [
      { id: 'bg', type: 'background', paint: { 'background-color': '#0B1419' } },
      { id: 'land', type: 'fill', source: 'world', paint: { 'fill-color': '#13252E' } },
      { id: 'coast', type: 'line', source: 'world', paint: { 'line-color': '#2E4A55', 'line-width': 1 } },
    ],
  };
}

async function loadStyle(mode) {
  try {
    const ctl = new AbortController();
    const t = setTimeout(() => ctl.abort(), 9000);
    const r = await fetch(STYLES[mode] || STYLES.night, { signal: ctl.signal });
    clearTimeout(t);
    if (!r.ok) throw new Error('style ' + r.status);
    const s = await r.json();
    return { style: mode === 'day' ? dayTweak(s) : nightify(s), offline: false };
  } catch (e) {
    return { style: offlineStyle(), offline: true };
  }
}

export function webglAvailable() {
  try {
    const c = document.createElement('canvas');
    return !!(c.getContext('webgl2') || c.getContext('webgl'));
  } catch { return false; }
}

export function createMapView({ container, onSelect, onOffline, initial }) {
  let map = null;
  let markers = new Map();
  let fc = EMPTY;
  let selected = null;
  let heatOn = false;
  let routeData = EMPTY;
  let me = null;
  let mode = 'night';
  let offline = false;
  let raf = 0;
  let labelSignature = '';
  const LABEL_MIN_ZOOM = 14;
  let readyResolve;
  const ready = new Promise((r) => { readyResolve = r; });

  function addLayers() {
    if (!map.getSource('places')) {
      map.addSource('places', { type: 'geojson', data: fc, cluster: true, clusterRadius: 46, clusterMaxZoom: 13 });
      map.addLayer({ id: 'places-hit', type: 'circle', source: 'places', paint: { 'circle-radius': 2, 'circle-opacity': 0 } });
    }
    if (!map.getSource('heat')) {
      map.addSource('heat', { type: 'geojson', data: fc });
      map.addLayer({
        id: 'heat', type: 'heatmap', source: 'heat', layout: { visibility: heatOn ? 'visible' : 'none' },
        paint: {
          'heatmap-weight': ['coalesce', ['get', 'w'], 1],
          'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 0, 0.7, 12, 1.8],
          'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 0, 12, 8, 26, 14, 44],
          'heatmap-opacity': 0.85,
          'heatmap-color': ['interpolate', ['linear'], ['heatmap-density'], 0, 'rgba(84,214,177,0)', 0.25, 'rgba(84,214,177,0.45)', 0.55, '#FFB547', 0.85, '#FF6B5A', 1, '#FFD9D2'],
        },
      }, 'places-hit');
    }
    if (!map.getSource('route')) {
      map.addSource('route', { type: 'geojson', data: routeData });
      map.addLayer({ id: 'route', type: 'line', source: 'route', layout: { 'line-cap': 'round' }, paint: { 'line-color': '#54D6B1', 'line-width': 4, 'line-opacity': 0.85, 'line-dasharray': [1.4, 1.4] } });
    }
  }

  function pinEl(p) {
    const el = document.createElement('div');
    el.className = 'pin' + (p.status === 'been' ? ' been' : '') + (p.id === selected ? ' sel' : '');
    // No count badge on pins: "saved from N videos" is spelled out on the spot's page.
    el.innerHTML = esc(p.emoji || '🍽️');
    if (typeof p.name === 'string' && p.name.trim()) {
      const label = document.createElement('span');
      label.className = 'pin-name';
      label.textContent = p.name;
      label.setAttribute('aria-hidden', 'true');
      Object.assign(label.style, {
        position: 'absolute', left: 'calc(100% + 8px)', top: '50%',
        transform: 'translateY(-50%)', visibility: 'hidden', pointerEvents: 'none',
        maxWidth: '180px', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap',
        font: '700 12px/16px var(--body, sans-serif)', color: '#F4FAF8',
        background: '#10222a', border: '1px solid #52666d', borderRadius: '5px',
        padding: '3px 6px', boxShadow: '0 2px 6px rgba(0,0,0,.35)',
      });
      el.appendChild(label);
    }
    el.setAttribute('role', 'button');
    el.setAttribute('aria-label', p.name || 'Saved spot');
    el.tabIndex = 0;
    el.addEventListener('click', (e) => { e.stopPropagation(); onSelect(p.id); });
    el.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); e.stopPropagation(); onSelect(p.id); } });
    return el;
  }

  // A marker is reused only while everything drawn on it is unchanged, so new
  // pins appear without the existing ones blinking.
  function markerKey(p, coords) {
    if (p.cluster) return `c${p.cluster_id}:${p.point_count}@${coords[0]},${coords[1]}`;
    return `p${p.id}|${p.status}|${p.emoji}|${p.hype}|${p.name}@${coords[0]},${coords[1]}`;
  }

  function clusterEl(p, coords) {
    const el = document.createElement('div');
    el.className = 'cluster' + (p.point_count >= 25 ? ' big' : '');
    el.textContent = p.point_count_abbreviated || p.point_count;
    el.addEventListener('click', async (e) => {
      e.stopPropagation();
      const src = map.getSource('places');
      try {
        const z = await new Promise((resolve, reject) => {
          const ret = src.getClusterExpansionZoom(p.cluster_id, (err, zz) => (err ? reject(err) : resolve(zz)));
          if (ret && typeof ret.then === 'function') ret.then(resolve, reject);
        });
        map.easeTo({ center: coords, zoom: Math.min(z + 0.3, 17) });
      } catch { map.easeTo({ center: coords, zoom: map.getZoom() + 2 }); }
    });
    return el;
  }

  // DOM labels work with both online styles and the offline map (no glyph server).
  // Reserve space for every visible icon before placing names, selected spot first.
  function syncLabels() {
    const center = map.getCenter();
    const sig = JSON.stringify([map.getZoom(), center.lng, center.lat,
      container.clientWidth, container.clientHeight, selected, [...markers.keys()]]);
    if (sig === labelSignature) return;
    labelSignature = sig;
    const entries = [...markers].map(([key, marker]) => {
      const el = marker.getElement();
      return { key, el, label: el.querySelector('.pin-name') };
    });
    if (map.getZoom() < LABEL_MIN_ZOOM || heatOn) {
      for (const e of entries) if (e.label) e.label.style.visibility = 'hidden';
      return;
    }
    const viewport = container.getBoundingClientRect();
    const intersects = (a, b, gap = 3) => a.left < b.right + gap && a.right > b.left - gap &&
      a.top < b.bottom + gap && a.bottom > b.top - gap;
    const occupied = [];
    const candidates = [];
    for (const e of entries) {
      const r = e.el.getBoundingClientRect();
      if (!intersects(r, viewport, 0)) {
        if (e.label) e.label.style.visibility = 'hidden';
        continue;
      }
      occupied.push(r);
      if (e.label) candidates.push(e);
    }
    candidates.sort((a, b) => Number(b.key.startsWith('p' + selected + '|')) -
      Number(a.key.startsWith('p' + selected + '|')) || a.key.localeCompare(b.key));
    for (const e of candidates) {
      const r = e.label.getBoundingClientRect();
      const fits = r.width > 0 && r.left >= viewport.left + 4 && r.right <= viewport.right - 4 &&
        r.top >= viewport.top + 4 && r.bottom <= viewport.bottom - 4 &&
        !occupied.some(box => intersects(r, box));
      e.label.style.visibility = fits ? 'visible' : 'hidden';
      if (fits) occupied.push(r);
    }
  }

  function sync() {
    raf = 0;
    if (!map || !map.getSource('places') || !map.isSourceLoaded('places')) return;
    const next = new Map();
    for (const f of map.querySourceFeatures('places')) {
      const p = f.properties;
      const coords = f.geometry.coordinates;
      const key = markerKey(p, coords);
      if (next.has(key)) continue;
      let m = markers.get(key);
      if (!m) {
        const el = p.cluster ? clusterEl(p, coords) : pinEl(p);
        m = new maplibregl.Marker({ element: el, anchor: p.cluster ? 'center' : 'bottom', offset: p.cluster ? [0, 0] : [0, -6] }).setLngLat(coords).addTo(map);
      }
      next.set(key, m);
    }
    for (const [k, m] of markers) if (!next.has(k)) m.remove();
    markers = next;
    syncLabels();
  }
  const schedule = () => { if (!raf) raf = requestAnimationFrame(sync); };

  function clearMarkers() { for (const m of markers.values()) m.remove(); markers = new Map(); labelSignature = ''; }

  async function init() {
    if (!webglAvailable()) { onOffline('This phone could not start the map view. Your spots are still in Nearby and Videos.'); return; }
    mode = initial?.mode || 'night';
    const { style, offline: off } = await loadStyle(mode);
    offline = off;
    map = new maplibregl.Map({
      container, style,
      center: initial?.center || [-77.03, 38.9], zoom: initial?.zoom ?? 3.2,
      attributionControl: { compact: true }, dragRotate: false, pitchWithRotate: false, touchPitch: false,
      maxPitch: 0, fadeDuration: 150,
    });
    map.touchZoomRotate.disableRotation();
    map.on('style.load', () => { addLayers(); schedule(); });
    map.on('render', schedule);
    map.on('click', () => onSelect(null));
    map.on('error', (e) => { if (e && e.error && /Failed to fetch|NetworkError|AJAXError/.test(String(e.error.message || e.error))) onOffline(null, true); });
    if (offline) onOffline('Offline map: country outlines only. Street detail returns when you are online.');
    map.on('load', () => { addLayers(); schedule(); readyResolve(map); });
  }

  function toFeatures(places) {
    return {
      type: 'FeatureCollection',
      features: places.filter((p) => p.lat != null).map((p) => ({
        type: 'Feature', geometry: { type: 'Point', coordinates: [p.lng, p.lat] },
        properties: { id: p.id, emoji: p.emoji, status: p.status, hype: p.sourceIds.length, name: p.name, w: 1 + Math.min(4, p.sourceIds.length) * 0.5 },
      })),
    };
  }

  return {
    init, ready,
    get map() { return map; },
    get offline() { return offline; },
    setPlaces(places) {
      fc = toFeatures(places);
      if (!map) return;
      // No clearMarkers() here: sync() keeps unchanged pins and swaps only what changed.
      map.getSource('places')?.setData(fc);
      map.getSource('heat')?.setData(fc);
      schedule();
    },
    select(id, { fly = true, zoom = 15.2 } = {}) {
      selected = id;
      for (const [k, m] of markers) if (k.startsWith('p')) m.getElement().classList.toggle('sel', id != null && k.startsWith('p' + id + '|'));
      schedule();
      if (id && fly && map) {
        const f = fc.features.find((x) => x.properties.id === id);
        if (f) map.flyTo({ center: f.geometry.coordinates, zoom: Math.max(map.getZoom(), zoom), offset: [0, -120], speed: 1.4 });
      }
    },
    fit(places, pad = 70) {
      if (!map) return;
      const pts = places.filter((p) => p.lat != null);
      if (!pts.length) return;
      if (pts.length === 1) { map.flyTo({ center: [pts[0].lng, pts[0].lat], zoom: 14 }); return; }
      const b = new maplibregl.LngLatBounds();
      for (const p of pts) b.extend([p.lng, p.lat]);
      map.fitBounds(b, { padding: { top: pad + 90, bottom: pad, left: pad, right: pad }, maxZoom: 15, duration: 900 });
    },
    flyTo(lat, lng, zoom = 13) { map?.flyTo({ center: [lng, lat], zoom }); },
    setMe(loc) {
      if (!map || !loc) return;
      if (!me) { const el = document.createElement('div'); el.className = 'me-dot'; me = new maplibregl.Marker({ element: el }).setLngLat([loc.lng, loc.lat]).addTo(map); }
      else me.setLngLat([loc.lng, loc.lat]);
    },
    setRoute(coords) {
      routeData = coords ? { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: { type: 'LineString', coordinates: coords }, properties: {} }] } : EMPTY;
      map?.getSource('route')?.setData(routeData);
    },
    setHeat(on) {
      heatOn = on;
      labelSignature = '';
      schedule();
      if (map && map.getLayer('heat')) map.setLayoutProperty('heat', 'visibility', on ? 'visible' : 'none');
    },
    async setMode(m) {
      if (!map || m === mode) return;
      mode = m;
      const { style, offline: off } = await loadStyle(m);
      offline = off;
      clearMarkers();
      map.setStyle(style);
    },
    center() { const c = map.getCenter(); return { lat: c.lat, lng: c.lng }; },
    resize() { map?.resize(); },
  };
}
