// Food for delivery mode: orders from local businesses (food.json) and low-poly models
import * as THREE from './lib/three.module.min.js';
import { moreModels } from './food_more.js?v=3';

// kind of place -> model -> dishes
const MENU = {
  acai: { acai: ['Açaí bowl', 'Berry açaí bowl'], smoothie: ['Berry smoothie'] },
  african: { curry: ['Peanut stew', 'Jollof rice'], roast: ['Grilled chicken'],
    fish: ['Grilled tilapia'] },
  american: { burger: ['Cheeseburger', 'Bacon burger'], club: ['Club sandwich', 'Turkey club'],
    steak: ['Steak dinner'], salad: ['Cobb salad'], soup: ['Tomato soup'],
    fries: ['Loaded fries'], wings: ['Buffalo wings'], pie: ['Apple pie'],
    shake: ['Vanilla shake'] },
  asian: { noodles: ['Stir-fried noodles'], friedrice: ['Egg fried rice'],
    takeout: ['Teriyaki chicken', 'Orange chicken'], dumplings: ['Potstickers'],
    springroll: ['Egg rolls'] },
  bagel: { bagel: ['Toasted bagel', 'Everything bagel'], icedcoffee: ['Iced coffee'],
    eggs: ['Egg sandwich'] },
  bakery: { cookie: ['Fresh cookies'], croissant: ['Butter croissant', 'Almond croissant'],
    muffin: ['Blueberry muffin'], cupcake: ['Vanilla cupcakes'], cake: ['Strawberry cake'],
    pie: ['Cherry pie'], cinnamon: ['Cinnamon roll'], macaron: ['Macarons'],
    brownie: ['Fudge brownies'] },
  bbq: { sandwich: ['Pulled pork sandwich', 'Brisket sandwich'],
    ribs: ['Rack of ribs', 'Baby back ribs'], corn: ['Corn on the cob'],
    roast: ['Smoked chicken'] },
  breakfast: { pancakes: ['Pancakes', 'Blueberry pancakes'], waffle: ['Belgian waffle'],
    eggs: ['Eggs and bacon', 'Sunny-side-up eggs'], muffin: ['Banana muffin'], tea: ['Hot tea'] },
  bubble_tea: { boba: ['Boba milk tea', 'Taro milk tea', 'Brown sugar boba'],
    matcha: ['Matcha milk tea'], smoothie: ['Mango slush'], tea: ['Oolong tea'] },
  burger: { burger: ['Cheeseburger', 'Double cheeseburger'],
    fries: ['Large fries', 'Cheese fries'], shake: ['Strawberry shake', 'Vanilla shake'],
    soda: ['Large soda'], hotdog: ['Chili dog'] },
  burrito: { burrito: ['Steak burrito', 'Bean burrito'], taco: ['Steak tacos'],
    quesadilla: ['Cheese quesadilla'], nachos: ['Nachos'] },
  calzone: { calzone: ['Calzone', 'Spinach calzone'], cookie: ['Warm cookie'] },
  caribbean: { roast: ['Jerk chicken'], friedrice: ['Rice and beans'], shrimp: ['Coconut shrimp'],
    curry: ['Curry goat'] },
  chicken: { drumstick: ['Fried chicken', 'Chicken dinner'], wings: ['Hot wings'],
    fries: ['Seasoned fries'], sandwich: ['Chicken sandwich'], corn: ['Sweet corn'] },
  chinese: { noodles: ['Lo mein'], ramen: ['Beef noodle soup'],
    friedrice: ['Yangzhou fried rice'],
    takeout: ['Kung pao chicken', 'Sweet and sour pork', 'General Tso\'s chicken'],
    dumplings: ['Pork dumplings', 'Soup dumplings'], springroll: ['Spring rolls', 'Egg rolls'],
    shrimp: ['Salt and pepper shrimp'] },
  chocolate: { chocolates: ['Box of chocolates', 'Chocolate truffles'], apple: ['Caramel apple'] },
  coffee: { coffee: ['Latte', 'Cappuccino', 'Mocha', 'Americano'],
    icedcoffee: ['Cold brew', 'Iced latte'], tea: ['Chai', 'Earl Grey'], croissant: ['Croissant'],
    muffin: ['Blueberry muffin'], macaron: ['Macarons'], brownie: ['Brownie'] },
  cookie: { cookie: ['Warm cookies', 'Chocolate chip cookies', 'Sugar cookies'],
    brownie: ['Brownies'], sundae: ['Cookie sundae'] },
  crepe: { crepe: ['Strawberry crepe', 'Banana crepe', 'Chocolate crepe'],
    sundae: ['Crepe sundae'] },
  dimsum: { dumplings: ['Shrimp dumplings', 'Pork buns'], springroll: ['Spring rolls'],
    noodles: ['Wonton noodles'] },
  donut: { donut: ['Glazed donut', 'Sprinkle donuts', 'Half dozen donuts'],
    cinnamon: ['Cinnamon roll'], icedcoffee: ['Iced coffee'], churro: ['Churros'] },
  ethiopian: { curry: ['Lentil wot', 'Doro wot'], salad: ['Veggie platter'] },
  frozen_yogurt: { froyo: ['Frozen yogurt', 'Mango froyo'] },
  gyro: { gyro: ['Gyro', 'Chicken gyro'], fries: ['Greek fries'], salad: ['Greek salad'],
    falafel: ['Falafel plate'] },
  hotdog: { hotdog: ['Hot dog', 'Chicago dog'], corndog: ['Corn dog'], pretzel: ['Soft pretzel'],
    nachos: ['Nachos'], popcorn: ['Popcorn'], soda: ['Large soda'] },
  grocery: { watermelon: ['Watermelon'], apple: ['Bag of apples'], roast: ['Rotisserie chicken'],
    corn: ['Fresh corn'], pie: ['Pumpkin pie'], cake: ['Birthday cake'], popcorn: ['Popcorn'] },
  hotpot: { ramen: ['Hot pot for two'], dumplings: ['Dumplings'], shrimp: ['Shrimp platter'] },
  ice_cream: { cone: ['Strawberry cone', 'Double scoop'],
    sundae: ['Hot fudge sundae', 'Banana split'], shake: ['Chocolate shake', 'Strawberry shake'],
    waffle: ['Waffle and ice cream'] },
  indian: { curry: ['Chana masala', 'Butter chicken', 'Palak paneer'],
    friedrice: ['Chicken biryani'], samosa: ['Samosas', 'Vegetable samosas'],
    kebab: ['Seekh kebab', 'Tandoori skewers'], tea: ['Masala chai'] },
  italian: { spaghetti: ['Spaghetti and meatballs', 'Spaghetti marinara'],
    wholepizza: ['Margherita pizza'], calzone: ['Calzone'], salad: ['Caesar salad'],
    soup: ['Minestrone'], cake: ['Tiramisu'] },
  japanese: { sushi: ['Salmon nigiri'], maki: ['Spicy tuna roll', 'California roll'],
    ramen: ['Ramen'], noodles: ['Udon'], shrimp: ['Shrimp tempura'], onigiri: ['Onigiri'],
    dumplings: ['Gyoza'] },
  juice: { smoothie: ['Mango smoothie', 'Strawberry banana smoothie', 'Peach smoothie'],
    acai: ['Smoothie bowl'] },
  kimbap: { maki: ['Kimbap', 'Tuna kimbap'], ramen: ['Ramyeon'], onigiri: ['Rice ball'] },
  korean: { bibimbap: ['Bibimbap', 'Dolsot bibimbap'], soup: ['Kimchi stew', 'Tofu stew'],
    maki: ['Kimbap'], noodles: ['Japchae'], ribs: ['Galbi'], drumstick: ['Korean fried chicken'] },
  malatang: { soup: ['Malatang', 'Spicy malatang'], ramen: ['Malatang noodles'] },
  mediterranean: { gyro: ['Chicken shawarma', 'Falafel wrap'], falafel: ['Falafel plate'],
    kebab: ['Shish kebab', 'Chicken skewers'], salad: ['Fattoush'], soup: ['Lentil soup'] },
  mexican: { taco: ['Tacos', 'Chicken tacos', 'Steak tacos'],
    burrito: ['Burrito', 'Breakfast burrito'], quesadilla: ['Quesadilla'],
    nachos: ['Nachos supreme'], corn: ['Elote'], churro: ['Churros'], soup: ['Pozole'] },
  noodle: { noodles: ['Noodle bowl'], ramen: ['Noodle soup'], spaghetti: ['Buttered noodles'],
    takeout: ['Takeout noodles'] },
  pizza: { pizza: ['Pepperoni slice', 'Cheese slice'],
    wholepizza: ['Large pepperoni pizza', 'Sausage pizza', 'Deep dish pizza'],
    wings: ['Garlic wings'], calzone: ['Stromboli'], soda: ['Two-liter soda'] },
  poke: { poke: ['Salmon poke bowl', 'Tuna poke bowl', 'Spicy poke bowl'],
    onigiri: ['Spam musubi'] },
  pub: { burger: ['Pub burger', 'Mushroom burger'], wings: ['Buffalo wings', 'BBQ wings'],
    nachos: ['Loaded nachos'], pretzel: ['Soft pretzel'],
    fries: ['Basket of fries', 'Cheese fries'], fish: ['Fish fry'], club: ['Club sandwich'],
    hotdog: ['Bratwurst'], popcorn: ['Popcorn'] },
  ramen: { ramen: ['Tonkotsu ramen', 'Miso ramen', 'Shoyu ramen', 'Spicy ramen'],
    dumplings: ['Gyoza'], onigiri: ['Onigiri'] },
  salad: { salad: ['Harvest salad', 'Kale salad'], bibimbap: ['Grain bowl'],
    soup: ['Tomato bisque'], smoothie: ['Green smoothie'] },
  sandwich: { sandwich: ['Turkey sub', 'Italian sub', 'Roast beef sandwich'],
    club: ['Club sandwich', 'Grilled cheese'], soup: ['Broccoli cheddar soup'],
    cookie: ['Oatmeal cookie'], soda: ['Fountain soda'] },
  seafood: { fish: ['Fish and chips', 'Fried catfish'], shrimp: ['Fried shrimp'],
    corn: ['Corn on the cob'], fries: ['Basket of fries'] },
  shawarma: { gyro: ['Chicken shawarma', 'Beef shawarma'], falafel: ['Falafel'],
    kebab: ['Kebab plate'], fries: ['Loaded fries'] },
  steak: { steak: ['Ribeye', 'New York strip', 'Filet'], ribs: ['Prime rib'],
    salad: ['Wedge salad'], fish: ['Grilled salmon'], pie: ['Pecan pie'] },
  sushi: { sushi: ['Salmon nigiri', 'Sushi combo'],
    maki: ['Tuna roll', 'Dragon roll', 'Rainbow roll'], shrimp: ['Tempura'], soup: ['Miso soup'],
    poke: ['Chirashi bowl'] },
  taco: { taco: ['Tacos', 'Tacos al pastor', 'Carnitas tacos'], burrito: ['Al pastor burrito'],
    quesadilla: ['Quesadilla'], corn: ['Elote'] },
  tea: { tea: ['Green tea', 'Jasmine tea', 'Earl Grey'], matcha: ['Matcha latte', 'Iced matcha'],
    macaron: ['Macarons'], cake: ['Matcha cake'] },
  thai: { noodles: ['Pad thai', 'Pad see ew', 'Drunken noodles'],
    curry: ['Green curry', 'Panang curry', 'Massaman curry'], friedrice: ['Pineapple fried rice'],
    springroll: ['Fresh rolls'], soup: ['Tom yum'], kebab: ['Chicken satay'] },
  vegetarian: { salad: ['Garden salad'], soup: ['Lentil soup'], curry: ['Veggie curry'],
    bibimbap: ['Buddha bowl'], brownie: ['Vegan brownie'] },
  vietnamese: { pho: ['Pho', 'Chicken pho', 'Beef pho'], springroll: ['Summer rolls'],
    sandwich: ['Banh mi'], noodles: ['Vermicelli bowl'], icedcoffee: ['Vietnamese iced coffee'] },
  wings: { wings: ['Hot wings', 'Lemon pepper wings', 'Garlic parmesan wings'],
    drumstick: ['Chicken tenders'], fries: ['Seasoned fries'], corn: ['Fried corn'] },
  wonton: { soup: ['Wonton soup', 'Spicy wontons'], dumplings: ['Pan-fried dumplings'],
    noodles: ['Wonton noodles'] },
};

let shops = [];
export async function loadShops(url) {
  const rows = await (await fetch(url)).json();
  shops = rows.filter((r) => MENU[r[3]])
    .map(([name, x, y, kind]) => ({ name, x, z: -y, kind }));
}

const pick = (list) => list[Math.floor(Math.random() * list.length)];

/** Random order from a business near (x, z), preferably with a model other than `last`. */
export function randomOrder(x, z, last) {
  const near = shops.filter((s) => Math.hypot(s.x - x, s.z - z) < 1300);
  const pool = near.length >= 10 ? near : shops;
  // food first, then the place, or a fifth of the orders would be coffee
  const byModel = {};
  for (const s of pool) {
    for (const [model, dishes] of Object.entries(MENU[s.kind])) {
      if (model !== last) (byModel[model] ||= []).push({ dishes, model, from: s.name });
    }
  }
  const { dishes, model, from } = pick(pick(Object.values(byModel)));
  return { dish: pick(dishes), model, from };
}

// --------------------------------------------------------------------------
// models: about 2 units across and centred on the origin, vertex-coloured so that each
// is a single draw call with one shared material
// --------------------------------------------------------------------------
const TAU = Math.PI * 2, HALF = Math.PI / 2;
const cyl = (r1, r2, h, n = 18) => new THREE.CylinderGeometry(r1, r2, h, n);
const ball = (r, n = 12) => new THREE.SphereGeometry(r, n, Math.ceil(n * 0.6));
const dome = (r) => new THREE.SphereGeometry(r, 18, 7, 0, TAU, 0, HALF);
const dish = (r) => new THREE.SphereGeometry(r, 20, 7, 0, TAU, HALF, HALF);
const box = (x, y, z) => new THREE.BoxGeometry(x, y, z);
const ring = (r, t, n = 24) => new THREE.TorusGeometry(r, t, 8, n);
const pill = (r, l) => new THREE.CapsuleGeometry(r, l, 4, 12);
const slab = (pts, depth) => new THREE.ExtrudeGeometry(
  new THREE.Shape(pts.map((p) => new THREE.Vector2(...p))),
  { depth, bevelEnabled: false }).translate(0, 0, -depth / 2);
const arc = (r) => [...Array(17).keys()].map((i) =>
  [r * Math.cos(i / 16 * Math.PI), r * Math.sin(i / 16 * Math.PI)]);
const around = (n, f) => [...Array(n).keys()].map((i) => f(i / n * TAU, i));

// a part is [geometry, colour, position, rotation, scale]
const bowl = (colour) => [
  [dish(1), colour, [0, 0.15, 0], [0, 0, 0], [1, 0.85, 1]],
  [cyl(0.45, 0.5, 0.16), colour, [0, -0.72, 0]],
  [ring(0.98, 0.06), '#ffffff', [0, 0.15, 0], [HALF, 0, 0]],
];
const doughnut = (dough, top, bits) => [
  [ring(0.68, 0.33), dough],
  ...[-1, 1].map((s) => [ring(0.68, 0.31), top, [0, 0, s * 0.07], [0, 0, 0], [1, 1, 0.95]]),
  ...around(14, (a, i) => [box(0.17, 0.06, 0.06), bits[i % bits.length],
    [Math.cos(a) * (0.6 + i % 3 * 0.1), Math.sin(a) * (0.6 + i % 3 * 0.1),
      (i % 2 * 2 - 1) * 0.37], [0, 0, i * 1.9]]),
];

const MODELS = {
  ...moreModels({ THREE, TAU, HALF, cyl, ball, dome, box, ring, pill, slab, arc, around, bowl }),
  pizza: () => [
    [slab([[0, -1.1], [0.8, 0.7], [-0.8, 0.7]], 0.16), '#f7c948'],
    [pill(0.2, 1.5), '#b9702f', [0, 0.78, 0], [0, 0, HALF]],
    ...[[0.3, 0.32], [-0.33, 0.2], [0.02, -0.4]].map(([x, y]) =>
      [cyl(0.2, 0.2, 0.24, 14), '#c0301f', [x, y, 0], [HALF, 0, 0]]),
    ...[[0, 0.08], [-0.1, 0.5], [0.16, -0.12]].map(([x, y]) =>
      [box(0.12, 0.12, 0.2), '#3f8f3a', [x, y, 0], [0, 0, 0.6]]),
  ],
  burger: () => [
    [cyl(0.95, 0.85, 0.32), '#d9963f', [0, -0.62, 0]],
    [cyl(1.02, 1.02, 0.28), '#5a3018', [0, -0.32, 0]],
    [box(1.5, 0.07, 1.5), '#ffc021', [0, -0.15, 0], [0, 0.5, 0]],
    [cyl(0.98, 0.98, 0.14), '#d63a2a', [0, -0.05, 0]],
    [cyl(1.1, 1, 0.12, 9), '#5fb53a', [0, 0.07, 0]],
    [dome(1), '#d9963f', [0, 0.12, 0], [0, 0, 0], [1, 0.75, 1]],
    ...around(9, (a, i) => [ball(0.07, 6), '#fff1cf',
      [Math.cos(a) * (0.35 + i % 2 * 0.3), i % 2 ? 0.69 : 0.82,
        Math.sin(a) * (0.35 + i % 2 * 0.3)]]),
  ],
  taco: () => [
    [slab(arc(1.1), 0.08), '#f0b84a', [0, -0.5, 0.2], [0.14, 0, 0]],
    [slab(arc(1.1), 0.08), '#f0b84a', [0, -0.5, -0.2], [-0.14, 0, 0]],
    [pill(0.2, 1.7), '#e0a437', [0, -0.48, 0], [0, 0, HALF]],
    [slab(arc(1.08), 0.5), '#6b3a1e', [0, -0.5, 0]],
    ...around(16, (a, i) => {
      const t = 0.25 + i / 15 * 2.64;
      return [ball(0.19, 7), ['#5fb53a', '#d63a2a', '#79c94e', '#ffd75a'][i % 4],
        [Math.cos(t) * 1.12, Math.sin(t) * 1.12 - 0.5, (i % 2 - 0.5) * 0.3]];
    }),
  ],
  sushi: () => [
    [box(2.2, 0.14, 1.7), '#a8703c', [0, -0.75, 0]],
    [box(0.2, 0.16, 1.7), '#8a592c', [0.75, -0.88, 0]],
    [box(0.2, 0.16, 1.7), '#8a592c', [-0.75, -0.88, 0]],
    ...[-0.4, 0.42].flatMap((z) => [
      [pill(0.36, 0.95), '#fbfaf3', [0, -0.36, z], [0, 0, HALF]],
      [pill(0.38, 1.15), '#ff7a3d', [0, -0.02, z], [0, 0, HALF], [0.5, 1, 1]],
      ...[-0.5, 0.5].map((x) => [box(0.07, 0.4, 0.6), '#ffc09a', [x, -0.02, z],
        [0, 0, 0.35]]),
      [box(0.26, 0.82, 0.8), '#1d2b22', [0, -0.24, z]],
    ]),
  ],
  noodles: () => [
    ...bowl('#c8372d'),
    [cyl(0.92, 0.92, 0.1), '#c98a3c', [0, 0.14, 0]],
    ...around(7, (a, i) => [ring(0.34, 0.075, 14), i % 2 ? '#ffe08a' : '#f6cf67',
      [Math.cos(a) * 0.4, 0.25, Math.sin(a) * 0.4], [HALF + 0.35, i, 0]]),
    [ball(0.3), '#ffffff', [0.4, 0.34, 0.35], [0, 0, 0], [1, 0.6, 1]],
    [ball(0.16), '#ffa51f', [0.4, 0.47, 0.35]],
    ...around(5, (a) => [cyl(0.08, 0.08, 0.1, 8), '#4fae3c',
      [Math.cos(a) * 0.3 - 0.3, 0.4, Math.sin(a) * 0.3 - 0.1]]),
    ...[0, 0.2].map((x) => [cyl(0.05, 0.035, 1.6, 6), '#7a4420',
      [x - 0.6, 0.75, -0.3], [-0.25, 0, 0.45]]),
  ],
  curry: () => [
    ...bowl('#2f6fb5'),
    [cyl(0.92, 0.92, 0.1), '#d9822b', [0, 0.14, 0]],
    [dome(0.62), '#fffdf4', [-0.3, 0.16, 0], [0, 0, 0], [1, 0.85, 1.2]],
    ...around(7, (a, i) => [box(0.28, 0.26, 0.28), ['#b4541c', '#e5a03a', '#8e3f17'][i % 3],
      [0.48 + Math.cos(a) * 0.22, 0.28 + i % 2 * 0.1, Math.sin(a) * 0.5], [i, i * 2, 0]]),
    ...around(5, (a) => [ball(0.1, 6), '#4fae3c',
      [0.25 + Math.cos(a) * 0.4, 0.46, Math.sin(a) * 0.4]]),
  ],
  coffee: () => [
    [cyl(0.72, 0.5, 1.7), '#faf7f0', [0, -0.2, 0]],
    [cyl(0.7, 0.6, 0.7), '#a8703c', [0, -0.16, 0], [0, 0, 0], [1.02, 1, 1.02]],
    [cyl(0.78, 0.8, 0.14), '#3a2a22', [0, 0.7, 0]],
    [cyl(0.6, 0.7, 0.2), '#3a2a22', [0, 0.86, 0]],
  ],
  cone: () => [
    [cyl(0.55, 0.04, 1.3, 12), '#d99a4e', [0, -0.6, 0]],
    [cyl(0.64, 0.6, 0.2, 12), '#b9772f', [0, 0.02, 0]],
    [ball(0.6, 14), '#ff9dbb', [0, 0.3, 0]],
    [ball(0.5, 14), '#fff3d6', [0, 0.84, 0]],
    [ball(0.16, 8), '#d3202f', [0, 1.38, 0]],
  ],
  donut: () => doughnut('#d9a057', '#ff7fb0', ['#ffffff', '#ffe14d', '#4cc3ff', '#7de06a']),
  bagel: () => doughnut('#b9742f', '#cf8d43', ['#fff1cf', '#2c2622']),
  sandwich: () => [
    [pill(0.46, 1.3), '#c98a45', [0, -0.32, 0], [0, 0, HALF], [0.6, 1, 1.1]],
    [pill(0.48, 1.4), '#5fb53a', [0, -0.12, 0], [0, 0.04, HALF], [0.25, 1, 1.2]],
    [box(1.7, 0.1, 1.08), '#ffc021', [0, 0.02, 0]],
    [box(1.8, 0.12, 1), '#e38a86', [0, 0.11, 0]],
    ...[-0.6, 0, 0.6].map((x) => [cyl(0.5, 0.5, 0.1, 14), '#d63a2a', [x, 0.2, 0]]),
    [pill(0.46, 1.3), '#d9a057', [0, 0.36, 0], [0, 0, HALF], [0.75, 1, 1.1]],
    ...[-0.5, 0, 0.5].map((x) => [box(0.1, 0.06, 0.6), '#f3d09a', [x, 0.69, 0],
      [0, 0.5, 0]]),
  ],
  boba: () => [
    [cyl(0.72, 0.5, 1.5), '#d9ae80', [0, -0.35, 0]],
    [cyl(0.76, 0.76, 0.1), '#ffffff', [0, 0.42, 0]],
    [dome(0.7), '#f4ede4', [0, 0.45, 0], [0, 0, 0], [1, 0.6, 1]],
    [cyl(0.1, 0.1, 1.2, 8), '#ff4f8b', [0.1, 1, 0], [0, 0, -0.15]],
    ...around(11, (a) => [ball(0.12, 7), '#2a1710',
      [Math.cos(a) * 0.5, -0.96, Math.sin(a) * 0.5]]),
    ...around(10, (a) => [ball(0.12, 7), '#2a1710',
      [Math.cos(a + 0.3) * 0.54, -0.68, Math.sin(a + 0.3) * 0.54]]),
    ...around(6, (a, i) => [ball(0.12, 7), '#2a1710',
      [Math.cos(a) * 0.59, -0.4 + i % 2 * 0.12, Math.sin(a) * 0.59]]),
  ],
  drumstick: () => [
    [ball(0.72, 12), '#b5622a', [0.32, 0.36, 0], [0, 0, -0.78], [0.95, 1.15, 0.9]],
    [cyl(0.5, 0.17, 0.9, 10), '#b5622a', [-0.2, -0.17, 0], [0, 0, -0.78]],
    [cyl(0.12, 0.12, 0.8, 8), '#fff6e3', [-0.65, -0.62, 0], [0, 0, -0.78]],
    [ball(0.18, 8), '#fff6e3', [-1, -0.82, 0]],
    [ball(0.18, 8), '#fff6e3', [-0.84, -1, 0]],
  ],
  cookie: () => [
    [cyl(1, 1, 0.3, 16), '#d39a55', [0, 0, 0], [HALF, 0, 0]],
    ...around(16, (a, i) => [ball(0.15, 6), '#4a2813',
      [Math.cos(a * 2) * (0.25 + i % 4 * 0.17), Math.sin(a * 2 + i) * 0.6,
        (i < 8 ? 1 : -1) * 0.13]]),
  ],
  pancakes: () => [
    [cyl(1.15, 0.8, 0.12), '#f4f6fa', [0, -0.6, 0]],
    ...[0, 1, 2, 3].flatMap((i) => [
      [cyl(0.88, 0.88, 0.2), '#f0cd8c', [i % 2 * 0.06, -0.43 + i * 0.25, 0]],
      [cyl(0.9, 0.9, 0.1), '#c07a33', [i % 2 * 0.06, -0.3 + i * 0.25, 0]]]),
    [cyl(0.6, 0.6, 0.06), '#7a3a10', [0, 0.52, 0]],
    ...around(5, (a) => [box(0.16, 0.6, 0.16), '#7a3a10',
      [Math.cos(a) * 0.87, 0.2, Math.sin(a) * 0.87], [0, -a, 0]]),
    ...around(5, (a) => [box(0.5, 0.06, 0.16), '#7a3a10',
      [Math.cos(a) * 0.7, 0.51, Math.sin(a) * 0.7], [0, -a, 0]]),
    [box(0.4, 0.2, 0.4), '#ffe46b', [0, 0.64, 0], [0, 0.4, 0]],
  ],
};
export const KINDS = Object.keys(MODELS);

function merge(parts) {
  const pos = [], nor = [], col = [];
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler();
  const c = new THREE.Color();
  for (const [geo, colour, p = [0, 0, 0], r = [0, 0, 0], s = [1, 1, 1]] of parts) {
    const g = geo.index ? geo.toNonIndexed() : geo;
    m.compose(new THREE.Vector3(...p), q.setFromEuler(e.set(...r)),
      new THREE.Vector3(...s));
    g.applyMatrix4(m);
    c.set(colour);
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    for (let i = 0; i < g.attributes.position.count; i++) col.push(c.r, c.g, c.b);
  }
  const out = new THREE.BufferGeometry();
  const put = (name, v) => out.setAttribute(name, new THREE.Float32BufferAttribute(v, 3));
  put('position', pos);
  put('normal', nor);
  put('color', col);
  return out;
}

// "transparent" only puts it in the pass after the beacon's column, which would tint it
let material = null;
function foodMaterial() {
  material = new THREE.MeshLambertMaterial({ vertexColors: true, transparent: true });
  // a little of its own colour as glow, to stay readable at night
  material.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <emissivemap_fragment>',
      'totalEmissiveRadiance = diffuseColor.rgb * 0.3;');
  };
  return material;
}

const cache = {};
/** Geometry is built the first time a kind is asked for. */
export function foodGeometry(kind) {
  return cache[kind] ||= merge((MODELS[kind] || MODELS.burger)());
}

/** Mesh that shows one food at a time: set its geometry with foodGeometry(). */
export function foodMesh() {
  const mesh = new THREE.Mesh(foodGeometry('pizza'), material || foodMaterial());
  mesh.renderOrder = 10;
  mesh.scale.setScalar(1.15);
  return mesh;
}
