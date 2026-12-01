/** One meal, one card: the same title is the same recipe wherever it is listed. */
export const titleKey = (title: string) => title.trim().toLowerCase().replace(/\s+/g, " ");

type Listed = { title: string; household_id?: string | null; image_url?: string | null };

/** Keeps the household's own copy first, then the one with a photo, then the first listed. */
export function uniqueRecipes<T extends Listed>(recipes: T[]): T[] {
  const rank = (r: T) => (r.household_id ? 2 : 0) + (r.image_url ? 1 : 0);
  const best = new Map<string, T>();
  for (const recipe of recipes) {
    const key = titleKey(recipe.title);
    const current = best.get(key);
    if (!current || rank(recipe) > rank(current)) best.set(key, recipe);
  }
  return recipes.filter((recipe) => best.get(titleKey(recipe.title)) === recipe);
}
