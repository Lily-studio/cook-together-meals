/**
 * Cook once, then split the finished dish.
 *
 * Reserve equal main-protein servings first; estimate different plate weights
 * by varying only accompaniments. Never divide a mixed dish by weight alone.
 */

import type { Recipe } from "./db";
import { parseAmount } from "./portions";
import { personalizedMacros, portionTotals, portionWeight, proteinPortionLabel } from "./shared-portions";

/** A piece of something (an egg, a msemen, a tomato) if we only have a count. */
const PIECE_GRAMS = 60;

/** Water and oil mostly stay in the pot; a little steams away while cooking. */
const COOKING_LOSS = 0.9;

export type Swaps = Record<string, { name: string; amount: string }>;

/** Roughly what the whole recipe weighs once it's cooked, in grams. */
export function finishedWeight(recipe: Recipe, swaps: Swaps = {}): number {
  let total = 0;
  for (const ing of recipe.ingredients) {
    const amount = swaps[ing.name]?.amount ?? ing.amount;
    const parsed = parseAmount(amount);
    if (!parsed) continue;
    total += parsed.unit === "pc" ? parsed.value * PIECE_GRAMS : parsed.value;
  }
  return Math.max(0, Math.round((total * COOKING_LOSS) / 10) * 10);
}

/** Nicely rounded grams. */
export function roundGrams(value: number) {
  if (value <= 0) return 0;
  return value >= 100 ? Math.round(value / 10) * 10 : Math.round(value / 5) * 5;
}

/** Grams of the finished dish for one person, from their portion multiplier. */
export function portionGrams(recipe: Recipe, multiplier: number, swaps: Swaps = {}) {
  return roundGrams(portionWeight(recipe, Math.max(0, multiplier), swaps));
}

export type DishSplit = {
  total: number;
  /** Aggregate accompaniment factor only; never a whole-recipe protein multiplier. */
  batches: number;
  shares: { id: string; name: string; grams: number; calories: number; protein: number }[];
  leftover: number;
  proteinPerPerson: string;
};

/** Everything a card or recipe page needs to show the split. */
export function splitDish(
  recipe: Recipe,
  people: { id: string; display_name: string }[],
  portions: Record<string, number>,
  swaps: Swaps = {},
): DishSplit {
  const selected = Object.fromEntries(people.map((p) => [p.id, portions[p.id] ?? 1]));
  const totals = portionTotals(selected);
  const hasProtein = Boolean(proteinPortionLabel(recipe, swaps));
  const batches = hasProtein ? totals.accompaniments / Math.max(1, recipe.base_servings)
    : Math.max(1, Math.round((totals.accompaniments / Math.max(1, recipe.base_servings)) * 4) / 4);
  const total = hasProtein ? roundGrams(portionWeight(recipe, totals.accompaniments, swaps, totals.people))
    : roundGrams(finishedWeight(recipe, swaps) * batches);
  const shares = people.map((p) => {
    const mult = portions[p.id] ?? 1;
    const macros = personalizedMacros(recipe, mult, swaps);
    return {
      id: p.id,
      name: p.display_name,
      grams: portionGrams(recipe, mult, swaps),
      calories: macros.calories,
      protein: macros.protein,
    };
  });
  const eaten = shares.reduce((sum, s) => sum + s.grams, 0);
  return { total, batches, shares, leftover: hasProtein ? 0 : Math.max(0, roundGrams(total - eaten)), proteinPerPerson: proteinPortionLabel(recipe, swaps) };
}

/** How many extra servings the leftovers are worth. */
export function leftoverPortions(split: DishSplit, recipe: Recipe) {
  const perServing = split.total / Math.max(1, recipe.base_servings);
  if (perServing <= 0) return 0;
  return Math.round((split.leftover / perServing) * 2) / 2;
}

export function formatGrams(grams: number) {
  if (grams >= 1000) return `${(Math.round(grams / 100) / 10).toFixed(1)} kg`;
  return `${grams} g`;
}
