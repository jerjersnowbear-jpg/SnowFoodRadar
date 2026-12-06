// Sample spots so a new user can explore the map before sharing anything.
// All names and creators are made up and every item is marked as a sample.

const S = [
  { name: 'Smoke & Ember Pit (sample)', lat: 38.9937, lng: -77.0281, city: 'Silver Spring', region: 'MD', cuisine: 'bbq', emoji: '🍖', dishes: ['Brisket', 'Burnt ends', 'Mac and cheese'], status: 'want', vids: [['tiktok', 'The brisket bark on this is unreal 🔥 📍 Smoke & Ember Pit, Silver Spring'], ['instagram', 'Burnt ends Saturday. Get there before noon.']] },
  { name: 'La Lunita Taqueria (sample)', lat: 38.9289, lng: -77.0324, city: 'Washington', region: 'DC', cuisine: 'mexican', emoji: '🌮', dishes: ['Birria tacos', 'Elote'], status: 'want', vids: [['tiktok', 'Best birria in the DMV?? 📍 La Lunita Taqueria #dcfood'], ['facebook', 'Consomé so good I drank the cup']] },
  { name: "Mama Dee's Soul Kitchen (sample)", lat: 38.7372, lng: -77.0011, city: 'Fort Washington', region: 'MD', cuisine: 'soul', emoji: '🍲', dishes: ['Oxtails', 'Candied yams', 'Peach cobbler'], status: 'been', verdict: 'yes', rating: 5, vids: [['instagram', 'Sunday oxtails at Mama Dee\'s. Trust me.']] },
  { name: 'Golden Leaf Dumpling House (sample)', lat: 39.0838, lng: -77.1528, city: 'Rockville', region: 'MD', cuisine: 'chinese', emoji: '🥟', dishes: ['Soup dumplings', 'Scallion pancake'], status: 'want', vids: [['tiktok', 'Soup dumplings that actually have soup 🥟 Rockville']] },
  { name: 'Harbor Light Crab Shack (sample)', lat: 38.9765, lng: -76.4870, city: 'Annapolis', region: 'MD', cuisine: 'seafood', emoji: '🦀', dishes: ['Steamed crabs', 'Crab cakes'], status: 'want', vids: [['facebook', 'Old Bay everything. Crab cakes with zero filler.'], ['tiktok', 'Annapolis crab feast 🦀'], ['instagram', 'Jumbo lump only']] },
  { name: 'Sweet Bay Creamery (sample)', lat: 38.8051, lng: -77.0434, city: 'Alexandria', region: 'VA', cuisine: 'icecream', emoji: '🍦', dishes: ['Honey lavender ice cream'], status: 'been', verdict: 'maybe', rating: 4, vids: [['instagram', 'Old Town ice cream walk 🍦']] },
  { name: 'Corner Slice Bar (sample)', lat: 38.8863, lng: -77.0947, city: 'Arlington', region: 'VA', cuisine: 'pizza', emoji: '🍕', dishes: ['Pepperoni cups', 'Grandma slice'], status: 'want', vids: [['tiktok', 'Grandma slice + pepperoni cups combo 🍕']] },
  { name: 'Irie Fire Jerk Spot (sample)', lat: 38.9003, lng: -76.8303, city: 'Largo', region: 'MD', cuisine: 'caribbean', emoji: '🌴', dishes: ['Jerk chicken', 'Beef patty', 'Curry goat'], status: 'want', vids: [['tiktok', 'Jerk chicken off the drum 🔥 PG County']] },
  { name: 'Riverside Biscuit Co. (sample)', lat: 37.5317, lng: -77.4339, city: 'Richmond', region: 'VA', cuisine: 'breakfast', emoji: '🥞', dishes: ['Chicken biscuit', 'Shrimp and grits'], status: 'want', vids: [['instagram', 'RVA brunch spot worth the drive down 95']] },
];

export function loadSamples(store) {
  let n = 0;
  for (const s of S) {
    if (store.db.places.some((p) => p.name === s.name)) continue;
    const p = store.addPlace({ name: s.name, lat: s.lat, lng: s.lng, city: s.city, region: s.region, country: 'US', address: `${s.city}, ${s.region}`, cuisine: s.cuisine, emoji: s.emoji, status: s.status, verdict: s.verdict || null, rating: s.rating || null, sample: true, match: { by: 'sample', why: 'sample data' } });
    s.vids.forEach(([platform, caption], i) => {
      const src = store.addSource({ platform, url: '', key: null, author: 'Sample creator ' + (i + 1), caption, title: caption, status: 'pinned', sample: true, analysis: { by: 'sample', places: [] } });
      store.link(p.id, src.id, i === 0 ? s.dishes : s.dishes.slice(0, 1));
    });
    n++;
  }
  return n;
}

export function clearSamples(store) {
  const placeIds = store.db.places.filter((p) => p.sample).map((p) => p.id);
  const sourceIds = store.db.sources.filter((s) => s.sample).map((s) => s.id);
  for (const id of placeIds) store.removePlace(id);
  for (const id of sourceIds) store.removeSource(id);
  return placeIds.length;
}
