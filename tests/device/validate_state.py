"""Fail smoke validation on a crash, unfinished queue, or broken saved links."""
import json
import pathlib
import sys
root = pathlib.Path(sys.argv[1])
assert 'App still running: yes' in (root/'alive.txt').read_text(), 'App process is not alive'
db = json.loads((root/'data.json').read_text())
sources = {s['id']: s for s in db['sources']}
places = {p['id']: p for p in db['places']}
assert len(sources) == len(db['sources']), 'Duplicate source IDs'
assert len(places) == len(db['places']), 'Duplicate place IDs'
assert sources, 'No share sources persisted'
for sid, source in sources.items():
    assert source['status'] not in ('queued', 'working'), f'Unfinished source {sid}'
    for pid in source.get('placeIds', []):
        assert pid in places and sid in places[pid].get('sourceIds', []), 'Broken source relationship'
for pid, place in places.items():
    assert -90 <= place['lat'] <= 90 and -180 <= place['lng'] <= 180, 'Invalid coordinates'
    assert not place.get('match', {}).get('branchGuess'), 'Ambiguous branch pinned'
    for sid in place.get('sourceIds', []):
        assert sid in sources and pid in sources[sid].get('placeIds', []), 'Broken place relationship'
    for dish in place.get('dishes', []):
        assert all(sid in sources for sid in dish.get('sourceIds', [])), 'Broken dish provenance'
bakery = [p for p in places.values() if p.get('name') == 'Buttery Baking House' and p.get('address') == '28 W Old St, Petersburg, VA 23803']
if not bakery:
    pending = [s.get('review', []) for s in sources.values() if s.get('caption') == '28 W Old St, Petersburg, VA 23803']
    raise AssertionError(f'Android live manual-address pin failed: {pending}')
assert bakery[0].get('match', {}).get('addressProvider'), 'Pin lacks provider provenance'
assert bakery[0].get('sourceIds'), 'Pin lost its source link'
print('Android native geocoder and manual save verified for Buttery Baking House')
# These are full/partial caption regression cases from actual screenshots,
# processed on Android with live provider responses (not mock coordinates).
for name, street in [('Stanley’s','2601 Park Ave'),('Jean’s kitchen & bakery','32 Halifax St')]:
    matches = [s for s in sources.values() if s.get('title') == 'TikTok caption regression: '+name]
    assert len(matches) == 1, f'TikTok caption case missing: {name}'
    source = matches[0]
    assert source.get('status') == 'pinned', f'TikTok caption did not automatically pin {name}: {source.get("review")}'
    assert any(places[pid].get('name','').casefold() == name.casefold() and places[pid].get('address','').startswith(street) for pid in source.get('placeIds', [])), f'TikTok caption pinned wrong venue/address: {name}'
    print('Android TikTok caption-to-pin passed: '+name)
# A real public TikTok link with a known explicit tagged address must not
# require hunting for that address. A provider-confirmed coordinate ready
# for a single save is acceptable if its precision is interpolated.
tagged = [s for s in sources.values() if '7510251536283405610' in (s.get('url') or '')]
assert len(tagged)==1, 'Live TikTok tagged-address share missing'
s=tagged[0]
def expected(p):
    return p.get('address','').startswith('1001 H St NE') or p.get('address','').startswith('1001 H Street Northeast')
assert any(expected(places[pid]) for pid in s.get('placeIds', [])) or any(r.get('resolvedAddress') and expected(r['resolvedAddress']) for r in s.get('review',[])), 'Live TikTok explicit tagged address was not resolved'
print('Real TikTok tagged-address share resolved without manual address entry')
print(f'Emulator state validated: {len(sources)} sources, {len(places)} places')
