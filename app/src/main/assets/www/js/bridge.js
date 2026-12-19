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
  return callWithin(0, '', method, ...args);
}

// Shares are processed one at a time, so a phone step that never answers would
// freeze every share behind it. Automatic steps get a time limit; when it passes
// the step reports a failure and the pipeline moves on (a late answer is ignored).
// Steps that wait for the user (pickers, permission prompts, the post viewer) have none.
function callWithin(ms, slow, method, ...args) {
  return new Promise((resolve) => {
    const id = ++seq;
    let timer = null;
    pending.set(id, (v) => { clearTimeout(timer); resolve(v); });
    if (ms > 0) {
      timer = setTimeout(() => {
        if (pending.delete(id)) resolve({ ok: false, status: 0, timedOut: true, error: slow || 'The phone took too long to answer' });
      }, ms);
    }
    try { N[method](...args, id); } catch (e) { clearTimeout(timer); pending.delete(id); resolve({ ok: false, error: String(e && e.message || e) }); }
  });
}

export const LIMITS = Object.freeze({ ocrImage: 90000, ocrMedia: 240000, thumb: 30000, renderPage: 75000, httpExtra: 20000, location: 45000 });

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
  http: (req) => (N ? callWithin((req.timeoutMs || 30000) + LIMITS.httpExtra, 'The site took too long to answer', 'http', JSON.stringify(req)) : webHttp(req)),
  loadData: () => (N ? N.loadData() : lsGet('snowfood.db') || memory.db || ''),
  saveData: (s) => (N ? N.saveData(s) : (lsSet('snowfood.db', s) || ((memory.db = s), true))),
  getSecret: (k) => (N ? N.getSecret(k) : lsGet('snowfood.secret.' + k) || memory['s.' + k] || ''),
  setSecret: (k, v) => (N ? N.setSecret(k, v || '') : (lsSet('snowfood.secret.' + k, v || '') || ((memory['s.' + k] = v), true))),
  location: (opts = {}) => {
    if (N) return callWithin(opts.prompt ? 0 : LIMITS.location, 'Location took too long', 'getLocation', JSON.stringify(opts));
    return new Promise((resolve) => {
      if (!navigator.geolocation) return resolve({ ok: false, error: 'no location' });
      navigator.geolocation.getCurrentPosition(
        (p) => resolve({ ok: true, lat: p.coords.latitude, lng: p.coords.longitude, accuracy: p.coords.accuracy }),
        (e) => resolve({ ok: false, error: e.message }),
        { enableHighAccuracy: false, timeout: 15000, maximumAge: 300000 });
    });
  },
  speechReady: () => {try{return !!N&&!!N.speechReady();}catch{return false;}},
  prepareSpeech: () => N ? callWithin(300000,'Model download took too long','prepareSpeech') : Promise.resolve({ok:false,error:'Android required'}),
  removeSpeech: () => N ? callWithin(120000,'Model removal took too long','removeSpeech') : Promise.resolve({ok:false,error:'Android required'}),
  transcribeMedia: token => N ? callWithin(130000,'Offline audio reading took too long','transcribeMedia',token) : Promise.resolve({ok:false,error:'Android required'}),
  ocrMedia: (token) => (N ? callWithin(LIMITS.ocrMedia, 'Reading the video took too long; skipped it', 'ocrMedia', token) : Promise.resolve({ ok: false, error: 'OCR needs the Android app' })),
  ocrImage: (b64) => (N ? callWithin(LIMITS.ocrImage, 'Reading text on the cover took too long; skipped it', 'ocrImage', b64) : Promise.resolve({ ok: false, error: 'OCR needs the Android app' })),
  saveThumb: (id, b64) => (N ? callWithin(LIMITS.thumb, '', 'saveThumb', id, b64) : Promise.resolve({ ok: false })),
  uploadMedia: (req) => (N ? callWithin((req.timeoutMs || 180000) + LIMITS.httpExtra, 'Sending the video to Gemini took too long', 'uploadMedia', JSON.stringify(req)) : Promise.resolve({ ok: false, error: 'needs the Android app' })),
  pickMedia: () => (N ? call('pickMedia') : Promise.resolve({ ok: false, error: 'Pick media in the Android app' })),
  releaseMedia: (token) => { if (N) N.releaseMedia(token); },
  mediaThumb: (token) => (N ? callWithin(LIMITS.thumb, '', 'mediaThumb', token) : Promise.resolve({ ok: false })),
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
  renderPage: N ? (url, opts = {}) => callWithin(LIMITS.renderPage, 'Opening the post took too long', 'renderPage', JSON.stringify({ url, ...opts })) : null,
  openViewer: (url, mode = 'capture') => (N ? call('openViewer', JSON.stringify({ url, mode })) : (window.open(url, '_blank', 'noopener'), Promise.resolve({ ok: false, error: 'cancelled' }))),
  signinStatus: () => { try { return N ? JSON.parse(N.signinStatus()) : {}; } catch { return {}; } },
  clearSignins: () => (N ? call('clearSignins') : Promise.resolve({ ok: true })),
  setAlerts: (places, radiusM) => (N ? call('setAlerts', JSON.stringify(places), radiusM) : Promise.resolve({ ok: false, error: 'Alerts need the Android app' })),
  driveRadar: (on) => N ? call('driveRadar',on) : Promise.resolve({ok:false,error:'Android required'}),
  alertSettings: () => {if(N)N.alertSettings();},
  alertsStatus: () => (N ? call('alertsStatus') : Promise.resolve({ ok: false, enabled: false })),
  info: () => { try { return N ? JSON.parse(N.appInfo()) : { version: 'preview', versionCode: 0, platform: 'web' }; } catch { return { version: '?', platform: 'android' }; } },
  ready: () => { if (N) N.ready(); },
  exit: () => { if (N) N.exitApp(); },
};
