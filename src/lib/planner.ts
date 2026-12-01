import type { Profile, Recipe } from "./db";
import { hasLunchProtein, isCompleteMeal, lunchRuleRelaxed } from "./lily-brain";
import { SLOTS, SLOT_MEAL_TYPE, SLOT_SHARE, isoDate, suggestedPortion } from "./nutrition";
import { formatStock, parseAmount } from "./portions";
import { accompanimentForCalories, ingredientFactor, portionTotals, type PortionSwaps } from "./shared-portions";

export type Restrictions = {
  avoidWords: string[];
  needVegetarian: boolean;
  needVegan: boolean;
  budgetFirst: boolean;
  /** Ingredients marked "sometimes" or "too pricey" — allowed, but ranked lower. */
  demoteWords: string[];
};

export function restrictionsFor(people: Profile[]): Restrictions {
  const avoidWords = people
    .flatMap((p) => [...(p.allergies ?? []), ...(p.disliked ?? [])])
    .map((w) => w.trim().toLowerCase())
    .filter(Boolean);
  const prefs = people.flatMap((p) => p.diet_prefs ?? []);
  const rules = people.flatMap((p) => Object.entries(p.ingredient_rules ?? {}));
  const never = rules
    .filter(([, v]) => v === "never")
    .map(([k]) => k.trim().toLowerCase())
    .filter(Boolean);
  const demoteWords = rules
    .filter(([, v]) => v === "sometimes" || v === "pricey")
    .map(([k]) => k.trim().toLowerCase())
    .filter(Boolean);
  return {
    avoidWords: [...avoidWords, ...never],
    demoteWords,
    needVegetarian: prefs.includes("vegetarian"),
    needVegan: prefs.includes("vegan"),
    budgetFirst: prefs.includes("budget"),
  };
}

export function recipeAllowed(recipe: Recipe, r: Restrictions) {
  if (r.needVegan && !recipe.tags.includes("vegan")) return false;
  if (r.needVegetarian && !recipe.tags.includes("vegan") && !recipe.tags.includes("vegetarian"))
    return false;
  if (r.avoidWords.length) {
    const haystack = [
      recipe.title,
      ...recipe.ingredients.map((i) => i.name),
    ]
      .join(" ")
      .toLowerCase();
    if (r.avoidWords.some((w) => w.length > 2 && haystack.includes(w))) return false;
  }
  return true;
}

export function candidatesFor(
  recipes: Recipe[],
  slot: string,
  r: Restrictions,
  options: { relaxLunchRule?: boolean } = {},
) {
  const mealType = SLOT_MEAL_TYPE[slot] ?? "dinner";
  const pool = recipes.filter((rec) => rec.meal_types.includes(mealType) && recipeAllowed(rec, r));
  const fallback = recipes.filter((rec) => recipeAllowed(rec, r));
  let list = pool.length ? pool : fallback;
  // Lunch and dinner are always proper main meals — never a side or a nibble.
  if (slot === "lunch" || slot === "dinner") {
    const mains = list.filter(isCompleteMeal);
    if (mains.length) list = mains;
  }
  // The permanent house rule: lunch is chicken, minced meat or turkey.
  if (slot === "lunch" && !options.relaxLunchRule) {
    const withProtein = list.filter(hasLunchProtein);
    if (withProtein.length) list = withProtein;
  }
  // The first snack of the day is always a proper coffee, never just "coffee".
  if (slot === "snack_am") {
    const coffees = list.filter((rec) => rec.tags.some((t) => t.toLowerCase() === "coffee"));
    if (coffees.length) list = coffees;
  }
  // Later snacks are never a coffee cup — they should feel like a little something to eat.
  if (slot === "snack_pm") {
    const food = list.filter((rec) => !rec.tags.some((t) => t.toLowerCase() === "coffee"));
    if (food.length) list = food;
  }

  const demoted = (rec: Recipe) => {
    if (!r.demoteWords.length) return 0;
    const hay = [rec.title, ...rec.ingredients.map((i) => i.name)].join(" ").toLowerCase();
    return r.demoteWords.some((w) => w.length > 2 && hay.includes(w)) ? 1 : 0;
  };
  return [...list].sort(
    (a, b) =>
      demoted(a) - demoted(b) ||
      (r.budgetFirst ? Number(b.tags.includes("budget")) - Number(a.tags.includes("budget")) : 0),
  );
}

export function portionsFor(people: Profile[], slot: string, recipe: Recipe) {
  const portions: Record<string, number> = {};
  const targets = people.map((p) => p.calorie_target);
  const share = SLOT_SHARE[slot] ?? 0.3;
  people.forEach((p) => {
    const wanted = p.calorie_target * share;
    const others = targets.filter((_, i) => people[i]?.id !== p.id);
    const balance = suggestedPortion(p.calorie_target, others);
    const byCalories = recipe.calories > 0 ? accompanimentForCalories(recipe, wanted) : 1;
    const blended = (byCalories * 2 + balance) / 3;
    portions[p.id] = Math.round(Math.min(2.2, Math.max(0.4, blended)) * 20) / 20;
  });
  return portions;
}

/** Build a full week: 3 meals + 2 snacks each day, avoiding recent repeats. */
export function buildWeekPlan(
  dates: Date[],
  recipes: Recipe[],
  people: Profile[],
  seed = 0,
) {
  const r = restrictionsFor(people);
  const relaxLunchRule = lunchRuleRelaxed(people);
  const recent: string[] = [];
  const entries: {
    plan_date: string;
    slot: string;
    recipe_id: string;
    portions: Record<string, number>;
  }[] = [];

  dates.forEach((date, dayIndex) => {
    SLOTS.forEach((slot, slotIndex) => {
      const pool = candidatesFor(recipes, slot, r, { relaxLunchRule });
      if (!pool.length) return;
      const fresh = pool.filter((rec) => !recent.includes(rec.id));
      const usable = fresh.length ? fresh : pool;
      const pick = usable[(dayIndex * 7 + slotIndex * 3 + seed) % usable.length]!;
      recent.push(pick.id);
      if (recent.length > 6) recent.shift();
      entries.push({
        plan_date: isoDate(date),
        slot,
        recipe_id: pick.id,
        portions: portionsFor(people, slot, pick),
      });
    });
  });

  return entries;
}

export const GROCERY_ORDER = [
  "Produce",
  "Meat",
  "Fish",
  "Dairy",
  "Bakery",
  "Pantry",
  "Spices",
  "Other",
];

/** When a recipe forgot to say which aisle an ingredient belongs to. */
const AISLE_WORDS: { word: string; aisle: string }[] = [
  { word: "chicken", aisle: "Meat" },
  { word: "turkey", aisle: "Meat" },
  { word: "beef", aisle: "Meat" },
  { word: "lamb", aisle: "Meat" },
  { word: "mince", aisle: "Meat" },
  { word: "kefta", aisle: "Meat" },
  { word: "sardine", aisle: "Fish" },
  { word: "tuna", aisle: "Fish" },
  { word: "fish", aisle: "Fish" },
  { word: "prawn", aisle: "Fish" },
  { word: "egg", aisle: "Dairy" },
  { word: "yoghurt", aisle: "Dairy" },
  { word: "milk", aisle: "Dairy" },
  { word: "cheese", aisle: "Dairy" },
  { word: "butter", aisle: "Dairy" },
  { word: "labneh", aisle: "Dairy" },
  { word: "khobz", aisle: "Bakery" },
  { word: "batbout", aisle: "Bakery" },
  { word: "msemen", aisle: "Bakery" },
  { word: "harcha", aisle: "Bakery" },
  { word: "bread", aisle: "Bakery" },
  { word: "baguette", aisle: "Bakery" },
  { word: "pitta", aisle: "Bakery" },
  { word: "couscous", aisle: "Bakery" },
  { word: "semolina", aisle: "Bakery" },
  { word: "flour", aisle: "Pantry" },
  { word: "cumin", aisle: "Spices" },
  { word: "paprika", aisle: "Spices" },
  { word: "cinnamon", aisle: "Spices" },
  { word: "turmeric", aisle: "Spices" },
  { word: "ras el hanout", aisle: "Spices" },
  { word: "saffron", aisle: "Spices" },
  { word: "ginger", aisle: "Spices" },
  { word: "fenugreek", aisle: "Spices" },
  { word: "pepper", aisle: "Produce" },
  { word: "tomato", aisle: "Produce" },
  { word: "onion", aisle: "Produce" },
  { word: "garlic", aisle: "Produce" },
  { word: "carrot", aisle: "Produce" },
  { word: "courgette", aisle: "Produce" },
  { word: "cucumber", aisle: "Produce" },
  { word: "potato", aisle: "Produce" },
  { word: "parsley", aisle: "Produce" },
  { word: "coriander", aisle: "Produce" },
  { word: "mint", aisle: "Produce" },
  { word: "lemon", aisle: "Produce" },
  { word: "orange", aisle: "Produce" },
  { word: "banana", aisle: "Produce" },
  { word: "apple", aisle: "Produce" },
  { word: "aubergine", aisle: "Produce" },
  { word: "pumpkin", aisle: "Produce" },
  { word: "celery", aisle: "Produce" },
  { word: "date", aisle: "Produce" },
];

export function aisleFor(name: string, given: string) {
  if (GROCERY_ORDER.includes(given) && given !== "Other") return given;
  const needle = name.trim().toLowerCase();
  return AISLE_WORDS.find((a) => needle.includes(a.word))?.aisle ?? "Pantry";
}

type Line = {
  name: string;
  category: string;
  grams: number;
  ml: number;
  pieces: number;
  vague: { text: string; times: number } | null;
};

/** Things nobody buys by the gram: tap water, salt, seasoning "to taste". */
const NOT_SHOPPING = ["water", "salt", "ice", "to taste"];

/**
 * "Tomatoes", "tomato", "Tomato, chopped" are all one thing at the shop, so they
 * become one line with one total.
 */
function shoppingKey(name: string) {
  let key = name.trim().toLowerCase().split(",")[0]!.trim();
  key = key.replace(/\b(fresh|chopped|sliced|grated|ripe|large|small|tinned|ground)\b/g, "").trim();
  key = key.replace(/\s+/g, " ");
  const singular = (w: string) => {
    if (w.length < 4 || !w.endsWith("s")) return w;
    // tomatoes → tomato, dishes → dish; oranges → orange, carrots → carrot
    if (/(o|s|x|ch|sh)es$/.test(w)) return w.slice(0, -2);
    return w.slice(0, -1);
  };
  const words = key.split(" ").map(singular);
  return words.join(" ") || name.trim().toLowerCase();
}

/** Spoons and pinches become millilitres and grams so totals add up properly. */
function spoonsToMetric(amount: string) {
  const raw = (amount ?? "").toLowerCase();
  const match = raw.match(/^\s*([\d.,/]+)\s*(tbsp|tablespoon|tsp|teaspoon|pinch|clove|cloves)/);
  if (!match) return amount;
  const [whole, part] = match[1]!.replace(",", ".").split("/");
  const value = part ? Number(whole) / Number(part) : Number(whole);
  if (!Number.isFinite(value)) return amount;
  const unit = match[2]!;
  if (unit.startsWith("tb") || unit === "tablespoon") return `${value * 15} ml`;
  if (unit.startsWith("ts") || unit === "teaspoon") return `${value * 5} g`;
  if (unit === "pinch") return `${value} g`;
  return `${value} pc`;
}

export type GroceryLine = { name: string; category: string; amount: string };
/** What is still on the shelf while a list is being worked out. Quantities are used up as lists claim them. */
export type StockLeft = { name: string; unit: string; quantity: number };
type GroceryEntry = { recipes: Recipe | null; portions: Record<string, number>; swaps?: PortionSwaps };

const STOCK_NOISE = /\b(plain|organic|boneless|skinless|raw|extra virgin|free[- ]range)\b/g;
/** Pantry stock only covers a need when it is the same product — when unsure, it stays on the list. */
export function stockKey(name: string) {
  return shoppingKey(name.toLowerCase().replace(STOCK_NOISE, " "));
}

function collectLines(entries: GroceryEntry[]) {
  const map = new Map<string, Line>();

  entries.forEach((entry) => {
    const recipe = entry.recipes;
    if (!recipe) return;
    const totals = portionTotals(entry.portions ?? {});

    recipe.ingredients.forEach((ing) => {
      const batches = ingredientFactor(recipe, ing, totals.accompaniments, totals.people);
      const plain = ing.name.trim().toLowerCase();
      if (NOT_SHOPPING.some((w) => plain === w || plain.startsWith(`${w} `) || plain.endsWith(` ${w}`)))
        return;
      const key = shoppingKey(ing.name);
      const line =
        map.get(key) ??
        ({
          name: ing.name,
          category: aisleFor(ing.name, ing.category),
          grams: 0,
          ml: 0,
          pieces: 0,
          vague: null,
        } satisfies Line);

      const amount = entry.swaps?.[ing.name]?.amount ?? ing.amount;
      const parsed = parseAmount(spoonsToMetric(amount));
      if (!parsed) {
        line.vague = { text: amount, times: (line.vague?.times ?? 0) + batches };
      } else if (parsed.unit === "g") line.grams += parsed.value * batches;
      else if (parsed.unit === "ml") line.ml += parsed.value * batches;
      else line.pieces += parsed.value * batches;

      map.set(key, line);
    });
  });

  return [...map.values()];
}

function lineAmount(line: Line) {
  const parts: string[] = [];
  const hasGrams = line.grams >= 0.5;
  const hasMl = line.ml >= 0.5;
  // A millilitre of anything you cook with weighs about a gram, so keep one number.
  const grams = hasGrams && hasMl ? line.grams + line.ml : hasGrams ? line.grams : 0;
  const ml = hasGrams ? 0 : hasMl ? line.ml : 0;
  if (grams > 0) parts.push(formatStock(Math.ceil(grams / 10) * 10, "g"));
  if (ml > 0) parts.push(formatStock(Math.ceil(ml / 10) * 10, "ml"));
  if (line.pieces > 0.01) parts.push(countPhrase(line.name, Math.ceil(line.pieces)));
  if (!parts.length && line.vague) parts.push(vaguePhrase(line.vague.text, line.vague.times));
  return parts.join(" + ");
}

/** Use what is on the shelf first; returns whether the shelf covered anything. */
function takeFromStock(line: Line, stock: StockLeft[]) {
  const key = stockKey(line.name);
  let took = false;
  for (const item of stock) {
    if (item.quantity <= 0 || stockKey(item.name) !== key) continue;
    if (item.unit === "pc") {
      const used = Math.min(item.quantity, line.pieces);
      line.pieces -= used;
      item.quantity -= used;
      if (used > 0) took = true;
    } else {
      for (const field of item.unit === "g" ? (["grams", "ml"] as const) : (["ml", "grams"] as const)) {
        const used = Math.min(item.quantity, line[field]);
        line[field] -= used;
        item.quantity -= used;
        if (used > 0) took = true;
      }
    }
    // "A handful of parsley" is covered as soon as there is parsley at home.
    if (line.vague && item.quantity >= 0 && line.grams < 0.5 && line.ml < 0.5 && line.pieces <= 0.01) {
      line.vague = null;
      took = true;
    }
  }
  return took;
}

const byAisle = (a: GroceryLine, b: GroceryLine) =>
  GROCERY_ORDER.indexOf(a.category) - GROCERY_ORDER.indexOf(b.category) || a.name.localeCompare(b.name);

/**
 * The real shopping list: every ingredient the plan needs, added up into one
 * honest quantity per item (400 g + 250 g = 650 g, not "400 g × 2"), minus what
 * is already at home. `stock` quantities are used up, so pass a copy.
 */
export function groceryPlan(entries: GroceryEntry[], stock: StockLeft[] = []) {
  const toBuy: GroceryLine[] = [];
  const atHome: GroceryLine[] = [];
  for (const line of collectLines(entries)) {
    const needed = lineAmount(line);
    const took = stock.length ? takeFromStock(line, stock) : false;
    const amount = lineAmount(line);
    const item = { name: line.name, category: line.category };
    if (took && !amount) atHome.push({ ...item, amount: needed });
    else toBuy.push({ ...item, amount });
  }
  return { toBuy: toBuy.sort(byAisle), atHome: atHome.sort(byAisle) };
}

export function buildGroceryList(entries: GroceryEntry[]) {
  return groceryPlan(entries).toBuy;
}

/**
 * One list per week from the meals still to cook. Earlier weeks claim the
 * pantry first, so the same jar is never counted twice.
 */
export function plannedGroceries({
  entries,
  weeks,
  stock,
  today,
}: {
  entries: (GroceryEntry & { plan_date: string; cooked?: boolean })[];
  weeks: { from: string; to: string }[];
  stock: StockLeft[];
  today: string;
}) {
  const left = stock.filter((s) => s.quantity > 0).map((s) => ({ ...s }));
  return weeks.map((week) => ({
    weekStart: week.from,
    ...groceryPlan(
      entries.filter((e) => !e.cooked && e.plan_date >= today && e.plan_date >= week.from && e.plan_date <= week.to),
      left,
    ),
  }));
}

/** The smallest change that makes a saved list match the plan. Hand-added items are never touched. */
export function reconcileGrocery(
  stored: { id: string; name: string; amount: string; category: string; manual: boolean }[],
  desired: GroceryLine[],
) {
  const key = (name: string) => name.trim().toLowerCase();
  const want = new Map(desired.map((d) => [key(d.name), d]));
  const kept = new Set<string>();
  const deleteIds: string[] = [];
  const updates: { id: string; amount: string; category: string }[] = [];
  for (const row of stored) {
    if (row.manual) continue;
    const wanted = want.get(key(row.name));
    if (!wanted || kept.has(key(row.name))) {
      deleteIds.push(row.id);
      continue;
    }
    kept.add(key(row.name));
    if (row.amount !== wanted.amount || row.category !== wanted.category)
      updates.push({ id: row.id, amount: wanted.amount, category: wanted.category });
  }
  return { deleteIds, updates, inserts: [...want.entries()].filter(([k]) => !kept.has(k)).map(([, d]) => d) };
}

/** "9 carrots", "6 cloves garlic", "4 eggs" — never "3 × 3". */
function countPhrase(name: string, count: number) {
  const needle = name.trim().toLowerCase();
  const plural = (word: string) => (count === 1 ? word : word.endsWith("s") ? word : `${word}s`);
  if (needle.includes("garlic")) return `${count} ${plural("clove")} garlic`;
  const known = [
    "egg",
    "onion",
    "carrot",
    "tomato",
    "lemon",
    "orange",
    "banana",
    "apple",
    "potato",
    "courgette",
    "pepper",
    "cucumber",
    "aubergine",
    "date",
    "khobz",
    "batbout",
    "msemen",
    "harcha",
  ].find((w) => needle.includes(w));
  if (known) {
    const noun = known === "potato" || known === "tomato" ? `${known}es` : plural(known);
    return `${count} ${count === 1 ? known : noun}`;
  }
  return `${count} ${plural("piece")}`;
}

/** Amounts with no number at all ("a handful", "a bunch") become a real count. */
function vaguePhrase(text: string, times: number) {
  const count = Math.max(1, Math.round(times));
  const label = text.trim().replace(/^(a|an|some)\s+/i, "");
  if (!label) return `${count} pieces`;
  if (count === 1) return label;
  const plural = /s$/i.test(label) ? label : `${label}s`;
  return `${count} ${plural}`;
}

