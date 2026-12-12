// Ease of use for older users: sizes and wording that must not slip back.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const WWW = join(dirname(fileURLToPath(import.meta.url)), '../app/src/main/assets/www');
const css = readFileSync(join(WWW, 'css/app.css'), 'utf8');
const easy = css.slice(css.indexOf('Easy to read and tap'));
const rule = (sel) => { const m = easy.match(new RegExp(sel.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '\\s*\\{([^}]*)\\}')); return m ? m[1] : ''; };
const px = (decl, prop) => { const m = decl.match(new RegExp(`(?:^|;)\\s*${prop}\\s*:\\s*([\\d.]+)px`)); return m ? +m[1] : null; };

test('body text is at least 16px and helper text at least 14px', () => {
  assert.ok(px(rule('html, body'), 'font-size') >= 16);
  for (const sel of ['.small', '.tiny', 'label.lbl', '.evidence, .setting .grow span']) assert.ok(px(rule(sel), 'font-size') >= 14, sel);
  for (const sel of ['.plat, .status, .hype, .detour, .stat span', '.why, .tour-evidence, .credits', '.kicker']) assert.ok(px(rule(sel), 'font-size') >= 14, sel);
});

test('every kind of button is at least 48px tall', () => {
  for (const sel of ['.btn', '.btn.small', '.chip', '.seg button', '.placechips button', '.tour-evidence summary']) {
    assert.ok(px(rule(sel), 'min-height') >= 48, sel);
  }
  assert.ok(px(rule('.icon-btn'), 'height') >= 48);
  assert.ok(px(rule('.pin'), 'height') >= 48);
});

test('messages stay up at least 5 seconds and close with a tap', () => {
  const dom = readFileSync(join(WWW, 'js/ui/dom.js'), 'utf8');
  assert.match(dom, /TOAST_MIN_MS = 5000/);
  assert.match(dom, /Math\.max\(ms, TOAST_MIN_MS\)/);
  assert.match(dom, /addEventListener\('click'/);
});

test('plain words: map buttons are labeled, no hidden ⋮ menus, Videos tab', () => {
  const html = readFileSync(join(WWW, 'index.html'), 'utf8');
  for (const word of ['Heat map', 'Show all', 'Me']) assert.ok(html.includes(`<span>${word}</span>`), word);
  assert.ok(html.includes('<span class="tl">Videos</span>'));
  const inbox = readFileSync(join(WWW, 'js/ui/screens/inbox.js'), 'utf8');
  assert.ok(!inbox.includes('⋮'));
  assert.ok(!inbox.includes('Rescue old saves'));
  assert.ok(inbox.includes('More…'));
});
