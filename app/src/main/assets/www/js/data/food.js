// Food vocabulary used by the free (no-AI) extractor and for pin emoji.
// Each cuisine: id, label, emoji, words that signal the cuisine, and dish names worth saving.

export const CUISINES = [
  { id: 'bbq', label: 'BBQ', emoji: '🍖', words: ['bbq', 'barbecue', 'barbeque', 'smokehouse', 'pitmaster', 'smoked meat'],
    dishes: ['brisket', 'burnt ends', 'pulled pork', 'pork ribs', 'beef ribs', 'beef rib', 'ribs', 'smoked turkey', 'sausage link', 'hot links', 'rib tips'] },
  { id: 'mexican', label: 'Mexican', emoji: '🌮', words: ['taqueria', 'mexican', 'tex-mex', 'tex mex', 'cantina', 'mariscos'],
    dishes: ['birria tacos', 'quesabirria', 'birria', 'al pastor', 'carnitas', 'tacos', 'taco', 'burrito', 'enchiladas', 'tamales', 'elote', 'quesadilla', 'churros', 'pozole', 'mole', 'torta', 'chilaquiles', 'carne asada', 'nachos', 'queso'] },
  { id: 'pizza', label: 'Pizza', emoji: '🍕', words: ['pizzeria', 'pizza', 'pizza shop'],
    dishes: ['detroit style pizza', 'neapolitan pizza', 'grandma slice', 'pepperoni pizza', 'pepperoni cups', 'pizza', 'slice', 'calzone', 'stromboli', 'garlic knots'] },
  { id: 'burgers', label: 'Burgers', emoji: '🍔', words: ['burger joint', 'burger bar', 'burgers'],
    dishes: ['smash burger', 'smashburger', 'double cheeseburger', 'cheeseburger', 'burger', 'patty melt', 'animal fries', 'loaded fries', 'onion rings'] },
  { id: 'chicken', label: 'Chicken', emoji: '🍗', words: ['chicken shack', 'wing spot', 'wing joint'],
    dishes: ['nashville hot chicken', 'hot chicken', 'fried chicken', 'chicken sandwich', 'chicken wings', 'wings', 'lemon pepper wings', 'chicken tenders', 'tenders', 'chicken and waffles', 'rotisserie chicken'] },
  { id: 'seafood', label: 'Seafood', emoji: '🦀', words: ['seafood', 'crab house', 'raw bar', 'fish market', 'oyster bar'],
    dishes: ['crab cakes', 'crab cake', 'steamed crabs', 'blue crabs', 'crab legs', 'lobster roll', 'lobster', 'oysters', 'shrimp po boy', 'po boy', 'seafood boil', 'crawfish', 'fried fish', 'fish and chips', 'shrimp', 'scallops', 'mussels', 'clam chowder', 'poke bowl', 'poke'] },
  { id: 'sushi', label: 'Sushi', emoji: '🍣', words: ['sushi', 'omakase', 'sushi bar'],
    dishes: ['omakase', 'sashimi', 'nigiri', 'hand roll', 'sushi roll', 'spicy tuna', 'toro', 'uni'] },
  { id: 'noodles', label: 'Ramen & noodles', emoji: '🍜', words: ['ramen shop', 'noodle house', 'noodle bar', 'pho'],
    dishes: ['tonkotsu ramen', 'ramen', 'pho', 'udon', 'soba', 'laksa', 'dan dan noodles', 'hand pulled noodles', 'biang biang noodles', 'lo mein', 'pad thai', 'bun bo hue', 'drunken noodles'] },
  { id: 'chinese', label: 'Chinese', emoji: '🥟', words: ['chinese', 'szechuan', 'sichuan', 'cantonese', 'dim sum', 'hot pot', 'hotpot'],
    dishes: ['soup dumplings', 'xiao long bao', 'dumplings', 'dim sum', 'bao', 'peking duck', 'wontons', 'char siu', 'mapo tofu', 'general tso', 'scallion pancake', 'hot pot'] },
  { id: 'japanese', label: 'Japanese', emoji: '🍱', words: ['japanese', 'izakaya'],
    dishes: ['katsu sando', 'tonkatsu', 'katsu', 'yakitori', 'takoyaki', 'okonomiyaki', 'onigiri', 'donburi', 'wagyu'] },
  { id: 'korean', label: 'Korean', emoji: '🥢', words: ['korean', 'kbbq', 'korean bbq'],
    dishes: ['korean fried chicken', 'bibimbap', 'bulgogi', 'tteokbokki', 'galbi', 'kimchi fried rice', 'soondubu', 'korean corn dog'] },
  { id: 'thai', label: 'Thai', emoji: '🍛', words: ['thai'],
    dishes: ['khao soi', 'green curry', 'tom yum', 'larb', 'pad see ew', 'massaman curry', 'mango sticky rice', 'boat noodles'] },
  { id: 'indian', label: 'Indian', emoji: '🍛', words: ['indian', 'desi', 'punjabi', 'south indian'],
    dishes: ['butter chicken', 'chicken tikka masala', 'tikka masala', 'biryani', 'naan', 'dosa', 'samosa', 'tandoori chicken', 'chaat', 'paneer', 'vindaloo', 'vada pav'] },
  { id: 'vietnamese', label: 'Vietnamese', emoji: '🥖', words: ['vietnamese'],
    dishes: ['banh mi', 'spring rolls', 'com tam', 'banh xeo'] },
  { id: 'italian', label: 'Italian', emoji: '🍝', words: ['italian', 'trattoria', 'osteria', 'ristorante'],
    dishes: ['cacio e pepe', 'carbonara', 'vodka pasta', 'rigatoni', 'lasagna', 'gnocchi', 'risotto', 'spaghetti', 'ravioli', 'tiramisu', 'meatballs', 'chicken parm', 'pasta', 'burrata', 'cannoli'] },
  { id: 'steak', label: 'Steakhouse', emoji: '🥩', words: ['steakhouse', 'chophouse', 'steak house'],
    dishes: ['tomahawk steak', 'tomahawk', 'ribeye', 'filet mignon', 'prime rib', 'wagyu steak', 'steak frites', 'steak'] },
  { id: 'sandwiches', label: 'Sandwiches', emoji: '🥪', words: ['deli', 'sandwich shop', 'sub shop', 'hoagie'],
    dishes: ['philly cheesesteak', 'cheesesteak', 'pastrami sandwich', 'pastrami', 'reuben', 'italian sub', 'chopped cheese', 'grilled cheese', 'half smoke', 'hot dog', 'sandwich', 'hoagie', 'cuban sandwich'] },
  { id: 'breakfast', label: 'Breakfast & brunch', emoji: '🥞', words: ['brunch', 'breakfast', 'diner'],
    dishes: ['chicken and waffles', 'french toast', 'pancakes', 'waffles', 'eggs benedict', 'biscuits and gravy', 'breakfast sandwich', 'breakfast burrito', 'omelet', 'shrimp and grits', 'bagel'] },
  { id: 'bakery', label: 'Bakery', emoji: '🥐', words: ['bakery', 'patisserie', 'boulangerie', 'donut shop', 'doughnut shop'],
    dishes: ['croissant', 'cinnamon roll', 'sourdough', 'donuts', 'doughnuts', 'donut', 'cookies', 'cookie', 'pastries', 'kouign amann', 'bagels'] },
  { id: 'dessert', label: 'Dessert', emoji: '🍰', words: ['dessert', 'dessert bar', 'sweets'],
    dishes: ['banana pudding', 'cheesecake', 'peach cobbler', 'cupcakes', 'brownie', 'macarons', 'crepes', 'cake', 'pie', 'sweet potato pie'] },
  { id: 'icecream', label: 'Ice cream', emoji: '🍦', words: ['ice cream shop', 'creamery', 'gelateria'],
    dishes: ['ice cream', 'gelato', 'soft serve', 'frozen custard', 'milkshake', 'sundae', 'italian ice'] },
  { id: 'coffee', label: 'Coffee & tea', emoji: '☕', words: ['coffee shop', 'cafe', 'café', 'coffee', 'tea house', 'boba shop'],
    dishes: ['latte', 'espresso', 'cold brew', 'matcha latte', 'matcha', 'boba', 'bubble tea', 'chai'] },
  { id: 'soul', label: 'Soul food', emoji: '🍲', words: ['soul food', 'southern', 'cajun', 'creole', 'lowcountry'],
    dishes: ['oxtails', 'oxtail', 'mac and cheese', 'collard greens', 'candied yams', 'smothered pork chops', 'gumbo', 'jambalaya', 'fried catfish', 'cornbread', 'red beans and rice', 'beignets'] },
  { id: 'caribbean', label: 'Caribbean', emoji: '🌴', words: ['caribbean', 'jamaican', 'haitian', 'trini', 'trinidadian', 'puerto rican', 'dominican'],
    dishes: ['jerk chicken', 'jerk pork', 'curry goat', 'beef patty', 'oxtail stew', 'griot', 'doubles', 'roti', 'plantains', 'mofongo', 'pernil'] },
  { id: 'mediterranean', label: 'Mediterranean', emoji: '🧆', words: ['mediterranean', 'greek', 'lebanese', 'turkish', 'middle eastern', 'halal', 'persian'],
    dishes: ['shawarma', 'falafel', 'gyro', 'gyros', 'doner', 'kebab', 'kabob', 'hummus', 'baklava', 'halal cart', 'chicken over rice', 'kunafa'] },
  { id: 'african', label: 'African', emoji: '🍛', words: ['ethiopian', 'nigerian', 'ghanaian', 'senegalese', 'west african', 'eritrean', 'somali'],
    dishes: ['injera', 'jollof rice', 'jollof', 'suya', 'egusi', 'fufu', 'doro wat', 'kitfo', 'puff puff', 'thieboudienne'] },
  { id: 'latin', label: 'Latin', emoji: '🫓', words: ['salvadoran', 'peruvian', 'colombian', 'venezuelan', 'cuban', 'brazilian', 'argentinian', 'latin'],
    dishes: ['pupusas', 'pupusa', 'arepas', 'arepa', 'empanadas', 'empanada', 'ceviche', 'lomo saltado', 'pollo a la brasa', 'churrasco', 'tres leches', 'tequenos'] },
  { id: 'healthy', label: 'Fresh & vegan', emoji: '🥗', words: ['vegan', 'plant based', 'plant-based', 'vegetarian', 'juice bar'],
    dishes: ['acai bowl', 'smoothie bowl', 'grain bowl', 'salad', 'smoothie'] },
  { id: 'drinks', label: 'Bars & drinks', emoji: '🍸', words: ['cocktail bar', 'speakeasy', 'brewery', 'wine bar', 'rooftop bar', 'lounge', 'taproom', 'pub'],
    dishes: ['cocktail', 'cocktails', 'margarita', 'craft beer', 'old fashioned', 'espresso martini'] },
];

export const DEFAULT_EMOJI = '🍽️';

// Words that suggest a post is about food at a real place.
export const FOOD_SIGNALS = [
  'food', 'foodie', 'foodies', 'eats', 'eat', 'restaurant', 'menu', 'order', 'ordered', 'delicious', 'tasty', 'yummy',
  'hungry', 'must try', 'must-try', 'hidden gem', 'spot', 'review', 'bite', 'flavor', 'flavour', 'chef', 'dinner',
  'lunch', 'brunch', 'breakfast', 'dessert', 'food truck', 'mukbang', 'foodtok', 'foodreview', 'worth it', 'portion',
  'fire', 'bussin', 'drive-thru', 'drive thru', 'takeout', 'dine', 'dining', 'kitchen', 'grill', 'cafe', 'bakery',
];

// Suffixes that usually end a business name on a sign or caption line.
export const VENUE_SUFFIXES = [
  'restaurant', 'cafe', 'café', 'grill', 'kitchen', 'bbq', 'barbecue', 'pizza', 'pizzeria', 'tacos', 'taqueria',
  'bakery', 'diner', 'bistro', 'eatery', 'deli', 'smokehouse', 'steakhouse', 'tavern', 'brewing', 'brewery',
  'ramen', 'sushi', 'noodle', 'noodles', 'burgers', 'burger', 'chicken', 'wings', 'seafood', 'crab house',
  'creamery', 'donuts', 'doughnuts', 'crabs', 'crab shack', 'oyster bar', 'coffee', 'roasters', 'cantina', 'trattoria', 'osteria', 'house', 'shack',
  'spot', 'joint', 'market', 'truck', 'co.', 'company', 'bar', 'lounge', 'cookhouse', 'chophouse', 'pho',
];

// Accounts and tags that are never the restaurant.
export const NOT_A_PLACE_HANDLES = new Set([
  'tiktok', 'instagram', 'facebook', 'youtube', 'reels', 'capcut', 'foryou', 'fyp', 'foryoupage', 'explore',
  'doordash', 'ubereats', 'grubhub', 'yelp', 'google', 'googlemaps', 'opentable', 'resy', 'tock', 'postmates',
]);

const ALL = [];
for (const c of CUISINES) {
  for (const w of c.words) ALL.push({ term: w, cuisine: c.id, kind: 'cuisine' });
  for (const d of c.dishes) ALL.push({ term: d, cuisine: c.id, kind: 'dish' });
}
// Longest first so "birria tacos" wins over "tacos".
ALL.sort((a, b) => b.term.length - a.term.length);
export const FOOD_TERMS = ALL;

export function cuisineById(id) {
  return CUISINES.find((c) => c.id === id) || null;
}

export function emojiFor(cuisineIdOrLabel) {
  if (!cuisineIdOrLabel) return DEFAULT_EMOJI;
  const key = String(cuisineIdOrLabel).toLowerCase();
  const hit = CUISINES.find((c) => c.id === key || c.label.toLowerCase() === key);
  if (hit) return hit.emoji;
  // Free-text cuisine from AI: match on words.
  for (const t of FOOD_TERMS) {
    if (key.includes(t.term)) return cuisineById(t.cuisine).emoji;
  }
  return DEFAULT_EMOJI;
}

export function cuisineFromText(label) {
  if (!label) return null;
  const key = String(label).toLowerCase();
  const direct = CUISINES.find((c) => c.id === key || c.label.toLowerCase() === key);
  if (direct) return direct.id;
  for (const t of FOOD_TERMS) if (key.includes(t.term)) return t.cuisine;
  return null;
}
