// A phone step that never answers must not freeze the share queue.
import test, { mock } from 'node:test';
import assert from 'node:assert/strict';

const calls = {};
globalThis.window = {
  SnowNative: {
    ocrImage(b64, id) { calls.ocr = id; },               // never answers
    http(req, id) { calls.http = id; },                    // answers later (below)
    pickMedia(id) { calls.pick = id; },                     // waits for the user: no limit
  },
};
const { native, LIMITS } = await import('../app/src/main/assets/www/js/bridge.js');

test('a silent native step times out and a late answer is ignored', async () => {
  mock.timers.enable({ apis: ['setTimeout'] });
  try {
    const ocr = native.ocrImage('abc');
    const http = native.http({ url: 'https://example.com', timeoutMs: 1000 });
    let picked = false;
    native.pickMedia().then(() => { picked = true; });

    window.__snowResolve(calls.http, JSON.stringify({ ok: true, status: 200, body: 'hi' }));
    assert.deepEqual(await http, { ok: true, status: 200, body: 'hi' });

    mock.timers.tick(LIMITS.ocrImage + 1);
    const r = await ocr;
    assert.equal(r.ok, false);
    assert.equal(r.timedOut, true);
    assert.match(r.error, /took too long/);
    window.__snowResolve(calls.ocr, JSON.stringify({ ok: true, text: 'late' })); // ignored, no throw

    mock.timers.tick(10 * 60 * 1000);
    await Promise.resolve();
    assert.equal(picked, false, 'user pickers never time out');
  } finally {
    mock.timers.reset();
  }
});
