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

def norm(u):
    return (u or '').split('?')[0].rstrip('/')

rows, ok = [], 0
seen = set()
for s in reversed(data.get('sources', [])):
    url = s.get('originalUrl') or s.get('url') or ''
    match = next((u for u in expect if norm(u) == norm(url)), None)
    if match is None:
        continue
    seen.add(match)
    want = expect[match]
    got = s.get('status')
    reviews = s.get('review') or []
    options = [o.get('name', '') + ' @ ' + (o.get('address') or '') for r in reviews for o in (r.get('options') or [])][:4]
    found = got == 'pinned' or (got == 'review' and bool(options))
    good = (want == 'any' and got in ('pinned', 'review', 'notfood', 'dismissed')) or (want == 'pin' and got == 'pinned') or (want == 'review' and got == 'review') or (want == 'found' and found)
    ok += 1 if good else 0
    names = [places[i]['name'] for i in s.get('placeIds', []) if i in places]
    rows.append('\n'.join([
        f"{'PASS' if good else 'MISS'}  {got:9} expect={want:6} {url}",
        f"      caption: {(s.get('caption') or '')[:120]!r}",
        f"      location tag: {s.get('location', '')!r}  page text: {len(s.get('pageText') or '')} chars  read by: {(s.get('analysis') or {}).get('by')}",
        f"      candidates: {[p.get('name') for p in (s.get('analysis') or {}).get('places', [])]}",
        f"      pinned: {names}  why asked: {[r.get('why') for r in reviews]}",
        f"      options: {options}",
        f"      notes: {s.get('notes')}",
    ]))
print('\n'.join(rows))
print(f"\n{ok}/{len(rows)} links behaved as expected; {len(places)} places on the map")

missing = set(expect) - seen
for url in sorted(missing):
    print(f'MISS missing expected share: {url}')
if missing or ok != len(rows) or len(rows) != len(expect):
    sys.exit(1)
