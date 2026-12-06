// Small offline gazetteer: turns "#dmvfood", "📍 Houston, TX" or "in nola" into a search area.
// Coordinates are approximate city centers, used only to bias place search.
// [name, region, country, lat, lng, aliases]
const RAW = [
  ['Washington', 'DC', 'US', 38.9072, -77.0369, ['dc', 'd.c.', 'washington dc', 'washingtondc', 'dmv', 'districtofcolumbia', 'the district']],
  ['Baltimore', 'MD', 'US', 39.2904, -76.6122, ['bmore', 'baltimore city']],
  ['Annapolis', 'MD', 'US', 38.9784, -76.4922, []],
  ['Silver Spring', 'MD', 'US', 38.9907, -77.0261, ['silverspring']],
  ['Bethesda', 'MD', 'US', 38.9807, -77.1003, []],
  ['Rockville', 'MD', 'US', 39.084, -77.1528, []],
  ['Fort Washington', 'MD', 'US', 38.7076, -77.0233, ['fortwashington']],
  ['Oxon Hill', 'MD', 'US', 38.8034, -76.9897, []],
  ['National Harbor', 'MD', 'US', 38.7826, -77.0168, ['nationalharbor']],
  ['Upper Marlboro', 'MD', 'US', 38.8159, -76.7497, []],
  ['Bowie', 'MD', 'US', 38.9426, -76.7302, []],
  ['Largo', 'MD', 'US', 38.8973, -76.8302, []],
  ['Hyattsville', 'MD', 'US', 38.9559, -76.9455, []],
  ['College Park', 'MD', 'US', 38.9807, -76.9369, []],
  ['Laurel', 'MD', 'US', 39.0993, -76.8483, []],
  ['Columbia', 'MD', 'US', 39.2037, -76.861, []],
  ['Frederick', 'MD', 'US', 39.4143, -77.4105, []],
  ['Waldorf', 'MD', 'US', 38.6243, -76.9391, []],
  ['Ocean City', 'MD', 'US', 38.3365, -75.0849, ['ocmd']],
  ['Arlington', 'VA', 'US', 38.8816, -77.091, []],
  ['Alexandria', 'VA', 'US', 38.8048, -77.0469, ['old town alexandria']],
  ['Fairfax', 'VA', 'US', 38.8462, -77.3064, []],
  ['Falls Church', 'VA', 'US', 38.8823, -77.1711, []],
  ['Tysons', 'VA', 'US', 38.9187, -77.2311, ['tysons corner']],
  ['Reston', 'VA', 'US', 38.9586, -77.357, []],
  ['Leesburg', 'VA', 'US', 39.1157, -77.5636, []],
  ['Woodbridge', 'VA', 'US', 38.6582, -77.2497, []],
  ['Annandale', 'VA', 'US', 38.8304, -77.1964, []],
  ['Springfield', 'VA', 'US', 38.7893, -77.1872, []],
  ['Richmond', 'VA', 'US', 37.5407, -77.436, ['rva']],
  ['Petersburg', 'VA', 'US', 37.2279, -77.4019, []],
  ['Hopewell', 'VA', 'US', 37.3043, -77.2872, []],
  ['Colonial Heights', 'VA', 'US', 37.2682, -77.4072, []],
  ['Chester', 'VA', 'US', 37.3568, -77.4416, []],
  ['Fredericksburg', 'VA', 'US', 38.3032, -77.4605, ['fxbg']],
  ['Norfolk', 'VA', 'US', 36.8508, -76.2859, []],
  ['Virginia Beach', 'VA', 'US', 36.8529, -75.978, ['vabeach', 'vb']],
  ['Hampton', 'VA', 'US', 37.0299, -76.3452, ['hampton roads', '757']],
  ['Newport News', 'VA', 'US', 37.0871, -76.473, []],
  ['Chesapeake', 'VA', 'US', 36.7682, -76.2875, []],
  ['Portsmouth', 'VA', 'US', 36.8354, -76.2983, []],
  ['Williamsburg', 'VA', 'US', 37.2707, -76.7075, []],
  ['Charlottesville', 'VA', 'US', 38.0293, -78.4767, ['cville']],
  ['Roanoke', 'VA', 'US', 37.271, -79.9414, []],
  ['New York', 'NY', 'US', 40.7128, -74.006, ['nyc', 'ny', 'newyork', 'newyorkcity', 'new york city', 'manhattan']],
  ['Brooklyn', 'NY', 'US', 40.6782, -73.9442, ['bk']],
  ['Queens', 'NY', 'US', 40.7282, -73.7949, []],
  ['Bronx', 'NY', 'US', 40.8448, -73.8648, ['the bronx']],
  ['Harlem', 'NY', 'US', 40.8116, -73.9465, []],
  ['Staten Island', 'NY', 'US', 40.5795, -74.1502, []],
  ['Philadelphia', 'PA', 'US', 39.9526, -75.1652, ['philly', 'phl']],
  ['Pittsburgh', 'PA', 'US', 40.4406, -79.9959, ['pgh']],
  ['Boston', 'MA', 'US', 42.3601, -71.0589, []],
  ['Providence', 'RI', 'US', 41.824, -71.4128, []],
  ['Hartford', 'CT', 'US', 41.7658, -72.6734, []],
  ['New Haven', 'CT', 'US', 41.3083, -72.9279, []],
  ['Newark', 'NJ', 'US', 40.7357, -74.1724, []],
  ['Jersey City', 'NJ', 'US', 40.7178, -74.0431, []],
  ['Atlantic City', 'NJ', 'US', 39.3643, -74.4229, []],
  ['Wilmington', 'DE', 'US', 39.7391, -75.5398, []],
  ['Raleigh', 'NC', 'US', 35.7796, -78.6382, []],
  ['Durham', 'NC', 'US', 35.994, -78.8986, []],
  ['Charlotte', 'NC', 'US', 35.2271, -80.8431, ['clt']],
  ['Greensboro', 'NC', 'US', 36.0726, -79.792, []],
  ['Asheville', 'NC', 'US', 35.5951, -82.5515, ['avl']],
  ['Charleston', 'SC', 'US', 32.7765, -79.9311, ['chs', 'chstn']],
  ['Columbia', 'SC', 'US', 34.0007, -81.0348, ['columbia sc']],
  ['Myrtle Beach', 'SC', 'US', 33.6891, -78.8867, []],
  ['Greenville', 'SC', 'US', 34.8526, -82.394, []],
  ['Atlanta', 'GA', 'US', 33.749, -84.388, ['atl', 'atlanta ga']],
  ['Savannah', 'GA', 'US', 32.0809, -81.0912, []],
  ['Jacksonville', 'FL', 'US', 30.3322, -81.6557, ['jax']],
  ['Orlando', 'FL', 'US', 28.5383, -81.3792, []],
  ['Tampa', 'FL', 'US', 27.9506, -82.4572, []],
  ['St. Petersburg', 'FL', 'US', 27.7676, -82.6403, ['st pete', 'stpete']],
  ['Miami', 'FL', 'US', 25.7617, -80.1918, ['mia', '305']],
  ['Fort Lauderdale', 'FL', 'US', 26.1224, -80.1373, []],
  ['Tallahassee', 'FL', 'US', 30.4383, -84.2807, []],
  ['Nashville', 'TN', 'US', 36.1627, -86.7816, ['nash', 'nashvegas']],
  ['Memphis', 'TN', 'US', 35.1495, -90.049, []],
  ['Knoxville', 'TN', 'US', 35.9606, -83.9207, []],
  ['Chattanooga', 'TN', 'US', 35.0456, -85.3097, []],
  ['Birmingham', 'AL', 'US', 33.5186, -86.8104, []],
  ['Montgomery', 'AL', 'US', 32.3792, -86.3077, []],
  ['Huntsville', 'AL', 'US', 34.7304, -86.5861, []],
  ['Mobile', 'AL', 'US', 30.6954, -88.0399, []],
  ['New Orleans', 'LA', 'US', 29.9511, -90.0715, ['nola']],
  ['Baton Rouge', 'LA', 'US', 30.4515, -91.1871, []],
  ['Lafayette', 'LA', 'US', 30.2241, -92.0198, []],
  ['Shreveport', 'LA', 'US', 32.5252, -93.7502, []],
  ['Jackson', 'MS', 'US', 32.2988, -90.1848, []],
  ['Louisville', 'KY', 'US', 38.2527, -85.7585, []],
  ['Lexington', 'KY', 'US', 38.0406, -84.5037, []],
  ['Cincinnati', 'OH', 'US', 39.1031, -84.512, ['cincy']],
  ['Columbus', 'OH', 'US', 39.9612, -82.9988, []],
  ['Cleveland', 'OH', 'US', 41.4993, -81.6944, []],
  ['Detroit', 'MI', 'US', 42.3314, -83.0458, []],
  ['Grand Rapids', 'MI', 'US', 42.9634, -85.6681, []],
  ['Chicago', 'IL', 'US', 41.8781, -87.6298, ['chi', 'chitown', 'chi-town']],
  ['Indianapolis', 'IN', 'US', 39.7684, -86.1581, ['indy']],
  ['Milwaukee', 'WI', 'US', 43.0389, -87.9065, []],
  ['Madison', 'WI', 'US', 43.0731, -89.4012, []],
  ['Minneapolis', 'MN', 'US', 44.9778, -93.265, ['mpls']],
  ['St. Paul', 'MN', 'US', 44.9537, -93.09, ['saint paul']],
  ['St. Louis', 'MO', 'US', 38.627, -90.1994, ['stl', 'saint louis']],
  ['Kansas City', 'MO', 'US', 39.0997, -94.5786, ['kc', 'kcmo']],
  ['Omaha', 'NE', 'US', 41.2565, -95.9345, []],
  ['Des Moines', 'IA', 'US', 41.5868, -93.625, []],
  ['Houston', 'TX', 'US', 29.7604, -95.3698, ['htx', 'htown', 'h-town', 'houston tx']],
  ['Dallas', 'TX', 'US', 32.7767, -96.797, ['dfw', 'big d']],
  ['Fort Worth', 'TX', 'US', 32.7555, -97.3308, []],
  ['Austin', 'TX', 'US', 30.2672, -97.7431, ['atx']],
  ['San Antonio', 'TX', 'US', 29.4241, -98.4936, ['satx']],
  ['El Paso', 'TX', 'US', 31.7619, -106.485, []],
  ['Oklahoma City', 'OK', 'US', 35.4676, -97.5164, ['okc']],
  ['Tulsa', 'OK', 'US', 36.154, -95.9928, []],
  ['Little Rock', 'AR', 'US', 34.7465, -92.2896, []],
  ['Denver', 'CO', 'US', 39.7392, -104.9903, []],
  ['Colorado Springs', 'CO', 'US', 38.8339, -104.8214, []],
  ['Salt Lake City', 'UT', 'US', 40.7608, -111.891, ['slc']],
  ['Phoenix', 'AZ', 'US', 33.4484, -112.074, ['phx']],
  ['Scottsdale', 'AZ', 'US', 33.4942, -111.9261, []],
  ['Tucson', 'AZ', 'US', 32.2226, -110.9747, []],
  ['Albuquerque', 'NM', 'US', 35.0844, -106.6504, ['abq']],
  ['Las Vegas', 'NV', 'US', 36.1699, -115.1398, ['vegas', 'lv', 'lasvegas']],
  ['Los Angeles', 'CA', 'US', 34.0522, -118.2437, ['la', 'losangeles', 'l.a.']],
  ['Long Beach', 'CA', 'US', 33.7701, -118.1937, []],
  ['Anaheim', 'CA', 'US', 33.8366, -117.9143, ['oc', 'orange county']],
  ['San Diego', 'CA', 'US', 32.7157, -117.1611, ['sd', 'sandiego']],
  ['San Francisco', 'CA', 'US', 37.7749, -122.4194, ['sf', 'bay area', 'bayarea', 'san fran']],
  ['Oakland', 'CA', 'US', 37.8044, -122.2712, []],
  ['San Jose', 'CA', 'US', 37.3382, -121.8863, []],
  ['Sacramento', 'CA', 'US', 38.5816, -121.4944, []],
  ['Fresno', 'CA', 'US', 36.7378, -119.7871, []],
  ['Portland', 'OR', 'US', 45.5152, -122.6784, ['pdx']],
  ['Seattle', 'WA', 'US', 47.6062, -122.3321, []],
  ['Boise', 'ID', 'US', 43.615, -116.2023, []],
  ['Honolulu', 'HI', 'US', 21.3069, -157.8583, []],
  ['Anchorage', 'AK', 'US', 61.2181, -149.9003, []],
  ['San Juan', 'PR', 'US', 18.4655, -66.1057, []],
  ['Toronto', 'ON', 'CA', 43.6532, -79.3832, ['the 6ix', '6ix']],
  ['Montreal', 'QC', 'CA', 45.5017, -73.5673, ['mtl']],
  ['Vancouver', 'BC', 'CA', 49.2827, -123.1207, []],
  ['Mexico City', '', 'MX', 19.4326, -99.1332, ['cdmx']],
  ['Tijuana', '', 'MX', 32.5149, -117.0382, []],
  ['London', '', 'GB', 51.5072, -0.1276, []],
  ['Paris', '', 'FR', 48.8566, 2.3522, []],
  ['Rome', '', 'IT', 41.9028, 12.4964, ['roma']],
  ['Madrid', '', 'ES', 40.4168, -3.7038, []],
  ['Barcelona', '', 'ES', 41.3874, 2.1686, []],
  ['Lisbon', '', 'PT', 38.7223, -9.1393, ['lisboa']],
  ['Amsterdam', '', 'NL', 52.3676, 4.9041, []],
  ['Berlin', '', 'DE', 52.52, 13.405, []],
  ['Istanbul', '', 'TR', 41.0082, 28.9784, []],
  ['Dubai', '', 'AE', 25.2048, 55.2708, []],
  ['Tokyo', '', 'JP', 35.6762, 139.6503, []],
  ['Osaka', '', 'JP', 34.6937, 135.5023, []],
  ['Seoul', '', 'KR', 37.5665, 126.978, []],
  ['Bangkok', '', 'TH', 13.7563, 100.5018, []],
  ['Singapore', '', 'SG', 1.3521, 103.8198, []],
  ['Hong Kong', '', 'HK', 22.3193, 114.1694, []],
  ['Lagos', '', 'NG', 6.5244, 3.3792, []],
  ['Accra', '', 'GH', 5.6037, -0.187, []],
  ['Kingston', '', 'JM', 17.9714, -76.792, []],
];

export const US_STATES = {
  AL: 'Alabama', AK: 'Alaska', AZ: 'Arizona', AR: 'Arkansas', CA: 'California', CO: 'Colorado', CT: 'Connecticut',
  DE: 'Delaware', DC: 'District of Columbia', FL: 'Florida', GA: 'Georgia', HI: 'Hawaii', ID: 'Idaho', IL: 'Illinois',
  IN: 'Indiana', IA: 'Iowa', KS: 'Kansas', KY: 'Kentucky', LA: 'Louisiana', ME: 'Maine', MD: 'Maryland',
  MA: 'Massachusetts', MI: 'Michigan', MN: 'Minnesota', MS: 'Mississippi', MO: 'Missouri', MT: 'Montana',
  NE: 'Nebraska', NV: 'Nevada', NH: 'New Hampshire', NJ: 'New Jersey', NM: 'New Mexico', NY: 'New York',
  NC: 'North Carolina', ND: 'North Dakota', OH: 'Ohio', OK: 'Oklahoma', OR: 'Oregon', PA: 'Pennsylvania',
  PR: 'Puerto Rico', RI: 'Rhode Island', SC: 'South Carolina', SD: 'South Dakota', TN: 'Tennessee', TX: 'Texas',
  UT: 'Utah', VT: 'Vermont', VA: 'Virginia', WA: 'Washington', WV: 'West Virginia', WI: 'Wisconsin', WY: 'Wyoming',
};

export const CITIES = RAW.map(([name, region, country, lat, lng, aliases]) => ({ name, region, country, lat, lng, aliases }));

function key(s) {
  return String(s || '').toLowerCase().normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9]+/g, '');
}

const INDEX = new Map();
for (const c of CITIES) {
  const keys = [c.name, ...c.aliases];
  if (c.region) keys.push(c.name + c.region, c.name + ' ' + c.region);
  for (const k of keys) {
    const kk = key(k);
    if (kk && !INDEX.has(kk)) INDEX.set(kk, c);
  }
}

// Exact lookup by name, alias or "City ST".
export function lookupCity(text, regionHint) {
  if (!text) return null;
  const k = key(text);
  if (!k) return null;
  if (regionHint) {
    const withRegion = CITIES.find((c) => key(c.name) === k && key(c.region) === key(regionHint));
    if (withRegion) return withRegion;
  }
  return INDEX.get(k) || null;
}

const TAG_SUFFIXES = ['foodies', 'foodie', 'foodscene', 'foodblogger', 'foodguide', 'foodspots', 'food', 'eats', 'eatz', 'eating',
  'eat', 'restaurants', 'restaurant', 'brunch', 'dining', 'hiddengems', 'spots', 'tiktok', 'things', 'thingstodo'];

// "#dmvfoodie" -> Washington DC. Returns a city or null.
export function cityFromHashtag(tag) {
  let k = key(tag);
  for (let i = 0; i < 3 && k && k.length >= 2; i++) {
    const hit = INDEX.get(k);
    if (hit) return hit;
    const suffix = TAG_SUFFIXES.find((s) => k.endsWith(s) && k.length > s.length + 1);
    if (!suffix) return null;
    k = k.slice(0, -suffix.length);
  }
  return null;
}

export function cityLabel(c) {
  if (!c) return '';
  return c.region ? `${c.name}, ${c.region}` : c.name;
}
