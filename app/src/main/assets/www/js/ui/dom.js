// Small DOM helpers shared by every screen.

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

const ESC = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ESC[c]);
export const icon = (id, cls = '') => `<svg class="${cls}"><use href="#i-${id}"/></svg>`;

// Only allow images we produced or that came from https.
export function safeImg(url) {
  if (!url) return '';
  const u = String(url);
  if (u.startsWith('https://') || u.startsWith('data:image/')) return u;
  return '';
}

// Short messages stay up at least 5 seconds (time to read them comfortably) and
// a tap on the message closes it early.
const TOAST_MIN_MS = 5000;
let toastTimer = null;
export function toast(msg, ms = TOAST_MIN_MS) {
  const t = $('#toast');
  if (!t.dataset.tapToClose) {
    t.dataset.tapToClose = '1';
    t.addEventListener('click', () => { clearTimeout(toastTimer); t.classList.remove('show'); });
  }
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), Math.max(ms, TOAST_MIN_MS));
}

// ---------- bottom sheet ----------
const sheetStack = [];
let sheetOnClose = null;

export function openSheet(html, { foot = '', onClose = null, className = '' } = {}) {
  const sheet = $('#sheet');
  $('#sheet-body').innerHTML = html;
  const f = $('#sheet-foot');
  f.innerHTML = foot;
  f.classList.toggle('hidden', !foot);
  sheet.className = 'sheet show ' + className;
  $('#scrim').classList.add('show');
  $('#sheet-body').scrollTop = 0;
  if (sheetOnClose) { const prev = sheetOnClose; sheetOnClose = null; prev(); }
  sheetOnClose = onClose;
  if (!sheetStack.includes('sheet')) sheetStack.push('sheet');
  return $('#sheet-body');
}

export function updateSheet(html, foot) {
  $('#sheet-body').innerHTML = html;
  if (foot !== undefined) {
    $('#sheet-foot').innerHTML = foot;
    $('#sheet-foot').classList.toggle('hidden', !foot);
  }
}

export function sheetOpen() { return $('#sheet').classList.contains('show'); }

export function closeSheet() {
  if (!sheetOpen()) return false;
  $('#sheet').classList.remove('show');
  if (!dialogOpen()) $('#scrim').classList.remove('show');
  const cb = sheetOnClose;
  sheetOnClose = null;
  sheetStack.splice(sheetStack.indexOf('sheet'), 1);
  if (cb) cb();
  return true;
}

// ---------- dialog ----------
let dialogResolve = null;
export function dialogOpen() { return $('#dialog').classList.contains('show'); }

export function dialog(html, { actions = [{ label: 'OK', value: true, kind: 'primary' }], onMount } = {}) {
  return new Promise((resolve) => {
    const d = $('#dialog');
    d.innerHTML = html + `<div class="btns">${actions.map((a, i) => `<button class="btn ${a.kind || ''}" data-dlg="${i}">${esc(a.label)}</button>`).join('')}</div>`;
    d.classList.add('show');
    $('#scrim').classList.add('show');
    dialogResolve = (v) => {
      d.classList.remove('show');
      if (!sheetOpen()) $('#scrim').classList.remove('show');
      dialogResolve = null;
      resolve(v);
    };
    d.querySelectorAll('[data-dlg]').forEach((b) => b.addEventListener('click', () => {
      const a = actions[+b.dataset.dlg];
      const v = typeof a.value === 'function' ? a.value(d) : a.value;
      if (dialogResolve) dialogResolve(v);
    }));
    // Any [data-pick] button answers the dialog with its value (a list of choices).
    d.querySelectorAll('[data-pick]').forEach((b) => b.addEventListener('click', () => { if (dialogResolve) dialogResolve(b.dataset.pick); }));
    if (onMount) onMount(d);
    const first = d.querySelector('input,textarea');
    if (first) setTimeout(() => first.focus(), 60);
  });
}

export function closeDialog() {
  if (!dialogResolve) return false;
  dialogResolve(null);
  return true;
}

export function confirmDialog(title, body, okLabel = 'OK', kind = 'primary') {
  return dialog(`<h2>${esc(title)}</h2><p class="muted">${esc(body)}</p>`, { actions: [{ label: 'Cancel', value: false, kind: 'ghost' }, { label: okLabel, value: true, kind }] });
}

export function promptDialog(title, { body = '', placeholder = '', value = '', multiline = false, okLabel = 'Save' } = {}) {
  const field = multiline
    ? `<textarea class="field selectable" id="dlg-in" placeholder="${esc(placeholder)}">${esc(value)}</textarea>`
    : `<input class="field selectable" id="dlg-in" placeholder="${esc(placeholder)}" value="${esc(value)}">`;
  return dialog(`<h2>${esc(title)}</h2>${body ? `<p class="muted small">${body}</p>` : ''}<div style="margin-top:12px">${field}</div>`,
    { actions: [{ label: 'Cancel', value: null, kind: 'ghost' }, { label: okLabel, value: (d) => d.querySelector('#dlg-in').value, kind: 'primary' }] });
}

export function timeAgo(ts) {
  const s = Math.max(1, (Date.now() - ts) / 1000);
  if (s < 60) return 'just now';
  const m = s / 60; if (m < 60) return `${Math.floor(m)}m ago`;
  const h = m / 60; if (h < 24) return `${Math.floor(h)}h ago`;
  const d = h / 24; if (d < 30) return `${Math.floor(d)}d ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d > 300 ? 'numeric' : undefined });
}
