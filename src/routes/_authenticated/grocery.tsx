import { createFileRoute, Link } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Camera, RefreshCw, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { AppShell, Card } from "@/components/app-shell";
import { useApp } from "@/components/app-context";
import { LilySays } from "@/components/lily";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { PlanMonthButton } from "@/components/plan-month-button";
import { useGrocery, useGroceryMutations, usePlan } from "@/lib/db";
import { groceryWeeks } from "@/lib/grocery-sync";
import { usePantry } from "@/lib/pantry";
import { isoDate } from "@/lib/nutrition";
import { GROCERY_ORDER, groceryPlan } from "@/lib/planner";
import { shoppingMission } from "@/lib/quick";
import { cn } from "@/lib/utils";
import marketGroceries from "@/assets/food/market-groceries.webp.asset.json";

export const Route = createFileRoute("/_authenticated/grocery")({
  head: () => ({
    meta: [
      { title: "Groceries — Cook with Lily" },
      {
        name: "description",
        content:
          "One tidy shopping list built from your plan: week by week or the whole month, with duplicate ingredients added up.",
      },
      { property: "og:title", content: "Groceries — Cook with Lily" },
      { property: "og:description", content: "Affordable, local shopping sorted by aisle." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: GroceryPage,
});

/** Friendly aisle names for the categories stored on recipes. */
const AISLES: Record<string, string> = {
  Produce: "🥬 Vegetables & fruit",
  Meat: "🍗 Protein",
  Fish: "🐟 Fish",
  Dairy: "🥚 Eggs & dairy",
  Bakery: "🍚 Grains & bread",
  Pantry: "🥫 Pantry & legumes",
  Spices: "🌿 Herbs & spices",
  Other: "🧺 Other",
};

function GroceryPage() {
  const { householdId } = useApp();
  const qc = useQueryClient();
  const weeks = useMemo(() => groceryWeeks(), []);
  const monthFrom = weeks[0]!.from;
  const monthTo = weeks[3]!.to;

  const [tab, setTab] = useState<number | "month">(0);
  const weekIndex = tab === "month" ? 0 : tab;
  const weekStart = weeks[weekIndex]!.from;

  const monthPlan = usePlan(householdId, monthFrom, monthTo);
  const items = useGrocery(householdId, weekStart);
  const { add, toggle, remove } = useGroceryMutations(householdId, weekStart);
  const [manual, setManual] = useState("");
  const [busy, setBusy] = useState(false);

  const allEntries = monthPlan.data ?? [];
  const list = items.data ?? [];
  const [shopMode, setShopMode] = useState(false);
  // The list is already net of the pantry, so everything on it is to buy.
  const mission = useMemo(() => shoppingMission({ items: list, pantry: [] }), [list]);
  const grouped = shopMode
    ? mission.groups.map((g) => ({ cat: g.heading, hint: g.hint, rows: g.rows }))
    : GROCERY_ORDER.map((cat) => ({
        cat,
        hint: "",
        rows: list.filter((i) => i.category === cat),
      })).filter((g) => g.rows.length);

  const stock = usePantry(householdId);

  // Three honest piles: what you already have, the big monthly shop, and the
  // fresh things that are better bought week by week.
  const MONTHLY_AISLES = ["Pantry", "Spices", "Other"];
  const monthPiles = useMemo(() => {
    const today = isoDate(new Date());
    const { toBuy, atHome } = groceryPlan(
      allEntries.filter((e) => !e.cooked && e.plan_date >= today),
      (stock.data ?? []).map((s) => ({ ...s })),
    );
    return {
      have: atHome,
      monthly: toBuy.filter((i) => MONTHLY_AISLES.includes(i.category)),
      fresh: toBuy.filter((i) => !MONTHLY_AISLES.includes(i.category)),
    };
  }, [allEntries, stock.data]);
  const monthCount = monthPiles.monthly.length + monthPiles.fresh.length;

  /** The lists keep themselves up to date; this just fetches the latest plan and pantry now. */
  const rebuild = async () => {
    setBusy(true);
    try {
      await Promise.all([
        qc.invalidateQueries({ queryKey: ["plan"] }),
        qc.invalidateQueries({ queryKey: ["pantry"] }),
        qc.invalidateQueries({ queryKey: ["grocery"] }),
      ]);
      toast.success("Your list matches your plan and pantry");
    } finally {
      setBusy(false);
    }
  };

  const done = list.filter((i) => i.checked).length;
  const monthLabel = weeks[0]!.days[0]!.toLocaleDateString("en-GB", { month: "long" });

  return (
    <AppShell
      title="Groceries"
      subtitle={`${monthLabel}, week by week`}
      mood="shopping"
      right={
        tab === "month" ? (
          <PlanMonthButton size="sm" label="Replan month" reshuffle className="h-9 px-3 text-[12px]" />
        ) : (
          <Button size="sm" onClick={rebuild} disabled={busy} className="h-9 rounded-full px-3 text-[12px]">
            <RefreshCw className="size-3.5" /> {busy ? "…" : "Refresh"}
          </Button>
        )
      }
    >
      <section className="grocery-hero" aria-label="Your weekly market shop">
        <img src={marketGroceries.url} alt="A basket of fresh vegetables, herbs, bread and pantry staples" className="h-full w-full object-cover" />
        <div className="grocery-hero-copy">
          <p className="text-[10px] font-bold uppercase">From your plan to your basket</p>
          <p className="mt-1 font-display text-2xl font-semibold">One calm shop. Every meal.</p>
        </div>
      </section>
      <Link
        to="/pantry"
        className="mt-3 flex min-h-11 items-center justify-center gap-2 rounded-full bg-card px-4 text-[13px] font-semibold text-caramel shadow-soft"
      >
        <Camera className="size-4" /> Just shopped? Scan your groceries
      </Link>
      <div className="mt-4 -mx-5 flex gap-2 overflow-x-auto px-5 pb-1">
        {weeks.map((w, i) => (
          <button
            key={i}
            onClick={() => setTab(i)}
            className={cn(
              "shrink-0 rounded-full px-3.5 py-2 text-[12px] font-semibold transition-colors",
              tab === i ? "bg-caramel text-caramel-foreground" : "bg-card text-muted-foreground shadow-soft",
            )}
          >
            Week {i + 1}
            <span className="ml-1 font-normal opacity-70">
              {w.days[0]!.getDate()}–{w.days[6]!.getDate()}
            </span>
          </button>
        ))}
        <button
          onClick={() => setTab("month")}
          className={cn(
            "shrink-0 rounded-full px-3.5 py-2 text-[12px] font-semibold transition-colors",
            tab === "month" ? "bg-caramel text-caramel-foreground" : "bg-card text-muted-foreground shadow-soft",
          )}
        >
          Whole month
        </button>
      </div>

      {tab === "month" ? (
        <>
          <LilySays mood="shopping" className="mt-4">
            {monthCount
              ? `Everything still to cook in ${monthLabel} added up — ${monthCount} things to buy, with what's in your pantry already taken off.`
              : monthPiles.have.length
                ? "Your pantry covers everything that's planned. Nothing to buy."
                : "Tap “Replan month” and I'll fill four weeks, then add all the shopping up for you."}
          </LilySays>
          <div className="mt-4 grid gap-5">
            {(
              [
                ["🛒 Buy once for the whole month", monthPiles.monthly, "Dry things that keep — one big shop."],
                ["🥬 Buy fresh, week by week", monthPiles.fresh, "Better bought closer to when you cook it."],
                ["✅ Already in your kitchen", monthPiles.have, "Your pantry has enough of these for the plan."],
              ] as const
            )
              .filter(([, rows]) => rows.length)
              .map(([heading, rows, hint]) => (
                <div key={heading}>
                  <p className="font-display text-[15px] font-semibold">{heading}</p>
                  <p className="mb-2 text-[12px] text-muted-foreground">{hint}</p>
                  <ul className="grid gap-1.5">
                    {rows.map((item) => (
                      <li
                        key={item.name}
                        className={cn(
                          "flex items-center gap-3 rounded-2xl p-3 shadow-soft",
                          heading.startsWith("✅") ? "bg-olive/10" : "bg-card",
                        )}
                      >
                        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold">{item.name}</span>
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          {AISLES[item.category] ?? item.category}
                        </span>
                        <span className="shrink-0 text-[12px] font-semibold tabular-nums">{item.amount}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
          </div>
        </>
      ) : list.length === 0 ? (
        <>
          <LilySays mood="shopping" className="mt-4">
            Nothing to buy for week {weekIndex + 1}. As soon as meals are planned, their shopping appears here by itself.
          </LilySays>
          <Card className="mt-4">
            <p className="text-[13px] text-muted-foreground">
              This list fills itself from your plan, leaves out what's already in your pantry and updates whenever a meal changes.
            </p>
          </Card>
        </>
      ) : (
        <>
          <LilySays mood="shopping" className="mt-4">
            {shopMode
              ? `${mission.toBuy} things to actually buy — the rest is already at home or can wait.`
              : `${done} of ${list.length} ticked off. This is exactly what your planned meals still need, minus what's in your pantry.`}
          </LilySays>
          <button
            onClick={() => setShopMode((v) => !v)}
            className={cn(
              "mt-3 w-full rounded-full px-4 py-2.5 text-[13px] font-semibold transition-colors",
              shopMode ? "bg-caramel text-caramel-foreground" : "bg-card text-caramel shadow-soft",
            )}
          >
            {shopMode ? "Back to aisles" : "🛍️ Shopping mode — sort it for the shop"}
          </button>
          <div className="mt-4 grid gap-4">
            {grouped.map((group) => (
              <div key={group.cat} className="grocery-group">
                <p className="mb-0.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase">
                  {AISLES[group.cat] ?? group.cat}
                </p>
                {group.hint ? (
                  <p className="mb-1.5 text-[11px] text-muted-foreground">{group.hint}</p>
                ) : null}
                <ul className="grid gap-1.5">
                  {group.rows.map((item) => (
                    <li key={item.id} className="grocery-item flex items-center gap-3 rounded-2xl border border-border/55 bg-card p-3 shadow-soft">
                      <Checkbox
                        checked={item.checked}
                        onCheckedChange={(v) => toggle.mutate({ id: item.id, checked: Boolean(v) })}
                        aria-label={`Tick off ${item.name}`}
                      />
                      <div className="min-w-0 flex-1">
                        <p
                          className={cn(
                            "truncate text-[13px] font-semibold",
                            item.checked && "text-muted-foreground line-through",
                          )}
                        >
                          {item.name}
                        </p>
                        {item.amount ? (
                          <p className="text-[11px] text-muted-foreground">{item.amount}</p>
                        ) : null}
                      </div>
                      {item.manual ? (
                        <button
                          onClick={() => remove.mutate(item.id)}
                          aria-label={`Remove ${item.name}`}
                          className="text-muted-foreground hover:text-terracotta"
                        >
                          <Trash2 className="size-4" />
                        </button>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
        </>
      )}

      {tab === "month" ? null : (
        <form
          className="mt-5 flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (!manual.trim()) return;
            if (list.some((i) => i.name.trim().toLowerCase() === manual.trim().toLowerCase())) {
              toast.error(`${manual.trim()} is already on this list`);
              return;
            }
            add.mutate([{ name: manual.trim(), amount: "", category: "Other", manual: true }]);
            setManual("");
          }}
        >
          <Input
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder="Add something else…"
            className="rounded-full"
          />
          <Button type="submit" className="rounded-full px-5">
            Add
          </Button>
        </form>
      )}
    </AppShell>
  );
}
