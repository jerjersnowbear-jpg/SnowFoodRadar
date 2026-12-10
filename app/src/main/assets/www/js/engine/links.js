// Link handling: find URLs in shared text, identify the platform, build a stable
// key for de-duplication, and read coordinates out of map links.

const URL_RE = /https?:\/\/[^\s<>"'`]+/gi;

export function findUrls(text) {
  const out = [];
  const seen = new Set();
  for (const m of String(text || '').matchAll(URL_RE)) {
    let u = m[0].replace(/[),.!?;:\]}>…]+$/u, '');
    // Unbalanced trailing ")" from markdown-ish text.
    if (u.endsWith(')') && !u.includes('(')) u = u.slice(0, -1);
    try {
      const parsed = new URL(u);
      if (parsed.username || parsed.password) continue;
      if (!seen.has(u)) { seen.add(u); out.push(u); }
    } catch { /* not a URL */ }
  }
  return out;
}

function host(u) {
  try { return new URL(u).hostname.toLowerCase().replace(/^www\.|^m\.|^mobile\.|^web\./, ''); } catch { return ''; }
}

function hostIs(h, root) { return h === root || h.endsWith('.' + root); }

export const PLATFORMS = {
  tiktok: { label: 'TikTok', color: '#25F4EE' },
  instagram: { label: 'Instagram', color: '#E1306C' },
  facebook: { label: 'Facebook', color: '#1877F2' },
  youtube: { label: 'YouTube', color: '#FF0033' },
  gmaps: { label: 'Google Maps', color: '#34A853' },
  applemaps: { label: 'Apple Maps', color: '#A8A29A' },
  yelp: { label: 'Yelp', color: '#D32323' },
  web: { label: 'Web', color: '#A8A29A' },
  media: { label: 'Screenshot / video', color: '#F2A93B' },
  manual: { label: 'Added by hand', color: '#A8A29A' },
};

export function platformOf(u) {
  const h = host(u);
  if (!h) return 'web';
  if (hostIs(h, 'tiktok.com')) return 'tiktok';
  if (hostIs(h, 'instagram.com') || h === 'instagr.am') return 'instagram';
  if (hostIs(h, 'facebook.com') || hostIs(h, 'fb.watch') || hostIs(h, 'fb.com') || h === 'fb.me') return 'facebook';
  if (hostIs(h, 'youtube.com') || h === 'youtu.be') return 'youtube';
  if (isGoogleMapsUrl(u)) return 'gmaps';
  if (h === 'maps.apple.com' || h === 'maps.apple') return 'applemaps';
  if (hostIs(h, 'yelp.com') || h === 'yelp.to') return 'yelp';
  return 'web';
}

export function isGoogleMapsUrl(u) {
  try {
    const p = new URL(u);
    const h = p.hostname.toLowerCase();
    if (h === 'maps.google.com' || /^maps\.google\.[a-z.]+$/.test(h)) return true;
    if (/(^|\.)google\.[a-z.]+$/.test(h) && p.pathname.startsWith('/maps')) return true;
    return h === 'maps.app.goo.gl' || (h === 'goo.gl' && p.pathname.startsWith('/maps'));
  } catch { return false; }
}

// Links that only redirect somewhere else and must be resolved before parsing.
export function isShortLink(u) {
  const h = host(u);
  let path = '';
  try { path = new URL(u).pathname; } catch { return false; }
  if (h === 'vm.tiktok.com' || h === 'vt.tiktok.com') return true;
  if (hostIs(h, 'tiktok.com') && /^\/t\//.test(path)) return true;
  if (h === 'fb.watch' || h === 'fb.me') return true;
  if (hostIs(h, 'facebook.com') && /^\/share\//.test(path)) return true;
  if (hostIs(h, 'instagram.com') && /^\/share\//.test(path)) return true;
  if (h === 'maps.app.goo.gl' || (h === 'goo.gl' && path.startsWith('/maps'))) return true;
  if (h === 'yelp.to') return true;
  return false;
}

const TRACKING = new Set(['igsh', 'igshid', 'fbclid', 'si', '_t', '_r', 'mibextid', 'is_from_webapp', 'sender_device', 'share_app_id',
  'share_item_id', 'share_link_id', 'source', 'feature', 'rdid', 'share', 'sharer_id', 'u_code', 'preview_pb', 'tt_from', 'refer', 'ref']);

// Stable identity for a post so the same video shared twice links to one record.
export function contentKey(u) {
  let p;
  try { p = new URL(u); } catch { return null; }
  const plat = platformOf(u);
  const path = p.pathname.replace(/\/+$/, '');
  let m;
  if (plat === 'tiktok') {
    if ((m = path.match(/\/(?:video|photo)\/(\d{8,})/))) return 'tiktok:' + m[1];
    if ((m = path.match(/\/v\/(\d{8,})/))) return 'tiktok:' + m[1];
    return 'tiktok:' + path.toLowerCase();
  }
  if (plat === 'instagram') {
    if ((m = path.match(/\/(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,})/))) return 'instagram:' + m[1];
    return 'instagram:' + path.toLowerCase();
  }
  if (plat === 'youtube') {
    if (p.hostname === 'youtu.be') return 'youtube:' + path.slice(1);
    if ((m = path.match(/\/(?:shorts|embed|live)\/([A-Za-z0-9_-]{6,})/))) return 'youtube:' + m[1];
    if (p.searchParams.get('v')) return 'youtube:' + p.searchParams.get('v');
    return 'youtube:' + path.toLowerCase();
  }
  if (plat === 'facebook') {
    if (p.searchParams.get('v')) return 'facebook:' + p.searchParams.get('v');
    if ((m = path.match(/\/(?:reel|reels|videos|watch)\/(?:[^/]+\/)?(\d{6,})/))) return 'facebook:' + m[1];
    if ((m = path.match(/\/(\d{8,})$/))) return 'facebook:' + m[1];
    if (p.searchParams.get('story_fbid')) return 'facebook:' + p.searchParams.get('story_fbid');
    return 'facebook:' + path.toLowerCase();
  }
  return plat + ':' + canonicalUrl(u);
}

export function canonicalUrl(u) {
  try {
    const p = new URL(u);
    p.hash = '';
    for (const k of [...p.searchParams.keys()]) {
      const kl = k.toLowerCase();
      if (kl.startsWith('utm_') || TRACKING.has(kl)) p.searchParams.delete(k);
    }
    p.hostname = p.hostname.toLowerCase();
    let s = p.toString();
    if (s.endsWith('?')) s = s.slice(0, -1);
    return s;
  } catch { return u; }
}

// Pull the TikTok video id or Instagram shortcode, for oEmbed/embed URLs.
export function instagramShortcode(u) {
  const m = String(u).match(/instagram\.com\/(?:[^/]+\/)?(?:reel|reels|p|tv)\/([A-Za-z0-9_-]{5,})/);
  return m ? m[1] : null;
}

const num = (s) => {
  const n = parseFloat(s);
  return Number.isFinite(n) ? n : null;
};

function validLatLng(lat, lng) {
  return lat != null && lng != null && Math.abs(lat) <= 90 && Math.abs(lng) <= 180 && !(lat === 0 && lng === 0);
}

// Read name + coordinates from a (resolved) Google Maps / Apple Maps URL.
export function parseMapUrl(u) {
  let p;
  try { p = new URL(u); } catch { return null; }
  const out = { name: '', lat: null, lng: null, precise: false, query: '' };
  const path = decodeURIComponent(p.pathname.replace(/\+/g, ' '));
  let m;
  if ((m = path.match(/\/maps\/place\/([^/]+)/))) out.name = m[1].trim();
  // !3d<lat>!4d<lng> is the place's own pin; @lat,lng is only the viewport.
  const data = decodeURIComponent(u);
  if ((m = data.match(/!3d(-?\d+(?:\.\d+)?)!4d(-?\d+(?:\.\d+)?)/))) {
    out.lat = num(m[1]); out.lng = num(m[2]); out.precise = true;
  } else if ((m = path.match(/@(-?\d+(?:\.\d+)?),(-?\d+(?:\.\d+)?)/))) {
    out.lat = num(m[1]); out.lng = num(m[2]);
  }
  const q = p.searchParams.get('q') || p.searchParams.get('query') || p.searchParams.get('destination') || p.searchParams.get('daddr') || p.searchParams.get('address') || '';
  const ll = p.searchParams.get('ll') || p.searchParams.get('sll') || p.searchParams.get('coordinate') || '';
  if (!out.precise && (m = q.match(/^\s*(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)\s*$/))) {
    out.lat = num(m[1]); out.lng = num(m[2]); out.precise = true;
  } else if (q) {
    out.query = q.replace(/\+/g, ' ').trim();
  }
  if (out.lat == null && (m = ll.match(/(-?\d+(?:\.\d+)?)\s*,\s*(-?\d+(?:\.\d+)?)/))) {
    out.lat = num(m[1]); out.lng = num(m[2]); // ll/sll may be a viewport, not a selected pin
  }
  if (!out.name && p.hostname.includes('apple')) out.name = (p.searchParams.get('name') || p.searchParams.get('q') || '').trim();
  if (!out.name && out.query && !/^-?\d/.test(out.query)) out.name = out.query.split(',')[0].trim();
  if (!validLatLng(out.lat, out.lng)) { out.lat = null; out.lng = null; out.precise = false; }
  return out;
}

// Google Maps "Share" text is usually "Name\nStreet, City, ST 12345\nhttps://maps.app.goo.gl/..."
export function parseMapShareText(text) {
  const urls=findUrls(text);
  const lines=String(text||'').split(/\r?\n/).map(l=>urls.reduce((s,u)=>s.split(u).join(' '),l).trim())
    .filter(l=>l&&!/^(?:google maps|maps|shared via google maps|check out this place(?: on google maps)?)[.!:]?$/i.test(l));
  if(!lines.length)return null;
  const addressLine=lines.find(l=>/\b\d{1,6}\s+[^,\n]+,\s*[^,\n]+/.test(l))||'';
  const nameLine=lines.find(l=>l!==addressLine&&!/^[-+]?\d+(?:\.\d+)?\s*,\s*[-+]?\d/.test(l)&&l.length<=160)||'';
  const name=nameLine.replace(/^["“]|["”]$/g,'');
  return {name,address:addressLine||lines.find(l=>l!==nameLine&&/^\d/.test(l))||''};
}
