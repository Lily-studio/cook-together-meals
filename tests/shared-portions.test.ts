import { describe, expect, test } from "bun:test";
import type { Recipe, Profile, PlanEntry } from "../src/lib/db";
import { batchCookingPlan, cookingIngredients, ingredientFactor, fixedProteinMacros, personalizedMacros, proteinPortionLabel } from "../src/lib/shared-portions";
import { buildGroceryList, portionsFor } from "../src/lib/planner";
import { splitDish } from "../src/lib/dish";
import { ingredientsUsed } from "../src/lib/pantry";
import { defrostList } from "../src/lib/quick";
import { scaleMacros } from "../src/lib/nutrition";

const recipe: Recipe = {
  id: "chicken", slug: "chicken-rice", title: "Chicken with rice", tagline: "", cuisine: "Moroccan",
  meal_types: ["lunch", "dinner"], emoji: "", base_servings: 2, prep_minutes: 10, cook_minutes: 20,
  difficulty: "easy", ingredients: [
    { name: "Cooked chicken", amount: "300 g", category: "Meat" },
    { name: "Rice", amount: "200 g", category: "Pantry" },
    { name: "Vegetables", amount: "300 g", category: "Produce" },
    { name: "Olive oil", amount: "20 g", category: "Pantry" },
  ], steps: [], calories: 600, protein: 55, carbs: 60, fat: 18, fiber: 5, tags: ["main"], prep_friendly: true, lily_note: "",
};
const people = [
  { id: "a", display_name: "Lina", calorie_target: 1800 },
  { id: "b", display_name: "Nabil", calorie_target: 2600 },
] as Profile[];
const portions = { a: 0.5, b: 1.5 };
const entry = { recipes: recipe, portions, slot: "dinner", swaps: {} } as PlanEntry;

describe("equal shared main protein", () => {
  for (const name of ["Chicken", "Minced chicken", "Turkey", "Kefta", "Fish", "Lean beef"]) {
    test(`${name} stays 150 g for both people despite different side portions`, () => {
      const meat = { name, amount: "300 g", category: "Meat" };
      const meal = { ...recipe, ingredients: [meat, recipe.ingredients[1]].filter((i): i is NonNullable<typeof i> => Boolean(i)) };
      expect(300 * ingredientFactor(meal, meat, 0.5)).toBe(150);
      expect(300 * ingredientFactor(meal, meat, 1.5)).toBe(150);
    });
  }
  test("planning targets personalize sides, never the chicken serving", () => {
    const plan = portionsFor(people, "lunch", recipe);
    const a = cookingIngredients(recipe, { a: plan["a"] ?? 0 });
    const b = cookingIngredients(recipe, { b: plan["b"] ?? 0 });
    expect(a[0]?.amount).toBe("150 g");
    expect(b[0]?.amount).toBe("150 g");
    expect(b[1]?.amount).not.toBe(a[1]?.amount);
  });
  test("personalized recipes have equal protein and different rice, vegetables and oil", () => {
    const a = cookingIngredients(recipe, { a: 0.5 });
    const b = cookingIngredients(recipe, { b: 1.5 });
    expect(a.map((i) => i.amount)).toEqual(["150 g", "50 g", "75 g", "5 g"]);
    expect(b.map((i) => i.amount)).toEqual(["150 g", "150 g", "225 g", "15 g"]);
  });
  test("nutrition keeps the 150 g cooked chicken contribution fixed, not total meal protein", () => {
    expect(fixedProteinMacros(recipe).protein).toBe(46.5);
    expect(personalizedMacros(recipe, 0.5)).toEqual({ calories: 424, protein: 51, carbs: 30, fat: 12 });
    expect(personalizedMacros(recipe, 1.5)).toEqual({ calories: 776, protein: 59, carbs: 90, fat: 24 });
    expect(scaleMacros(recipe, 0.5)).toEqual(personalizedMacros(recipe, 0.5));
  });
  test("batch protein is 150 g times four servings, even with unequal sides", () => {
    const batch = batchCookingPlan(recipe, [portions, portions]);
    expect(batch.servings).toBe(4);
    expect(batch.ingredients[0]?.amount).toBe("600 g");
    expect(proteinPortionLabel(recipe)).toBe("150 g Cooked chicken");
  });
  test("freezer thaw quantities count people, not calorie multipliers", () => {
    expect(defrostList([{ ...entry, portions: { a: 0.5, b: 2 } }])[0]?.amount).toBe("300 g");
  });
  test("groceries total equal protein and personalized accompaniments", () => {
    const groceries = buildGroceryList([{ ...entry, portions: { a: 0.5, b: 2 } }]);
    expect(groceries.find((i) => i.name === "Cooked chicken")?.amount).toBe("300 g");
    expect(groceries.find((i) => i.name === "Rice")?.amount).toBe("250 g");
  });
  test("guests each add one 150 g protein serving, not one multiplier-sized eater", () => {
    expect(cookingIngredients(recipe, { ...portions, guests: 3 })[0]?.amount).toBe("750 g");
    expect(batchCookingPlan(recipe, [{ ...portions, guests: 3 }]).servings).toBe(5);
  });
  test("pantry deductions take 150 g of chicken from either person's plate", () => {
    expect(ingredientsUsed(recipe, 0.5)[0]?.quantity).toBe(150);
    expect(ingredientsUsed(recipe, 1.5)[0]?.quantity).toBe(150);
  });
  test("finished plates differ while the main protein serving stays equal", () => {
    const split = splitDish(recipe, people, portions);
    expect(split.shares[0]?.grams).toBe(250);
    expect(split.shares[1]?.grams).toBe(490);
    expect(split.proteinPerPerson).toBe("150 g Cooked chicken");
    expect(split.total).toBe(740);
  });
  test("someone skipping a meal receives no ingredients", () => {
    expect(ingredientsUsed(recipe, 0)).toEqual([]);
    expect(cookingIngredients(recipe, { a: 0, b: 1 })[0]?.amount).toBe("150 g");
  });
  test("stock and accompanying cheese stay scalable", () => {
    const sides = [{ name: "Chicken stock", amount: "200 ml", category: "Pantry" }, { name: "Cheese", amount: "20 g", category: "Dairy" }];
    const meal = { ...recipe, ingredients: [...recipe.ingredients, ...sides] };
    expect(cookingIngredients(meal, { a: 0.5 }).slice(-2).map((i) => i.amount)).toEqual(["50 ml", "5 g"]);
  });
});