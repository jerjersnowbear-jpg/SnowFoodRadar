// Reads public post details (caption, creator, cover image) for a shared link.
// Uses official oEmbed endpoints where they exist (TikTok, YouTube) and the public
// page / embed markup otherwise. This module never logs in or bypasses a login
// wall: if a post is private or walled, we keep the link and ask the user for a
// hint. (Separately, a user may choose to sign in to Instagram or Facebook in the
// app's own post viewer; that option is off by default, see js/config.js.)

import { platformOf, instagramShortcode } from './links.js';

// Public post pages send their caption markup only to normal mobile browsers.
export const BROWSER_UA = 'Mozilla/5.0 (Linux; Android 14; SM-S928U) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36';
// Keep the version in step with versionName in app/build.gradle (a test checks this).
export const APP_UA = 'SnowFoodRadar/2.1.0 (Android; personal food map; +https://github.com/jerjersnowbear-jpg/SnowFoodRadar)';

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', '#39': "'", hellip: '…', mdash: '-', ndash: '-', rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”' };

export function decodeEntities(s) {
  return String(s || '').replace(/&(#x[0-9a-f]+|#\d+|[a-z0-9]+);/gi, (m, e) => {
    const k = e.toLowerCase();
    if (k.startsWith('#x')) { const n = parseInt(k.slice(2), 16); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    if (k.startsWith('#')) { const n = parseInt(k.slice(1), 10); return Number.isFinite(n) ? String.fromCodePoint(n) : m; }
    return ENTITIES[k] ?? m;
  });
}

export function stripTags(html) {
  return decodeEntities(String(html || '')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/(p|div|li|h\d)>/gi, '\n')
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/<[^>]+>/g, ''))
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function metaContent(html, names) {
  for (const name of names) {
    const re = new RegExp(`<meta\\b[^>]*?(?:property|name|itemprop)\\s*=\\s*["']${name.replace(/[:.]/g, '\\$&')}["'][^>]*>`, 'i');
    const tag = html.match(re);
    if (tag) {
      const c = tag[0].match(/\bcontent\s*=\s*"([^"]*)"/i) || tag[0].match(/\bcontent\s*=\s*'([^']*)'/i);
      if (c && c[1].trim()) return decodeEntities(c[1]).trim();
    }
  }
  return '';
}

export function parseMeta(html) {
  html = String(html || '');
  const title = metaContent(html, ['og:title', 'twitter:title']) || decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i) || [])[1] || '').trim();
  return {
    title,
    description: metaContent(html, ['og:description', 'twitter:description', 'description']),
    image: metaContent(html, ['og:image', 'og:image:url', 'twitter:image', 'twitter:image:src']),
    siteName: metaContent(html, ['og:site_name']),
    url: metaContent(html, ['og:url']),
    address: metaContent(html, ['place:location:address', 'business:contact_data:street_address', 'restaurant:contact_info:street_address']),
    lat: parseFloat(metaContent(html, ['place:location:latitude', 'og:latitude'])) || null,
    lng: parseFloat(metaContent(html, ['place:location:longitude', 'og:longitude'])) || null,
  };
}

function unescapeJsonString(s) {
  try { return JSON.parse('"' + s + '"'); } catch { return s.replace(/\\n/g, '\n').replace(/\\"/g, '"'); }
}

// Instagram's public embed page (the same markup used for embedding posts on websites).
export function parseInstagramEmbed(html) {
  html = String(html || '');
  const out = { caption: '', author: '', image: '', location: '' };
  const cap = html.match(/class="Caption"[^>]*>([\s\S]*?)(?:<div class="CaptionComments"|<\/div>)/i);
  if (cap) {
    const block = cap[1];
    const user = block.match(/class="CaptionUsername"[^>]*>([^<]+)</i);
    if (user) out.author = decodeEntities(user[1]).trim();
    out.caption = stripTags(block.replace(/<a[^>]*class="CaptionUsername"[^>]*>[^<]*<\/a>/i, '')).trim();
  }
  if (!out.caption) {
    const j = html.match(/"edge_media_to_caption"\s*:\s*\{\s*"edges"\s*:\s*\[\s*\{\s*"node"\s*:\s*\{\s*"text"\s*:\s*"((?:[^"\\]|\\.)*)"/);
    if (j) out.caption = unescapeJsonString(j[1]);
  }
  if (!out.author) {
    const u = html.match(/class="UsernameText"[^>]*>([^<]+)</i) || html.match(/"owner"\s*:\s*\{[^}]*"username"\s*:\s*"([^"]+)"/);
    if (u) out.author = decodeEntities(u[1]).trim();
  }
  out.location = instagramLocation(html);
  const img = html.match(/class="EmbeddedMediaImage"[^>]*\ssrc="([^"]+)"/i) || html.match(/<img[^>]+class="EmbeddedMediaImage"[^>]*>/i);
  if (img && img[1]) out.image = decodeEntities(img[1]);
  return out;
}

// The venue a creator tagged on the post (Instagram "location"), often the restaurant itself.
export function instagramLocation(html) {
  const m = String(html || '').match(/"location"\s*:\s*\{[^{}]*?"name"\s*:\s*"((?:[^"\\]|\\.){2,120})"/);
  return m ? unescapeJsonString(m[1]).trim() : '';
}

const UI_LINE = /^(log ?in|sign ?up|sign in|create new account|forgot (?:password|account)\??|instagram|facebook|meta|about|help|press|api|jobs|privacy|terms|locations|language|english|more|see more|see translation|view all.*|view more.*|like|likes|reply|comment|comments|share|send|follow|following|followers|save|original audio|reels|explore|home|search|notifications|watch more on facebook|watch on facebook|see more on facebook|open app|get the app|not now|continue|cookies?|allow all cookies|decline optional cookies|\d+[smhdw]|\d[\d,.]*[km]? (?:likes|views|plays|comments|shares)|© \d{4}.*|·)$/i;

// Keep the human-written part of a rendered page and drop menus and buttons.
export function cleanPageText(text, max = 2500) {
  const seen = new Set();
  const out = [];
  for (const raw of String(text || '').split(/\r?\n/)) {
    const line = raw.replace(/\s+/g, ' ').trim();
    if (!line || line.length < 2 || UI_LINE.test(line) || seen.has(line)) continue;
    if (/^(?:see more|more posts from|suggested for you|related accounts|you might like)/i.test(line)) break;
    seen.add(line);
    out.push(line);
    if (out.join('\n').length > max) break;
  }
  return out.join('\n').slice(0, max);
}

const UNAVAILABLE = /video unavailable|may no longer exist|content isn.t available|this page isn.t available|link you followed may be broken|something went wrong/i;

// TikTok's web page carries the caption as "desc" in its page data, or in the description tag.
export function parseTikTokHtml(html) {
  html = String(html || '');
  const out = { caption: '', author: '' };
  const d = html.match(/"desc"\s*:\s*"((?:[^"\\]|\\.){3,4000})"/);
  if (d) out.caption = unescapeJsonString(d[1]);
  const a = html.match(/"author"\s*:\s*\{[^{}]*?"nickname"\s*:\s*"((?:[^"\\]|\\.)*)"/) || html.match(/"nickname"\s*:\s*"((?:[^"\\]|\\.)*)"/);
  if (a) out.author = unescapeJsonString(a[1]);
  if (!out.caption) out.caption = parseTikTokText({ ogDesc: parseMeta(html).description });
  out.location = tiktokPoi(html);
  const cover = html.match(/"(?:cover|originCover|dynamicCover)"\s*:\s*"(https:(?:[^"\\]|\\.){10,1500})"/);
  out.thumb = cover ? unescapeJsonString(cover[1]) : '';
  return out;
}

// The place a creator tagged on a TikTok ("poi": name plus address), the strongest clue there is.
export function tiktokPoi(html) {
  html = String(html || '');
  const block = html.match(/"poi"\s*:\s*\{([^{}]{0,2000})\}/);
  if (!block) return '';
  const field = (k) => {
    const m = block[1].match(new RegExp(`"${k}"\\s*:\\s*"((?:[^"\\\\]|\\\\.){1,200})"`));
    return m ? unescapeJsonString(m[1]).trim() : '';
  };
  const name = field('name');
  if (!name) return '';
  const address = field('address') || [field('city'), field('province')].filter(Boolean).join(', ');
  return address && !address.toLowerCase().startsWith(name.toLowerCase()) ? `${name}, ${address}` : name;
}

// "123 Likes, 4 Comments. TikTok video from Name (@handle): "caption". original sound"
export function parseTikTokText(r) {
  const d = String((r && (r.ogDesc || '')) || '');
  const m = d.match(/TikTok video from [^:]*:\s*["“]([\s\S]+?)["”]\.?(?:\s|$)/);
  if (m) return m[1].trim();
  if (r && r.caption) return r.caption;
  return '';
}

// Sign-in walls and error pages: text that is about the site, never about the food.
export const WALL = /log ?in or sign up|log into facebook|create an account or log ?in|see this post in the app|sign up to see|you must log ?in|log ?in to (?:see|continue|instagram|facebook)|get facebook for android|mobile number or email|welcome back to instagram|this page isn.t available|link you followed may be broken|content isn.t available|video unavailable/i;

export function isWallText(s) { return WALL.test(String(s || '')); }

function looksLikeCaption(s) {
  const t = String(s || '').trim();
  return t.length >= 8 && !/^(instagram|facebook|log in|sign up|watch|reels?)$/i.test(t) && !/^(log in|sign up) to/i.test(t) && !WALL.test(t);
}

// "123 likes, 4 comments - tastyeats on May 2, 2025: "Best birria in Houston 📍 ..."."
export function parseInstagramOg(meta) {
  const out = { caption: '', author: '' };
  const d = meta.description || '';
  let m = d.match(/-\s*([A-Za-z0-9._]+)\s+on\s+[^:]{3,40}:\s*["“]([\s\S]*)["”]\.?\s*$/);
  if (m) { out.author = m[1]; out.caption = m[2]; return out; }
  m = (meta.title || '').match(/^(.*?)\s+on Instagram:\s*["“]([\s\S]*)["”]\s*$/);
  if (m) { out.author = m[1]; out.caption = m[2]; return out; }
  if (d && !/^\d[\d,.]*\s*(likes|followers)/i.test(d)) out.caption = d;
  return out;
}

function isLoginWall(meta) {
  const t = `${meta.title} ${meta.description}`.toLowerCase();
  return /log in|login|sign up to see|you must log in|content isn.t available|page isn.t available/.test(t) && t.length < 200;
}

export function oembedUrl(platform, url) {
  if (platform === 'tiktok') return 'https://www.tiktok.com/oembed?url=' + encodeURIComponent(url);
  if (platform === 'youtube') return 'https://www.youtube.com/oembed?format=json&url=' + encodeURIComponent(url);
  return null;
}

// Fetch whatever public details exist for a post. http(req) -> {ok,status,url,body}
export async function fetchPostMeta(http, url, platform = platformOf(url), { render = null, onStep = () => {} } = {}) {
  const res = { title: '', caption: '', author: '', authorUrl: '', thumb: '', address: '', lat: null, lng: null, location: '', pageText: '', notes: [] };
  const rendered = async (u, opts) => {
    if (!render) return null;
    onStep('Opening the post like a browser');
    const r = await render(u, opts);
    return r && r.ok ? r : null;
  };
  const page = async (u, ua = BROWSER_UA) => {
    const r = await http({ url: u, headers: { 'User-Agent': ua, 'Accept-Language': 'en-US,en;q=0.9', Accept: 'text/html,application/xhtml+xml' }, maxBytes: 1500000, timeoutMs: 15000 });
    return r && r.ok ? r.body || '' : '';
  };

  try {
    if (platform === 'tiktok' || platform === 'youtube') {
      const r = await http({ url: oembedUrl(platform, url), headers: { 'User-Agent': APP_UA, Accept: 'application/json' }, timeoutMs: 12000 });
      if (r && r.ok) {
        const j = JSON.parse(r.body);
        res.title = j.title || '';
        res.caption = j.title || '';
        res.author = j.author_name || '';
        res.authorUrl = j.author_url || '';
        res.thumb = j.thumbnail_url || '';
        if (!j.title) res.notes.push(`${platform} shared no caption${j.status_msg || j.message ? ` (${j.status_msg || j.message})` : ''}`);
        if (platform === 'tiktok' && j.author_url) {
          const h = j.author_url.match(/@([^/?]+)/);
          if (h) res.handle = h[1];
        }
      } else {
        res.notes.push(`${platform} details unavailable (${r ? r.status || r.error : 'no response'})`);
      }
      if (platform === 'youtube' && res.caption) {
        // oEmbed has no description; the public page usually does.
        const html = await page(url);
        const meta = parseMeta(html);
        if (meta.description && !meta.description.startsWith('Enjoy the videos')) res.caption = `${res.title}\n${meta.description}`;
      }
    } else if (platform === 'instagram') {
      const code = instagramShortcode(url);
      if (code) {
        const html = await page(`https://www.instagram.com/reel/${code}/embed/captioned/`);
        const e = parseInstagramEmbed(html);
        Object.assign(res, { caption: e.caption, author: e.author, thumb: e.image, location: e.location });
      }
      if (!res.caption) {
        const html = await page(url);
        const meta = parseMeta(html);
        res.location = res.location || instagramLocation(html);
        if (!isLoginWall(meta)) {
          const og = parseInstagramOg(meta);
          res.caption = og.caption || res.caption;
          res.author = res.author || og.author;
          res.thumb = res.thumb || meta.image;
          res.title = meta.title;
        }
      }
      // Still nothing: let a real browser engine run the page's scripts.
      if (!res.caption && code) {
        const r = await rendered(`https://www.instagram.com/p/${code}/embed/captioned/`, { settleMs: 2500 });
        if (r) {
          res.caption = looksLikeCaption(r.caption) ? r.caption : '';
          res.author = res.author || r.author;
          res.location = res.location || r.location;
        }
      }
      if (!res.caption) {
        const r = await rendered(url, { settleMs: 4000 });
        if (r) {
          const og = parseInstagramOg({ title: r.ogTitle || '', description: r.ogDesc || '' });
          res.caption = og.caption || (r.headings || []).find(looksLikeCaption) || '';
          res.author = res.author || og.author;
          res.location = res.location || r.location;
          res.thumb = res.thumb || r.ogImage || '';
          res.pageText = cleanPageText(r.text, 1500);
        }
      }
      if (!res.caption && !res.pageText && !res.location) res.notes.push('Instagram did not share the caption for this post');
    } else if (platform === 'facebook') {
      const html = await page(url);
      const meta = parseMeta(html);
      if (!isLoginWall(meta)) {
        res.title = meta.title;
        res.caption = [meta.title, meta.description].filter((x, i, a) => x && a.indexOf(x) === i && looksLikeCaption(x)).join('\n');
        res.thumb = meta.image;
        const by = meta.title.match(/^(.*?)\s+(?:\||-)\s+/);
        if (by) res.author = by[1];
      }
      const fbVideo = /\/(?:reel|reels|videos|watch)\b|fb\.watch|[?&]v=\d/.test(url);
      const fbPost = /\/(?:posts|permalink|photo|story)/.test(url);
      if (!res.caption && (fbVideo || fbPost)) {
        // Facebook's public embed shows the post text without a login for public videos and posts.
        const plugin = `https://www.facebook.com/plugins/${fbPost ? 'post' : 'video'}.php?href=${encodeURIComponent(url)}&show_text=true&width=500`;
        const r = await rendered(plugin, { settleMs: 3000 });
        if (r) {
          const t = cleanPageText(r.caption || r.text, 1500);
          if (looksLikeCaption(t) && !UNAVAILABLE.test(t)) res.caption = t;
        }
      }
      if (!res.caption) {
        const r = await rendered(url, { settleMs: 4000 });
        if (r) {
          const desc = [r.ogTitle, r.ogDesc].filter((x) => looksLikeCaption(x) && !UNAVAILABLE.test(x)).join('\n');
          res.caption = desc || (r.headings || []).find(looksLikeCaption) || '';
          res.thumb = res.thumb || r.ogImage || '';
          res.pageText = UNAVAILABLE.test(r.text || '') ? '' : cleanPageText(r.text, 1500);
        }
      }
      if (!res.caption && !res.pageText) res.notes.push('Facebook did not share the caption for this post');
    } else {
      const html = await page(url);
      const meta = parseMeta(html);
      res.title = meta.title;
      res.caption = [meta.title, meta.description].filter(Boolean).join('\n');
      res.thumb = meta.image;
      res.address = meta.address;
      res.lat = meta.lat; res.lng = meta.lng;
      res.siteName = meta.siteName;
    }
    // TikTok: the public page carries the tagged place. TikTok / YouTube: the caption when the preview had none.
    if (platform === 'tiktok' || (!res.caption && platform === 'youtube')) {
      const html = await page(url);
      if (platform === 'tiktok') {
        const t = parseTikTokHtml(html);
        res.caption = res.caption || t.caption;
        res.author = res.author || t.author;
        res.location = res.location || t.location;
        res.thumbAlternates = [t.thumb, parseMeta(html).image].filter(Boolean);
        res.thumb = res.thumb || t.thumb;
      } else {
        const m = parseMeta(html);
        const title = (m.title || '').replace(/\s*-\s*YouTube$/, '');
        if (title && title !== 'YouTube') res.caption = [title, m.description].filter(Boolean).join('\n');
      }
      res.thumb = res.thumb || parseMeta(html).image || '';
    }
    // Last resort for any site: let the browser view run the page.
    if (!res.caption && !res.pageText && render && platform !== 'instagram' && platform !== 'facebook') {
      const r = await rendered(url, { settleMs: 3500 });
      if (r) {
        const t = platform === 'tiktok' ? parseTikTokText(r) : '';
        const desc = [r.ogTitle, r.ogDesc].filter((x) => looksLikeCaption(x) && !UNAVAILABLE.test(x)).join('\n');
        res.caption = t || (looksLikeCaption(r.caption) ? r.caption : '') || desc || (r.headings || []).find(looksLikeCaption) || '';
        res.location = res.location || r.location || '';
        if (platform === 'tiktok' && r.ogImage) res.thumbAlternates = [...(res.thumbAlternates || []), r.ogImage];
        res.thumb = res.thumb || r.ogImage || '';
        if (!res.caption) res.pageText = cleanPageText(r.text, 1500);
      }
    }
  } catch (e) {
    res.notes.push('Could not read post details: ' + (e && e.message ? e.message : e));
  }
  const walled = [res.caption, res.pageText].some(isWallText);
  if (isWallText(res.caption) || /^(instagram|facebook|tiktok|youtube)$/i.test((res.caption || '').trim())) res.caption = '';
  if (isWallText(res.pageText)) res.pageText = '';
  if (/^(instagram|facebook|tiktok|youtube)$/i.test(res.title || '')) res.title = '';
  if (walled && !res.caption && !res.pageText) {
    const site = platform === 'instagram' ? 'Instagram' : platform === 'facebook' ? 'Facebook' : 'The site';
    res.notes.push(`${site} asked to sign in or said the post is not available`);
  }
  res.caption = (res.caption || '').slice(0, 6000);
  res.pageText = (res.pageText || '').slice(0, 3000);
  return res;
}
