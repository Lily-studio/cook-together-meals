import { GROCERY_ORDER, aisleFor, stockKey } from "./planner";

export type ScanUnit = "g" | "ml" | "pc";
export type ScannedItem = {
  name: string;
  /** null whenever the photo does not show it — never guessed. */
  quantity: number | null;
  unit: ScanUnit | null;
  expires_on: string | null;
  category: string;
  certain: boolean;
  note: string;
};

const text = (value: unknown, max: number) => (typeof value === "string" ? value.trim().slice(0, max) : "");

/** Reads Lily's answer leniently: anything unreadable becomes "unknown", never a made-up value. */
export function normalizeScan(raw: unknown): { items: ScannedItem[]; note: string } {
  const root = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const list = Array.isArray(root["items"]) ? (root["items"] as unknown[]) : [];
  const items = list.slice(0, 40).flatMap((entry): ScannedItem[] => {
    if (!entry || typeof entry !== "object") return [];
    const e = entry as Record<string, unknown>;
    const name = text(e["name"], 80);
    if (!name) return [];
    const amount = e["quantity"];
    let quantity = typeof amount === "number" && Number.isFinite(amount) && amount > 0 ? amount : null;
    const rawUnit = text(e["unit"], 12).toLowerCase();
    let unit: ScanUnit | null = null;
    if (rawUnit === "g" || rawUnit === "ml") unit = rawUnit;
    else if (rawUnit === "kg" || rawUnit === "l") {
      unit = rawUnit === "kg" ? "g" : "ml";
      if (quantity !== null) quantity *= 1000;
    } else if (/^(pc|pcs|piece|pieces)$/.test(rawUnit)) unit = "pc";
    if (unit === null) quantity = null;
    if (quantity !== null) quantity = Math.min(100000, Math.round(quantity * 100) / 100);
    const date = text(e["expires_on"], 10);
    const expires_on = /^\d{4}-\d{2}-\d{2}$/.test(date) && !Number.isNaN(Date.parse(date)) ? date : null;
    const given = text(e["category"], 20);
    return [{
      name,
      quantity,
      unit,
      expires_on,
      category: GROCERY_ORDER.includes(given) ? given : aisleFor(name, "Other"),
      certain: e["certain"] === true && quantity !== null && unit !== null,
      note: text(e["note"], 200),
    }];
  });
  return { items, note: text(root["note"], 400) };
}

export type Purchase = { name: string; quantity: number; unit: ScanUnit; expires_on: string | null; category: string };
type Shelf = { id: string; name: string; quantity: number; unit: string; expires_on?: string | null };

/** The pantry entry a purchase belongs to, if the household already keeps that product. */
export function shelfMatch<T extends { name: string }>(stock: T[], name: string) {
  const key = stockKey(name);
  return stock.find((s) => s.name.trim().toLowerCase() === name.trim().toLowerCase()) ?? stock.find((s) => stockKey(s.name) === key);
}

/** Confirmed shopping tops up existing stock; only genuinely new products become new entries. */
export function mergePurchases(stock: Shelf[], items: Purchase[], today: string) {
  const updates = new Map<string, { id: string; values: { quantity: number; purchased_on: string; expires_on?: string } }>();
  const inserts: (Purchase & { purchased_on: string })[] = [];
  const conflicts: { name: string; unit: string }[] = [];
  for (const item of items) {
    if (!(item.quantity > 0)) continue;
    const existing = shelfMatch(stock, item.name);
    if (existing) {
      if (existing.unit !== item.unit) {
        conflicts.push({ name: existing.name, unit: existing.unit });
        continue;
      }
      const current = updates.get(existing.id)?.values;
      const quantity = Math.round(((current?.quantity ?? existing.quantity) + item.quantity) * 100) / 100;
      // With old stock still on the shelf, the earlier date is the one that matters.
      const dates = [item.expires_on, current?.expires_on ?? (existing.quantity > 0 ? existing.expires_on : null)]
        .filter((d): d is string => !!d)
        .sort();
      updates.set(existing.id, { id: existing.id, values: { quantity, purchased_on: today, ...(dates[0] ? { expires_on: dates[0] } : {}) } });
      continue;
    }
    const twin = inserts.find((i) => stockKey(i.name) === stockKey(item.name));
    if (twin) {
      if (twin.unit !== item.unit) conflicts.push({ name: twin.name, unit: twin.unit });
      else {
        twin.quantity = Math.round((twin.quantity + item.quantity) * 100) / 100;
        if (item.expires_on && (!twin.expires_on || item.expires_on < twin.expires_on)) twin.expires_on = item.expires_on;
      }
      continue;
    }
    inserts.push({ ...item, name: item.name.trim(), purchased_on: today });
  }
  return { updates: [...updates.values()], inserts, conflicts };
}
