import type { Ingredient, Recipe } from "./db";
import { parseAmount, scaleAmount } from "./portions";

export type PortionSwaps = Record<string, { name: string; amount: string }>;
type PortionRecipe = Pick<Recipe, "ingredients" | "base_servings" | "calories" | "protein" | "carbs" | "fat">;

const MEAT = /\b(chicken|turkey|kefta|kofta|mince|minced|beef|lamb|veal|pork|duck|meat|fish|salmon|sardines?|tuna|cod|haddock|prawns?|shrimp|mackerel|tilapia|trout|sea bass)\b/i;
const PLANT = /\b(tofu|tempeh|seitan|chickpeas?|lentils?|beans?|fava|split peas?)\b/i;
const NOT_MAIN = /\b(stock|broth|sauce|seasoning|oil|cheese|butter)\b/i;

/** Ingredient identity, not a person's calorie target, determines the fixed component. */
export function mainProteinIngredients(recipe: Pick<Recipe, "ingredients" | "meal_types"> | Pick<Recipe, "ingredients">): Ingredient[] {
  const candidates = recipe.ingredients.filter((i) => !NOT_MAIN.test(i.name));
  const meat = candidates.filter((i) => MEAT.test(i.name));
  if (meat.length) return meat;
  // Eggs in cake/breakfast are not automatically a shared main protein.
  const mainMeal = !("meal_types" in recipe) || recipe.meal_types.some((s) => s === "lunch" || s === "dinner");
  return mainMeal ? candidates.filter((i) => PLANT.test(i.name) || /\beggs?\b/i.test(i.name)) : [];
}

export function isMainProtein(recipe: Pick<Recipe, "ingredients">, ingredient: Ingredient) {
  return mainProteinIngredients(recipe).some((i) => i.name === ingredient.name);
}

export function portionTotals(portions: Record<string, number>, fallbackPeople = 1) {
  const entries = Object.entries(portions);
  if (!entries.length) return { people: fallbackPeople, accompaniments: fallbackPeople };
  return entries.reduce((total, [id, amount]) => {
    const value = Number.isFinite(amount) ? Math.max(0, amount) : 0;
    total.people += id === "guests" ? Math.floor(value) : value > 0 ? 1 : 0;
    total.accompaniments += id === "guests" ? Math.floor(value) : value;
    return total;
  }, { people: 0, accompaniments: 0 });
}

/** Recipe amounts are whole-recipe quantities; each eater gets one base protein serving. */
export function ingredientFactor(recipe: Pick<Recipe, "ingredients" | "base_servings">, ing: Ingredient, accompaniment: number, eaters = 1) {
  return (isMainProtein(recipe, ing) ? eaters : accompaniment) / Math.max(1, recipe.base_servings);
}

export function cookingIngredients(recipe: Pick<Recipe, "ingredients" | "base_servings">, portions: Record<string, number>, swaps: PortionSwaps = {}, fallbackPeople = 1) {
  const totals = portionTotals(portions, fallbackPeople);
  return recipe.ingredients.map((ing) => {
    const swap = swaps[ing.name];
    const factor = ingredientFactor(recipe, ing, totals.accompaniments, totals.people);
    return { ...ing, name: swap?.name ?? ing.name, amount: scaleAmount(swap?.amount ?? ing.amount, factor), factor };
  });
}

export function proteinPortionLabel(recipe: Pick<Recipe, "ingredients" | "base_servings">, swaps: PortionSwaps = {}) {
  return mainProteinIngredients(recipe).map((ing) => {
    const swap = swaps[ing.name];
    return `${scaleAmount(swap?.amount ?? ing.amount, 1 / Math.max(1, recipe.base_servings))} ${swap?.name ?? ing.name}`;
  }).join(" + ");
}

export function batchCookingPlan(recipe: Recipe, meals: Record<string, number>[], fallbackPeople = 1) {
  const portions: Record<string, number> = {};
  meals.forEach((meal, index) => {
    const entries = Object.entries(meal);
    if (!entries.length) {
      for (let person = 0; person < fallbackPeople; person++) portions[`${index}:${person}`] = 1;
    } else entries.forEach(([id, amount]) => {
      if (id === "guests") portions["guests"] = (portions["guests"] ?? 0) + Math.max(0, Math.floor(amount));
      else portions[`${index}:${id}`] = amount;
    });
  });
  const servings = portionTotals(portions, 0).people;
  const ingredients = cookingIngredients(recipe, portions, {}, 0);
  const protein = proteinPortionLabel(recipe);
  return {
    servings,
    ingredients,
    label: `${servings} servings${protein ? ` · each box: ${protein}; keep protein equal and label sides separately` : ""}. Total to cook: ${ingredients.map((i) => `${i.amount} ${i.name}`).join(", ")}`,
  };
}

/** Estimated fixed-component macros on the recipe's stated raw/cooked basis, anchored to catalog totals. */
export function fixedProteinMacros(recipe: PortionRecipe, swaps: PortionSwaps = {}) {
  const fixed = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  for (const ing of mainProteinIngredients(recipe)) {
    const swap = swaps[ing.name];
    const name = (swap?.name ?? ing.name).toLowerCase();
    const parsed = parseAmount(swap?.amount ?? ing.amount);
    if (!parsed) continue;
    const grams = parsed.unit === "pc" ? parsed.value * 60 : parsed.unit === "g" ? parsed.value : 0;
    const cooked = /\b(cooked|roasted|grilled)\b/.test(name);
    const per100 = /chicken|turkey/.test(name) ? (cooked ? [165, 31, 0, 3.6] : [120, 23, 0, 2.5])
      : /kefta|kofta|mince|beef|lamb|pork|duck|meat/.test(name) ? [200, 22, 0, 12]
      : /salmon|sardine|mackerel/.test(name) ? [200, 22, 0, 12]
      : MEAT.test(name) ? [110, 23, 0, 2]
      : /egg/.test(name) ? [143, 13, 1, 10]
      : /tofu|tempeh|seitan/.test(name) ? [145, 17, 5, 6]
      : [cooked ? 130 : 340, cooked ? 9 : 22, cooked ? 23 : 60, 1];
    const factor = grams / 100 / Math.max(1, recipe.base_servings);
    fixed.calories += (per100[0] ?? 0) * factor;
    fixed.protein += (per100[1] ?? 0) * factor;
    fixed.carbs += (per100[2] ?? 0) * factor;
    fixed.fat += (per100[3] ?? 0) * factor;
  }
  for (const key of ["calories", "protein", "carbs", "fat"] as const) fixed[key] = Math.min(recipe[key], fixed[key]);
  return fixed;
}

export function personalizedMacros(recipe: PortionRecipe, accompaniment: number, swaps: PortionSwaps = {}) {
  const mult = Number.isFinite(accompaniment) ? Math.max(0, accompaniment) : 0;
  const fixed = fixedProteinMacros(recipe, swaps);
  const result = { calories: 0, protein: 0, carbs: 0, fat: 0 };
  if (mult === 0) return result;
  for (const key of ["calories", "protein", "carbs", "fat"] as const) {
    result[key] = Math.round(fixed[key] + (recipe[key] - fixed[key]) * mult);
  }
  return result;
}

export function accompanimentForCalories(recipe: PortionRecipe, calories: number) {
  const fixed = fixedProteinMacros(recipe).calories;
  const sides = recipe.calories - fixed;
  return sides > 0 ? Math.max(0, (calories - fixed) / sides) : 1;
}

/** Weight is an estimate; protein must be separated before distributing different-sized plates. */
export function portionWeight(recipe: Pick<Recipe, "ingredients" | "base_servings">, accompaniment: number, swaps: PortionSwaps = {}, eaters = accompaniment > 0 ? 1 : 0) {
  return recipe.ingredients.reduce((sum, ing) => {
    const parsed = parseAmount(swaps[ing.name]?.amount ?? ing.amount);
    if (!parsed) return sum;
    const grams = parsed.unit === "pc" ? parsed.value * 60 : parsed.value;
    return sum + grams * ingredientFactor(recipe, ing, accompaniment, eaters) * 0.9;
  }, 0);
}