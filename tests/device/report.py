"""Summarize what the emulator run did with each shared link."""
import json, sys

data = json.load(open(sys.argv[1]))
expect = {}
for line in open(sys.argv[2]):
    line = line.strip()
    if not line or line.startswith('#'):
        continue
    e, url = line.split(None, 1)
    expect[url] = e
places = {p['id']: p for p in data.get('places', [])}
rows, ok = [], 0
for s in reversed(data.get('sources', [])):
    url = s.get('originalUrl') or s.get('url') or ''
    key = next((u for u in expect if u.split('?')[0].rstrip('/') in url or url.split('?')[0].rstrip('/') in u), None)
    want = expect.get(key, 'any')
    got = s.get('status')
    good = want == 'any' or (want == 'pin' and got == 'pinned') or (want == 'review' and got == 'review')
    ok += good
    names = [places[i]['name'] for i in s.get('placeIds', []) if i in places]
    rows.append(f"{'PASS' if good else 'MISS'}  {got:9} expect={want:6} {url}\n      caption: {(s.get('caption') or '')[:110]!r}\n      location: {s.get('location', '')!r} pinned: {names} notes: {s.get('notes')}")
print('\n'.join(rows))
print(f"\n{ok}/{len(rows)} links behaved as expected; {len(places)} places on the map")
