import { expect, test } from "bun:test";
import type { Recipe } from "../src/lib/db";
import { groceryPlan, plannedGroceries, reconcileGrocery } from "../src/lib/planner";
import { sameIngredient } from "../src/lib/portions";
import { mergePurchases, normalizeScan } from "../src/lib/grocery-scan";
import { uniqueRecipes } from "../src/lib/recipe-unique";

const recipe = (ingredients: [string, string][], base_servings = 2) =>
  ({ ingredients: ingredients.map(([name, amount]) => ({ name, amount, category: "Other" })), base_servings, meal_types: ["dinner"] }) as unknown as Recipe;
const two = { a: 1, b: 1 };
const riceBowl = recipe([["Chicken breast", "300 g"], ["Rice", "200 g"], ["Eggs", "2"]]);

test("the list contains exactly what the meals need, one line per ingredient", () => {
  const { toBuy } = groceryPlan([{ recipes: riceBowl, portions: two }, { recipes: riceBowl, portions: two }]);
  expect(toBuy.map((i) => `${i.name}: ${i.amount}`).sort()).toEqual(["Chicken breast: 600 g", "Eggs: 4 eggs", "Rice: 400 g"]);
});

test("pantry stock is taken off: partly covered items shrink, fully covered items are not bought", () => {
  const { toBuy, atHome } = groceryPlan([{ recipes: riceBowl, portions: two }], [
    { name: "Rice", unit: "g", quantity: 150 },
    { name: "Egg", unit: "pc", quantity: 6 },
  ]);
  expect(toBuy.find((i) => i.name === "Rice")?.amount).toBe("50 g");
  expect(toBuy.some((i) => i.name === "Eggs")).toBe(false);
  expect(atHome.map((i) => i.name)).toEqual(["Eggs"]);
  expect(toBuy.find((i) => i.name === "Chicken breast")?.amount).toBe("300 g");
});

test("a different product in the pantry never hides a needed ingredient", () => {
  const { toBuy } = groceryPlan([{ recipes: recipe([["Chicken breast", "300 g"], ["Eggplant", "1"]]), portions: two }], [
    { name: "Chicken stock", unit: "g", quantity: 900 },
    { name: "Eggs", unit: "pc", quantity: 12 },
  ]);
  expect(toBuy.map((i) => i.name).sort()).toEqual(["Chicken breast", "Eggplant"]);
  expect(sameIngredient("egg", "eggplant")).toBe(false);
  expect(sameIngredient("Eggs", "egg")).toBe(true);
});

test("cooked and past meals need no shopping, and one jar is not counted for two weeks", () => {
  const entry = (plan_date: string, cooked = false) => ({ recipes: riceBowl, portions: two, plan_date, cooked });
  const weeks = [{ from: "2026-11-30", to: "2026-12-06" }, { from: "2026-12-07", to: "2026-12-13" }];
  const [first, second] = plannedGroceries({
    entries: [entry("2026-11-30"), entry("2026-12-02", true), entry("2026-12-03"), entry("2026-12-08")],
    weeks,
    stock: [{ name: "Rice", unit: "g", quantity: 300 }],
    today: "2026-12-01",
  });
  expect(first!.toBuy.find((i) => i.name === "Chicken breast")?.amount).toBe("300 g");
  expect(first!.toBuy.some((i) => i.name === "Rice")).toBe(false);
  expect(second!.toBuy.find((i) => i.name === "Rice")?.amount).toBe("100 g");
});

test("a saved list is brought in line: unneeded and duplicate items go, ticks and hand-added items stay", () => {
  const stored = [
    { id: "1", name: "Rice", amount: "400 g", category: "Pantry", manual: false },
    { id: "2", name: "rice", amount: "400 g", category: "Pantry", manual: false },
    { id: "3", name: "Lamb", amount: "500 g", category: "Meat", manual: false },
    { id: "4", name: "Birthday candles", amount: "", category: "Other", manual: true },
    { id: "5", name: "Eggs", amount: "4 eggs", category: "Dairy", manual: false },
  ];
  const diff = reconcileGrocery(stored, [
    { name: "Rice", amount: "200 g", category: "Pantry" },
    { name: "Eggs", amount: "4 eggs", category: "Dairy" },
    { name: "Carrots", amount: "3 carrots", category: "Produce" },
  ]);
  expect(diff.deleteIds).toEqual(["2", "3"]);
  expect(diff.updates).toEqual([{ id: "1", amount: "200 g", category: "Pantry" }]);
  expect(diff.inserts.map((i) => i.name)).toEqual(["Carrots"]);
});

test("the grocery scan never invents a weight, count or date", () => {
  const { items } = normalizeScan({ items: [
    { name: "Basmati rice", quantity: 1, unit: "kg", expires_on: "2027-03-01", certain: true },
    { name: "Tomatoes", quantity: null, unit: null, expires_on: "soon", certain: true },
    { name: "Milk", quantity: 0, unit: "ml", certain: true },
  ] });
  expect(items[0]).toMatchObject({ quantity: 1000, unit: "g", expires_on: "2027-03-01", certain: true });
  expect(items[1]).toMatchObject({ quantity: null, unit: null, expires_on: null, certain: false });
  expect(items[2]).toMatchObject({ quantity: null, certain: false });
});

test("confirmed shopping tops up existing stock instead of creating a second entry", () => {
  const stock = [{ id: "r", name: "Rice", quantity: 200, unit: "g", expires_on: null }, { id: "m", name: "Milk", quantity: 1, unit: "pc" }];
  const plan = mergePurchases(stock, [
    { name: "rice", quantity: 1000, unit: "g", expires_on: "2027-01-01", category: "Pantry" },
    { name: "Lentils", quantity: 500, unit: "g", expires_on: null, category: "Pantry" },
    { name: "lentil", quantity: 500, unit: "g", expires_on: null, category: "Pantry" },
    { name: "Milk", quantity: 1000, unit: "ml", expires_on: null, category: "Dairy" },
  ], "2026-12-01");
  expect(plan.updates).toEqual([{ id: "r", values: { quantity: 1200, purchased_on: "2026-12-01", expires_on: "2027-01-01" } }]);
  expect(plan.inserts).toHaveLength(1);
  expect(plan.inserts[0]).toMatchObject({ name: "Lentils", quantity: 1000, purchased_on: "2026-12-01", expires_on: null });
  expect(plan.conflicts).toEqual([{ name: "Milk", unit: "pc" }]);
});

test("each meal is listed once, keeping the household's own copy", () => {
  const list = uniqueRecipes([
    { title: "Protein Bagels", household_id: null, id: 1 },
    { title: "protein  bagels ", household_id: "h", id: 2 },
    { title: "Protein Bagels", household_id: "h", id: 3 },
    { title: "Harira", household_id: null, id: 4 },
  ]);
  expect(list.map((r) => r.id)).toEqual([2, 4]);
});
