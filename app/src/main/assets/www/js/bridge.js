// One door to the phone. In the Android app, window.SnowNative is provided by
// the Java side; in a desktop browser preview we fall back to web APIs so the
// interface can still be explored.

const N = typeof window !== 'undefined' ? window.SnowNative : undefined;
const pending = new Map();
let seq = 0;

if (typeof window !== 'undefined') {
  window.__snowResolve = (id, payload) => {
    const p = pending.get(id);
    if (!p) return;
    pending.delete(id);
    let v = payload;
    if (typeof payload === 'string') { try { v = JSON.parse(payload); } catch { v = { ok: false, error: 'bad native reply' }; } }
    p(v);
  };
}

function call(method, ...args) {
  return new Promise((resolve) => {
    const id = ++seq;
    const interactive = ['openViewer','pickMedia','openFile','saveFile','getLocation','clearSignins'].includes(method);
    const timeout = interactive ? 600000 : ['ocrMedia','uploadMedia'].includes(method) ? 240000 : 90000;
    const timer = setTimeout(() => { pending.delete(id); resolve({ok:false,error:method+' timed out'}); },timeout);
    const done = (v) => { clearTimeout(timer); resolve(v); };
    pending.set(id, done);
    try { N[method](...args, id); } catch (e) { pending.delete(id); done({ ok: false, error: String(e && e.message || e) }); }
  });
}

function lsGet(k) { try { return localStorage.getItem(k); } catch { return null; } }
function lsSet(k, v) { try { localStorage.setItem(k, v); return true; } catch { return false; } }
const memory = {};

async function webHttp(req) {
  try {
    const r = await fetch(req.url, { method: req.method || 'GET', headers: Object.fromEntries(Object.entries(req.headers || {}).filter(([k]) => !/user-agent/i.test(k))), body: req.body || undefined });
    const ct = r.headers.get('content-type') || '';
    let body;
    if (req.as === 'base64') {
      const buf = new Uint8Array(await r.arrayBuffer());
      let s = '';
      for (let i = 0; i < buf.length; i += 0x8000) s += String.fromCharCode(...buf.subarray(i, i + 0x8000));
      body = btoa(s);
    } else body = await r.text();
    return { ok: r.ok, status: r.status, url: r.url || req.url, contentType: ct, body };
  } catch (e) {
    return { ok: false, status: 0, error: 'blocked or offline in browser preview', url: req.url };
  }
}

export const native = {
  available: !!N,
  http: (req) => (N ? call('http', JSON.stringify(req)) : webHttp(req)),
  loadData: () => (N ? N.loadData() : lsGet('snowfood.db') || memory.db || ''),
  saveData: (s) => (N ? N.saveData(s) : (lsSet('snowfood.db', s) || ((memory.db = s), true))),
  getSecret: (k) => (N ? N.getSecret(k) : lsGet('snowfood.secret.' + k) || memory['s.' + k] || ''),
  setSecret: (k, v) => (N ? N.setSecret(k, v || '') : (lsSet('snowfood.secret.' + k, v || '') || ((memory['s.' + k] = v), true))),
  location: (opts = {}) => {
    if (N) return call('getLocation', JSON.stringify(opts));
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve({ ok: false, error: 'no location' });
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ ok: true, lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
        (e) => resolve({ ok: false, error: e.message }),
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
    });
  },
  ocrMedia: (token) => (N ? call('ocrMedia', token) : Promise.resolve({ ok: false, error: 'OCR needs the Android app' })),
  ocrImage: (b64) => (N ? call('ocrImage', b64) : Promise.resolve({ ok: false, error: 'OCR needs the Android app' })),
  saveThumb: (id, b64) => (N ? call('saveThumb', id, b64) : Promise.resolve({ ok: false })),
  uploadMedia: (req) => (N ? call('uploadMedia', JSON.stringify(req)) : Promise.resolve({ ok: false, error: 'needs the Android app' })),
  pickMedia: () => (N ? call('pickMedia') : Promise.resolve({ ok: false, error: 'Pick media in the Android app' })),
  releaseMedia: (token) => { if (N) N.releaseMedia(token); },
  mediaThumb: (token) => (N ? call('mediaThumb', token) : Promise.resolve({ ok: false })),
  saveFile: (name, mime, text) => {
    if (N) return call('saveFile', name, mime, text);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([text], { type: mime }));
    a.download = name;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
    return Promise.resolve({ ok: true });
  },
  openFile: (mime) => {
    if (N) return call('openFile', mime);
    return new Promise((resolve) => {
      const i = document.createElement('input');
      i.type = 'file';
      i.accept = mime;
      i.onchange = async () => { const f = i.files[0]; resolve(f ? { ok: true, name: f.name, text: await f.text() } : { ok: false }); };
      i.click();
    });
  },
  openExternal: (url) => { if (N) N.openExternal(url); else window.open(url, '_blank', 'noopener'); },
  share: (text, subject) => {
    if (N) return N.shareText(text, subject || '');
    if (navigator.share) navigator.share({ text, title: subject }).catch(() => {});
    else navigator.clipboard?.writeText(text);
  },
  haptic: (kind) => { try { if (N) N.haptic(kind || 'tick'); else navigator.vibrate?.(kind === 'success' ? [10, 40, 18] : 8); } catch { /* ignore */ } },
  // Read a post in a hidden browser view so captions that need JavaScript show up.
  renderPage: N ? (url, opts = {}) => call('renderPage', JSON.stringify({ url, ...opts })) : null,
  openViewer: (url, mode = 'capture') => (N ? call('openViewer', JSON.stringify({ url, mode })) : (window.open(url, '_blank', 'noopener'), Promise.resolve({ ok: false, error: 'cancelled' }))),
  signinStatus: () => { try { return N ? JSON.parse(N.signinStatus()) : {}; } catch { return {}; } },
  clearSignins: () => (N ? call('clearSignins') : Promise.resolve({ ok: true })),
  setAlerts: (places, radiusM) => (N ? call('setAlerts', JSON.stringify(places), radiusM) : Promise.resolve({ ok: false, error: 'Alerts need the Android app' })),
  alertsStatus: () => (N ? call('alertsStatus') : Promise.resolve({ ok: false, enabled: false })),
  info: () => { try { return N ? JSON.parse(N.appInfo()) : { version: 'preview', versionCode: 0, platform: 'web' }; } catch { return { version: '?', platform: 'android' }; } },
  ready: () => { if (N) N.ready(); },
  exit: () => { if (N) N.exitApp(); },
};
