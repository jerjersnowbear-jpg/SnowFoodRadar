// Place search on OpenStreetMap data through Photon (photon.komoot.io by default,
// or your own Photon server). Requests are user-triggered, cached, and spaced at
// least one second apart to stay well inside the public server's fair-use terms.

import { APP_UA } from './meta.js';
import { featureToPlace, scoreCandidate, addressMatches, validPlaceCoords, exactSourceAddress, haversine, addressQueryVariants, baseBuildingAddress } from './match.js';
import { lookupCity } from '../data/cities.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export function createGeo({ http, settings, spacingMs = 1100 }) {
  const cache = new Map();
  let nextSlot = 0;

  async function photon(path, params) {
    const s = settings();
    if (s.placeSearch === 'off') throw new Error('Place search is turned off in Settings');
    const clean = (v) => { const u=new URL(v); if(u.protocol!=='https:' || u.username || u.password || u.search || u.hash) throw new Error('Use an HTTPS Photon server URL without credentials or query parameters'); return u.href.replace(/\/+$/, ''); };
    const primary = clean(s.photonUrl || 'https://photon.komoot.io');
    const fallback = s.photonFallbackUrl ? clean(s.photonFallbackUrl) : '';
    const qs = new URLSearchParams();
    for (const [k,v] of Object.entries(params)) if (v !== undefined && v !== null && v !== '') qs.set(k,String(v));
    let lastError;
    for (const base of [...new Set([primary,fallback].filter(Boolean))]) {
      const url = `${base}${path}?${qs}`;
      try {
        const hit=cache.get(url);
        if(hit && Date.now()-hit.ts<300000) return {features:hit.features,degraded:base!==primary};
        const now=Date.now(), wait=Math.max(0,nextSlot-now);
        nextSlot=Math.max(now,nextSlot)+spacingMs;
        if(wait) await sleep(wait);
        const r=await http({url,headers:{'User-Agent':APP_UA,Accept:'application/json'},timeoutMs:15000});
        if(!r?.ok) throw new Error(`Place search failed (${r?.status || r?.error || 'offline'})`);
        const data=JSON.parse(r.body);
        if(!Array.isArray(data.features)) throw new Error('Place search returned invalid features');
        const features=data.features.filter(f=>f && Array.isArray(f.geometry?.coordinates) && f.properties && typeof f.properties==='object');
        cache.set(url,{features,ts:Date.now()});
        if(cache.size>400) cache.delete(cache.keys().next().value);
        return {features,degraded:base!==primary};
      } catch(e) { lastError=e; }
    }
    throw lastError || new Error('Place search unavailable');
  }

  async function search(q, { lat, lng, limit = 10, zoom } = {}) {
    const f = await photon('/api/', { q: q.slice(0, 200), limit, lang: 'en', lat: lat != null ? lat.toFixed(4) : '', lon: lng != null ? lng.toFixed(4) : '', zoom: lat != null ? zoom || 12 : '' });
    const out=f.features.map(featureToPlace).filter((p) => validPlaceCoords(p) && p.name).map(p=>({...p,searchDegraded:f.degraded}));
    out.degraded=f.degraded;return out;
  }

  async function reverse(lat, lng) {
    const f = await photon('/reverse', { lat: lat.toFixed(6), lon: lng.toFixed(6), lang: 'en', limit: 1 });
    return f.features.length ? featureToPlace(f.features[0]) : null;
  }

  // Search for one restaurant candidate and score every result.
  async function findRestaurant(want, ctx = {}) {
    const city = want.city ? lookupCity(want.city,want.region) : (want.addressIncomplete ? null : ctx.cityRef);
    const bias = city || (want.address ? null : ctx.userLoc) || null;
    const queries = [];
    if (want.city || city) queries.push([[want.name,want.city||city.name,want.region||city?.region].filter(Boolean).join(' '),city,11]);
    queries.push([want.name, bias, city ? 11 : 13]);
    if (want.address) queries.push([`${want.name} ${want.address}`, bias, 13]);
    const seen = new Map();
    let lastErr = null;
    let degraded = false;
    for (const [q, b, zoom] of queries) {
      try {
        const res = await search(q, { lat: b ? b.lat : null, lng: b ? b.lng : null, limit: 10, zoom });
        degraded ||= !!res.degraded;
        for (const p of res) {
          const key = p.osm || `${p.name}@${p.lat.toFixed(4)},${p.lng.toFixed(4)}`;
          if (!seen.has(key)) seen.set(key, p);
        }
      } catch (e) { lastErr = e; }
      // Search all variants before deciding; a first result may conceal other branches.
    }
    if (!seen.size && lastErr) throw lastErr;
    return [...seen.values()].map((place) => ({ place, ...scoreCandidate(want, place, { ...ctx, cityRef: city }), incomplete:!!lastErr || degraded }))
      .sort((a, b) => (b.raw ?? b.score) - (a.raw ?? a.score));
  }

  // Geocode a street address (used when AI read an address but the restaurant
  // isn't in OpenStreetMap yet).
  async function findAddress(address, ctx = {}) {
    const city = ctx.cityRef;
    const res = await search(address, { lat: city ? city.lat : ctx.userLoc?.lat, lng: city ? city.lng : ctx.userLoc?.lng, limit: 5, zoom: 12 });
    const matches=res.filter(p=>addressMatches(address,p));
    return matches.length===1?matches[0]:null;
  }

  // Resolve a source address independently of business listings. No API keys.
  // Every provider must return the actual house number, street, city, state,
  // ZIP and coordinates. Never substitute a ZIP or city centroid.
  async function resolveSourceAddress(a, {report=()=>{}}={}) {
    if(!a){report({provider:'Address lookup',status:'address could not be parsed'});return null;}
    if(settings().placeSearch==='off'){report({provider:'Address lookup',status:'place search disabled in Settings'});return null;}
    const city=lookupCity(a.city,a.region), queries=addressQueryVariants(a);
    const select=hits=>{
      if(!hits.length||hits.some(p=>haversine(p,hits[0])>100))return null;
      return hits[0];
    };
    const finish=(p,provider,precision)=>{const zip=String(p.address||'').match(/\b\d{5}(?:-\d{4})?\b/g)?.at(-1)?.slice(0,5);return {...p,osm:'',address:a.zip||!zip?a.address:a.address+' '+zip,kind:'address',addressProvider:provider,precision,isFood:false};};
    const getJson=async (url,provider)=>{
      const now=Date.now(),wait=Math.max(0,nextSlot-now);nextSlot=Math.max(now,nextSlot)+spacingMs;if(wait)await sleep(wait);
      const r=await http({url,headers:{'User-Agent':APP_UA,Accept:'application/json'},timeoutMs:15000});
      if(!r?.ok){report({provider,status:r?.status?'HTTP '+r.status:'network error'});throw Error('Address provider unavailable');}
      const data=JSON.parse(r.body);if(data.error){report({provider,status:'service error'});throw Error('Address provider error');}return data;
    };
    // Authoritative local address-point datasets, not name-search guesses.
    // Restrict queries to a numeric house number and validated five-digit ZIP.
    const houseMatch=a.street.match(/^(\d{1,6})([a-z]?)\s/i);
    const house=houseMatch?.[1], houseSuffix=houseMatch?.[2]?.toUpperCase()||'';
    const houseValues=houseSuffix?[house,house+houseSuffix,house+' '+houseSuffix]:[house];
    const houseSql=houseValues.map(n=>"'"+n+"'").join(',');
    if(house&&((/^\d{5}$/.test(a.zip)&&a.region==='VA'&&['mclean','tysons','tysons corner','fairfax','reston','herndon','vienna','annandale','chantilly','centreville','burke','springfield','falls church','lorton','oakton','great falls','alexandria','clifton'].includes(a.city.toLowerCase()))||a.region==='DC')){
      const dc=a.region==='DC';
      const provider=dc?'DC Master Address Repository':'Fairfax County MAR';
      const endpoint=dc?'https://maps2.dcgis.dc.gov/dcgis/rest/services/DCGIS_DATA/Location_WebMercator/FeatureServer/0/query':'https://www.fairfaxcounty.gov/gisint1/rest/services/PLUS/DefaultMap/MapServer/0/query';
      const where=dc?"ADDRESS_NUMBER = "+house+(/^\d{5}$/.test(a.zip)?" AND ZIPCODE = "+a.zip:'')+" AND STATUS = 'ACTIVE'":"STREET_NUM IN ("+houseSql+") AND ZIP = '"+a.zip+"'";
      const fields=dc?'ADDRESS_NUMBER,ADDRESS_NUMBER_SUFFIX,STREET_NAME,STREET_TYPE,QUADRANT,CITY,STATE,ZIPCODE,STATUS':'STREET_NUM,STREET_NUM_SUF,STREET_PREFIX,STREET_NAME,STREET_TYPE,STREET_SUFFIX,CITY,STATE,ZIP';
      try{
        const data=await getJson(endpoint+'?'+new URLSearchParams({where,outFields:fields,returnGeometry:'true',outSR:'4326',f:'json',resultRecordCount:'100'}),provider);
        const raw=Array.isArray(data.features)?data.features:[];
        const hits=raw.map(f=>{
          const t=f.attributes||{};
          const street=dc?[String(t.ADDRESS_NUMBER??'')+String(t.ADDRESS_NUMBER_SUFFIX||'').trim(),t.STREET_NAME,t.STREET_TYPE,t.QUADRANT].filter(Boolean).join(' '):[String(t.STREET_NUM||'')+String(t.STREET_NUM_SUF||'').trim(),t.STREET_PREFIX,t.STREET_NAME,t.STREET_TYPE,t.STREET_SUFFIX].filter(Boolean).join(' ');
          return {name:a.street,street,address:[street,t.CITY,[t.STATE,dc?t.ZIPCODE:t.ZIP].filter(v=>v!=null).join(' ')].join(', '),city:t.CITY,region:t.STATE,country:'US',lat:f.geometry?.y,lng:f.geometry?.x};
        }).filter(p=>exactSourceAddress(a,p));
        // Never choose from a truncated or geographically conflicting response.
        const p=!data.exceededTransferLimit&&select(hits);
        report({provider,status:p?'matched':raw.length?'address mismatch or ambiguity':'no address points',returned:raw.length,matched:hits.length});
        if(p)return finish(p,provider,'address-point');
      }catch(e){report({provider,status:'request or parsing failed'});}
    }
    // Statewide Virginia address points cover Petersburg, Richmond and other
    // localities outside Fairfax. Require the source house, street and postal locality.
    if(a.region==='VA'&&house){
      const provider='Virginia statewide address points';
      const escSql=s=>String(s).replace(/'/g,"''");
      const parts=a.street.replace(/^\d{1,6}[a-z]?\s+/i,'').replace(/^(?:N|S|E|W|NE|NW|SE|SW)\s+/i,'').trim().split(/\s+/);
      const prefix=parts[0]||'';
      if(/^[a-z0-9'-]{1,40}$/i.test(prefix)){
        try{
          const where="ADDRNUM IN ("+houseSql+") AND STATE = 'VA' AND UPPER(STREET_NAME) LIKE '"+escSql(prefix.toUpperCase())+"%'"+(/^\d{5}$/.test(a.zip)?" AND ZIP_5 = "+a.zip:" AND UPPER(PO_NAME) = '"+escSql(a.city.toUpperCase())+"'");
          const endpoint='https://dsfmportal.dcr.virginia.gov/server/rest/services/CivilReference/Civil_Reference_Layers/MapServer/1/query';
          const fields='PREADDRNUM,ADDRNUM,ADDRNUMSUF,FULLNAME,PO_NAME,STATE,ZIP_5,STATUS';
          const query=where=>getJson(endpoint+'?'+new URLSearchParams({where,outFields:fields,returnGeometry:'true',outSR:'4326',f:'json',resultRecordCount:'100'}),provider);
          let data=await query(where);
          // The provider's STREET_NAME field is not consistently split from
          // directional prefixes. Broaden the retrieval, not the match criteria.
          if(!data.features?.length){
            const locality=/^\d{5}$/.test(a.zip)?"ZIP_5 = "+a.zip:"UPPER(PO_NAME) = '"+escSql(a.city.toUpperCase())+"'";
            data=await query("ADDRNUM IN ("+houseSql+") AND STATE = 'VA' AND "+locality);
          }
          const raw=Array.isArray(data.features)?data.features:[];
          const hits=raw.filter(f=>!/(retired|inactive|deleted|proposed)/i.test(f.attributes?.STATUS||'')).map(f=>{
            const t=f.attributes||{};
            const number=String(t.ADDRNUM||'').trim(), suffix=String(t.ADDRNUMSUF||'').trim();
            const combined=number+(!suffix||number.toUpperCase().endsWith(suffix.toUpperCase())?'':suffix);
            const street=[String(t.PREADDRNUM||'').trim()+combined.replace(/^(\d+)\s+([a-z])$/i,'$1$2'),t.FULLNAME].filter(Boolean).join(' ');
            return {name:a.street,street,address:[street,t.PO_NAME,[t.STATE,t.ZIP_5].filter(v=>v!=null).join(' ')].join(', '),city:t.PO_NAME,region:t.STATE,country:'US',lat:f.geometry?.y,lng:f.geometry?.x};
          }).filter(p=>exactSourceAddress(a,p));
          const p=!data.exceededTransferLimit&&select(hits);
          report({provider,status:p?'matched':raw.length?'address mismatch or ambiguity':'no address points',returned:raw.length,matched:hits.length});
          if(p)return finish(p,provider,'address-point');
        }catch{report({provider,status:'request or parsing failed'});}
      }
    }
    // A state address-point locator can outperform incomplete OSM business data.
    // Only point/subaddress candidates with full matching evidence are accepted.
    if(a.region==='MD'){
      for(const q of queries){
        try{
          const url='https://mdgeodata.md.gov/imap/rest/services/GeocodeServices/MD_MultiroleLocator/GeocodeServer/findAddressCandidates?'+new URLSearchParams({SingleLine:q,f:'json',outSR:'4326',outFields:'Addr_type,AddNum,StAddr,City,Region,RegionAbbr,Postal',maxLocations:'5'});
          const data=await getJson(url,'Maryland iMAP');
          const hits=(Array.isArray(data.candidates)?data.candidates:[]).filter(c=>c.score>=95&&['PointAddress','Subaddress'].includes(c.attributes?.Addr_type)).map(c=>{
            const t=c.attributes;
            return {name:a.street,lat:c.location?.y,lng:c.location?.x,street:t.StAddr||String(c.address||'').split(',')[0],housenumber:t.AddNum,address:[t.StAddr||String(c.address||'').split(',')[0],t.City,[t.RegionAbbr||t.Region,t.Postal].filter(Boolean).join(' ')].filter(Boolean).join(', '),city:t.City,region:t.RegionAbbr||t.Region,country:'US',kind:'address'};
          }).filter(p=>exactSourceAddress(a,p));
          const p=select(hits);
          report({provider:'Maryland iMAP',status:p?'matched':'no exact address',matched:hits.length});
          if(p)return finish(p,'Maryland iMAP','address-point');
        }catch{/* try next spelling/provider */}
      }
    }
    for(const q of queries){
      try{
        const res=await search(q,{lat:city?.lat,lng:city?.lng,limit:10,zoom:13});
        const hits=res.filter(p=>exactSourceAddress(a,p));
        const p=select(hits);
        report({provider:'Photon',status:p?'matched':'no exact address',returned:res.length,matched:hits.length});
        if(p)return finish(hits.find(p=>p.kind==='place:house'||p.kind.startsWith('building:'))||p,'Photon','address');
      }catch{report({provider:'Photon',status:'request failed'});}
    }
    // US Census coordinates are interpolated, not storefront verification.
    for(const q of queries){
      try{
        const data=await getJson('https://geocoding.geo.census.gov/geocoder/locations/onelineaddress?'+new URLSearchParams({address:q,benchmark:'Public_AR_Current',format:'json'}),'US Census');
        const matches=data?.result?.addressMatches;
        if(!Array.isArray(matches)){report({provider:'US Census',status:'invalid response'});continue;}
        const hits=matches.map(m=>({name:a.street,lat:m.coordinates?.y,lng:m.coordinates?.x,address:m.matchedAddress,street:String(m.matchedAddress||'').split(',')[0],city:m.addressComponents?.city,region:m.addressComponents?.state,country:'US',kind:'address'})).filter(p=>exactSourceAddress(a,p));
        const p=select(hits);
        report({provider:'US Census',status:p?'matched':'no exact address',returned:matches.length,matched:hits.length});
        if(p)return finish(p,'US Census','interpolated');
      }catch{report({provider:'US Census',status:'request or parsing failed'});}
    }
    return null;
  }

  // A suffixed address may share a building point with its base number.
  // Never return this as an exact match or silently promote it to a pin.
  async function resolveBaseBuilding(a,opts={}){
    const base=baseBuildingAddress(a);
    if(!base)return null;
    const p=await resolveSourceAddress(base,opts);
    if(!p||!exactSourceAddress(base,p))return null;
    return {...p,buildingAddress:p.address,address:a.address,precision:'building-approximate',kind:'address',isFood:false,osm:''};
  }

  // Free-form search for the review screen and road trips (towns, addresses, places).
  async function lookup(q, near) {
    const c = lookupCity(q);
    if (c) return [{ name: c.name, address: [c.name, c.region].filter(Boolean).join(', '), lat: c.lat, lng: c.lng, kind: 'place:city', isFood: false, osm: '' }];
    return search(q, { lat: near?.lat, lng: near?.lng, limit: 8, zoom: 10 });
  }

  return { search, reverse, findRestaurant, findAddress, resolveSourceAddress, resolveBaseBuilding, lookup };
}
