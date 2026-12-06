// Optional AI understanding with your own Google Gemini API key (AI Studio has a
// free tier). Gemini reads the caption, the cover image, on-screen text, and, for
// videos you share as files, the video itself including what people say.
// Without a key, SnowFood Radar uses the free offline extractor instead.

import { lookupCity } from '../data/cities.js';
import { cuisineFromText } from '../data/food.js';

const API = 'https://generativelanguage.googleapis.com/v1beta';
export const DEFAULT_MODEL = 'gemini-flash-latest';

export const SCHEMA = {
  type: 'object',
  properties: {
    is_food: { type: 'boolean', description: 'True if the post is about food or drinks at a real place you can visit.' },
    is_recipe: { type: 'boolean', description: 'True if the post is a home recipe or copycat cooking video rather than a visit to the place.' },
    summary: { type: 'string', description: 'One short sentence describing the post.' },
    places: {
      type: 'array',
      items: {
        type: 'object',
        properties: {
          name: { type: 'string', description: 'Business name exactly as shown or said.' },
          city: { type: 'string' },
          region: { type: 'string', description: 'State or province code, e.g. MD.' },
          country: { type: 'string' },
          address: { type: 'string', description: 'Street address only if it appears in the evidence.' },
          cuisine: { type: 'string' },
          dishes: { type: 'array', items: { type: 'string' } },
          price: { type: 'string', description: '$, $$, $$$ or an explicit price mentioned.' },
          evidence: { type: 'string', description: 'What identified this place (quote, sign, voiceover).' },
          confidence: { type: 'number' },
        },
        required: ['name', 'city', 'confidence'],
      },
    },
  },
  required: ['is_food', 'places'],
};

export function buildPrompt(ctx) {
  return [
    'You identify the restaurants and food spots in a social media food post so they can be pinned on a personal map.',
    'Return JSON only, matching: {"is_food":bool,"is_recipe":bool,"summary":string,"places":[{"name","city","region","country","address","cuisine","dishes":[string],"price","evidence","confidence":0-1}]}.',
    'Rules:',
    '- List every distinct food business the post is about (restaurant, food truck, bakery, cafe, bar, market stall). A "top 5" post can have several.',
    '- Use only evidence in the inputs: caption, shared text, on-screen text, the image or video, and the speech. Never invent a business that is not named or clearly shown.',
    '- If a name is partly visible or misheard, give your best reading and lower confidence.',
    '- city/region: where the business is, from evidence such as location tags, hashtags (#dcfood means Washington DC), signs, or what is said. Empty string if unknown.',
    '- address: only a street address that appears in the evidence.',
    '- dishes: specific menu items shown or recommended for that place, at most 6.',
    '- Do not list the creator, a brand of packaged food, a delivery app, or a grocery chain as a place.',
    '- If the post is a home recipe or "copycat" version of a restaurant dish, set is_recipe true (still list the restaurant it imitates).',
    '',
    `Platform: ${ctx.platform || 'unknown'}`,
    ctx.url ? `Link: ${ctx.url}` : '',
    ctx.author ? `Creator: ${ctx.author}` : '',
    ctx.userCity ? `The user lives near: ${ctx.userCity} (only a fallback hint, not evidence)` : '',
    ctx.hint ? `User hint: ${ctx.hint}` : '',
    ctx.sharedText ? `Shared text:\n${ctx.sharedText}` : '',
    ctx.caption ? `Caption:\n${ctx.caption}` : '',
    ctx.location ? `Location tagged on the post: ${ctx.location}` : '',
    ctx.ocr ? `On-screen text (OCR, may contain errors):\n${ctx.ocr}` : '',
    ctx.pageText ? `Text visible on the post page (may include unrelated page text):\n${ctx.pageText}` : '',
  ].filter(Boolean).join('\n');
}

export function parseGemini(body) {
  let j;
  try { j = typeof body === 'string' ? JSON.parse(body) : body; } catch { return { error: 'AI returned unreadable data' }; }
  if (j.error) return { error: j.error.message || 'AI error', code: j.error.code, status: j.error.status };
  const cand = (j.candidates || [])[0];
  if (!cand) return { error: j.promptFeedback?.blockReason ? `AI blocked the request (${j.promptFeedback.blockReason})` : 'AI returned no answer' };
  const text = ((cand.content && cand.content.parts) || []).filter((p) => p.text && !p.thought).map((p) => p.text).join('');
  let json = null;
  try { json = JSON.parse(text); } catch {
    const m = text.match(/\{[\s\S]*\}/);
    if (m) { try { json = JSON.parse(m[0]); } catch { /* keep null */ } }
  }
  if (!json) return { error: 'AI answer was not JSON', text };
  return { json, text };
}

// Convert Gemini output into the same shape the offline extractor returns.
export function normalizeAi(json) {
  const places = (Array.isArray(json.places) ? json.places : [])
    .filter((p) => p && typeof p.name === 'string' && p.name.trim())
    .slice(0, 12)
    .map((p) => {
      const cityRef = lookupCity(p.city, p.region) || null;
      return {
        name: p.name.trim().slice(0, 80),
        city: (p.city || '').trim(),
        region: (p.region || '').trim(),
        country: (p.country || '').trim(),
        cityRef,
        address: (p.address || '').trim(),
        dishes: (Array.isArray(p.dishes) ? p.dishes : []).map((d) => String(d).trim()).filter(Boolean).slice(0, 6),
        cuisine: cuisineFromText(p.cuisine) || null,
        cuisineText: (p.cuisine || '').trim(),
        price: (p.price || '').trim(),
        evidence: (p.evidence || '').trim().slice(0, 200),
        confidence: Math.max(0, Math.min(1, Number(p.confidence) || 0.6)),
      };
    });
  const dishes = [...new Set(places.flatMap((p) => p.dishes))];
  return {
    isFood: json.is_food === false ? 0 : 1,
    recipe: json.is_recipe === true,
    summary: (json.summary || '').trim(),
    places,
    city: places.find((p) => p.cityRef)?.cityRef || null,
    dishes,
    cuisine: places.find((p) => p.cuisine)?.cuisine || null,
    by: 'ai',
  };
}

export function createAi({ http, native, settings, getKey }) {
  let resolvedModel = null;

  function model() { return (settings().aiModel || '').trim() || resolvedModel || DEFAULT_MODEL; }

  async function listModels() {
    const r = await http({ url: `${API}/models?pageSize=200`, headers: { 'x-goog-api-key': getKey() }, timeoutMs: 15000 });
    if (!r.ok) throw new Error(errorText(r));
    const j = JSON.parse(r.body);
    return (j.models || [])
      .filter((m) => (m.supportedGenerationMethods || []).includes('generateContent'))
      .map((m) => m.name.replace(/^models\//, ''));
  }

  async function pickModel() {
    const names = await listModels();
    if (names.includes(DEFAULT_MODEL)) return DEFAULT_MODEL;
    const flash = names.filter((n) => /flash/.test(n) && !/(image|tts|live|audio|embed|robot|computer|thinking-exp|preview-tts)/.test(n));
    const ver = (n) => parseFloat((n.match(/gemini-(\d+(?:\.\d+)?)/) || [])[1] || '0');
    flash.sort((a, b) => ver(b) - ver(a) || (/-preview|-exp/.test(a) ? 1 : 0) - (/-preview|-exp/.test(b) ? 1 : 0));
    return flash[0] || names[0];
  }

  function errorText(r) {
    try {
      const j = JSON.parse(r.body);
      if (j.error) {
        if (j.error.code === 429) return 'Gemini rate limit reached (free tier). Try again later.';
        if (j.error.code === 403 || j.error.code === 401 || /API key/i.test(j.error.message)) return 'Gemini rejected the API key';
        return j.error.message;
      }
    } catch { /* fallthrough */ }
    return `Gemini request failed (${r.status || r.error || 'offline'})`;
  }

  function body(parts, withSchema) {
    return {
      contents: [{ role: 'user', parts }],
      generationConfig: withSchema ? { responseMimeType: 'application/json', responseJsonSchema: SCHEMA } : { responseMimeType: 'application/json' },
    };
  }

  async function post(payload) {
    return http({
      url: `${API}/models/${encodeURIComponent(model())}:generateContent`,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'x-goog-api-key': getKey() },
      body: JSON.stringify(payload),
      timeoutMs: 90000,
    });
  }

  // Text + optional cover image.
  async function understand(ctx, imageB64, imageMime = 'image/jpeg') {
    if (!getKey()) throw new Error('No Gemini key');
    const parts = [{ text: buildPrompt(ctx) }];
    if (imageB64) parts.push({ inline_data: { mime_type: imageMime, data: imageB64 } });
    let r = await post(body(parts, true));
    if (r.status === 400) r = await post(body(parts, false));
    if (r.status === 404 && !settings().aiModel) {
      resolvedModel = await pickModel();
      r = await post(body(parts, true));
      if (r.status === 400) r = await post(body(parts, false));
    }
    if (!r.ok) throw new Error(errorText(r));
    const parsed = parseGemini(r.body);
    if (parsed.error) throw new Error(parsed.error);
    return normalizeAi(parsed.json);
  }

  // A video/image file the user shared: the phone streams it straight to Gemini.
  async function understandMedia(token, mime, ctx) {
    if (!getKey()) throw new Error('No Gemini key');
    if (!native.available) throw new Error('Media AI needs the Android app');
    const prompt = buildPrompt(ctx) + '\nWatch the attached media. Read signs, menus, receipts and on-screen captions, and listen to the voiceover.';
    const make = (withSchema) => {
      const full = JSON.stringify(body([{ text: prompt }, { inline_data: { mime_type: mime, data: '\u0000MEDIA\u0000' } }], withSchema));
      const [prefix, suffix] = full.split('\\u0000MEDIA\\u0000');
      return { prefix, suffix };
    };
    const send = async (withSchema) => {
      const { prefix, suffix } = make(withSchema);
      return native.uploadMedia({
        token,
        url: `${API}/models/${encodeURIComponent(model())}:generateContent`,
        headers: { 'Content-Type': 'application/json', 'x-goog-api-key': getKey() },
        prefix, suffix, maxBytes: 19 * 1024 * 1024, timeoutMs: 180000,
      });
    };
    let r = await send(true);
    if (r.status === 400 && !/too large|size/i.test(r.body || '')) r = await send(false);
    if (r.status === 404 && !settings().aiModel) { resolvedModel = await pickModel(); r = await send(true); }
    if (!r.ok) throw new Error(r.error === 'too_large' ? 'Video is over 19 MB; using on-screen text instead' : errorText(r));
    const parsed = parseGemini(r.body);
    if (parsed.error) throw new Error(parsed.error);
    return normalizeAi(parsed.json);
  }

  async function test(retried = false) {
    const r = await post({ contents: [{ role: 'user', parts: [{ text: 'Reply with {"ok":true}' }] }], generationConfig: { responseMimeType: 'application/json' } });
    if (r.status === 404 && !settings().aiModel && !retried) { resolvedModel = await pickModel(); return test(true); }
    if (!r.ok) throw new Error(errorText(r));
    return model();
  }

  return { understand, understandMedia, test, model, listModels };
}
