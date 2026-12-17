"""Strict per-post restaurant identity/bounds evaluation. No external lookups."""
import math, unicodedata, re

def name_key(s):
    return re.sub(r'[^a-z0-9]', '', unicodedata.normalize('NFKD', str(s)).lower())

def match(label, p):
    lat, lng = p.get('lat'), p.get('lng')
    if not all(type(v) in (float,int) and math.isfinite(v) for v in (lat,lng)):
        return False
    if p.get('match') and (p['match'].get('guess') or p['match'].get('branchGuess')):
        return False
    south,west,north,east = label['bounds']
    return name_key(p.get('name','')) in {name_key(n) for n in [label['name'], *label.get('aliases',[])]} and south<=lat<=north and west<=lng<=east

def evaluate_pin(case, pinned):
    expected = case.get('restaurants',[])
    # Do not allow unrelated extra pins to pass. Every expected restaurant
    # must have its own matching actual pin.
    if not expected or len(pinned)!=len(expected):
        return False
    def assign(i, used):
        if i==len(expected): return True
        return any(j not in used and match(expected[i],p) and assign(i+1,used|{j}) for j,p in enumerate(pinned))
    return assign(0,set())
