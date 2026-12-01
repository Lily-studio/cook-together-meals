import { useEffect, useMemo, useRef } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useApp } from "./app-context";
import { usePlan } from "@/lib/db";
import { applyGroceryDiff, groceryWeeks, useGroceryRange, type GroceryDiff } from "@/lib/grocery-sync";
import { isoDate } from "@/lib/nutrition";
import { usePantry } from "@/lib/pantry";
import { plannedGroceries, reconcileGrocery } from "@/lib/planner";

/**
 * Keeps the saved shopping lists equal to what the plan still needs, minus the
 * pantry. Runs whenever the plan, the pantry or the lists change, from any page.
 */
export function GrocerySync() {
  const { householdId } = useApp();
  const qc = useQueryClient();
  const weeks = useMemo(() => groceryWeeks(), []);
  const plan = usePlan(householdId, weeks[0]!.from, weeks[3]!.to);
  const pantry = usePantry(householdId);
  const stored = useGroceryRange(householdId, weeks[0]!.from, weeks[3]!.from);
  const busy = useRef(false);
  const lastApplied = useRef("");

  useEffect(() => {
    if (!householdId || busy.current) return;
    if (!plan.data || !pantry.data || !stored.data) return;
    if (plan.isFetching || pantry.isFetching || stored.isFetching) return;
    const wanted = plannedGroceries({ entries: plan.data, weeks, stock: pantry.data, today: isoDate(new Date()) });
    const diffs: GroceryDiff[] = wanted
      .map((week) => ({
        weekStart: week.weekStart,
        ...reconcileGrocery(stored.data.filter((row) => row.week_start === week.weekStart), week.toBuy),
      }))
      .filter((d) => d.deleteIds.length || d.updates.length || d.inserts.length);
    if (!diffs.length) {
      lastApplied.current = "";
      return;
    }
    // The same change twice in a row means it is not sticking: stop rather than loop.
    const signature = JSON.stringify(diffs);
    if (signature === lastApplied.current) return;
    lastApplied.current = signature;
    busy.current = true;
    applyGroceryDiff(householdId, diffs)
      .catch(() => undefined)
      .finally(() => {
        busy.current = false;
        void qc.invalidateQueries({ queryKey: ["grocery"] });
      });
  }, [householdId, weeks, plan.data, pantry.data, stored.data, plan.isFetching, pantry.isFetching, stored.isFetching, qc]);

  return null;
}
