import { useQuery } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import type { GroceryItem } from "./db";
import { isoDate, startOfWeek, weekDates } from "./nutrition";
import type { GroceryLine } from "./planner";

const db = supabase as unknown as { from: (table: string) => any };

/** The four weeks the plan and the shopping lists cover, starting with this one. */
export function groceryWeeks(now = new Date()) {
  const first = startOfWeek(now);
  return Array.from({ length: 4 }, (_, i) => {
    const start = new Date(first);
    start.setDate(start.getDate() + i * 7);
    const days = weekDates(start);
    return { from: isoDate(days[0]!), to: isoDate(days[6]!), days };
  });
}

export function useGroceryRange(householdId: string | undefined, from: string, to: string) {
  return useQuery({
    queryKey: ["grocery", householdId, "range", from, to],
    enabled: !!householdId,
    queryFn: async (): Promise<GroceryItem[]> => {
      const { data, error } = await db
        .from("grocery_items")
        .select("*")
        .eq("household_id", householdId)
        .gte("week_start", from)
        .lte("week_start", to)
        .order("created_at");
      if (error) throw error;
      return (data ?? []) as GroceryItem[];
    },
  });
}

export type GroceryDiff = {
  weekStart: string;
  deleteIds: string[];
  updates: { id: string; amount: string; category: string }[];
  inserts: GroceryLine[];
};

export async function applyGroceryDiff(householdId: string, diffs: GroceryDiff[]) {
  for (const diff of diffs) {
    if (diff.deleteIds.length) {
      const { error } = await db.from("grocery_items").delete().in("id", diff.deleteIds);
      if (error) throw error;
    }
    for (const u of diff.updates) {
      const { error } = await db.from("grocery_items").update({ amount: u.amount, category: u.category }).eq("id", u.id);
      if (error) throw error;
    }
    if (diff.inserts.length) {
      const { error } = await db
        .from("grocery_items")
        .insert(diff.inserts.map((i) => ({ ...i, household_id: householdId, week_start: diff.weekStart })));
      if (error) throw error;
    }
  }
}
