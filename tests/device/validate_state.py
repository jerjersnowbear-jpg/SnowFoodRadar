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
print(f'Emulator state validated: {len(sources)} sources, {len(places)} places')
