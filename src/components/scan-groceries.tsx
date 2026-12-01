import { useId, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Camera, ImagePlus, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { analyzeGroceryPhoto } from "@/lib/grocery-scan.functions";
import { shelfMatch, type Purchase, type ScanUnit, type ScannedItem } from "@/lib/grocery-scan";
import { isoDate } from "@/lib/nutrition";
import { usePantry, usePantryMutations } from "@/lib/pantry";
import { formatStock } from "@/lib/portions";
import { useApp } from "./app-context";
import { LilyAvatar } from "./lily";
import { reactLily } from "./lily-character";
import { toDataUrl } from "./show-lily";
import { Button } from "./ui/button";
import { Input } from "./ui/input";
import { Label } from "./ui/label";
import { Textarea } from "./ui/textarea";

type Row = {
  key: string;
  name: string;
  quantity: string;
  unit: ScanUnit | "";
  expires_on: string;
  category: string;
  /** Lily was unsure, so the cook has to look at this one. */
  unsure: boolean;
  note: string;
  /** The cook corrected it or said it is right. */
  checked: boolean;
};

const toRow = (item: ScannedItem, index: number): Row => ({
  key: `${Date.now()}-${index}`,
  name: item.name,
  quantity: item.quantity === null ? "" : String(item.quantity),
  unit: item.unit ?? "",
  expires_on: item.expires_on ?? "",
  category: item.category,
  unsure: !item.certain,
  note: item.note,
  checked: false,
});

const amountOf = (row: Row) => Number(row.quantity.replace(",", "."));

/** Photograph the shopping, check what Lily read, then put it in the pantry. */
export function ScanGroceries() {
  const prefix = useId();
  const { householdId } = useApp();
  const camera = useRef<HTMLInputElement>(null);
  const gallery = useRef<HTMLInputElement>(null);
  const analyze = useServerFn(analyzeGroceryPhoto);
  const { data: stock = [] } = usePantry(householdId);
  const { addPurchases } = usePantryMutations(householdId);
  const [photo, setPhoto] = useState("");
  const [rows, setRows] = useState<Row[] | null>(null);
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState("");

  const look = async (image: string, note: string, current: Row[] | null) => {
    setBusy(true);
    setError("");
    reactLily("thinking");
    try {
      const known = current?.length
        ? ` Items so far (keep the cook's corrections): ${current.map((r) => `${r.name} ${r.quantity || "?"} ${r.unit || "?"}`).join("; ")}.`
        : "";
      const result = await analyze({ data: { image, comment: `${note}${known}`.slice(0, 2000), today: isoDate(new Date()) } });
      if ("error" in result) {
        setError(result.error);
        return;
      }
      setRows(result.scan.items.map(toRow));
      reactLily("excited");
    } catch {
      setError("Lily can't reach your account right now. Nothing was added.");
    } finally {
      setBusy(false);
    }
  };

  const pick = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/") || file.size > 20 * 1024 * 1024) {
      setError("Choose an image under 20 MB.");
      return;
    }
    setRows(null);
    setComment("");
    setDone("");
    setError("");
    try {
      const image = await toDataUrl(file, 1400);
      setPhoto(image);
      await look(image, "", null);
    } catch {
      setError("This photo could not be opened. Try a JPEG or PNG from your gallery.");
    }
  };

  const edit = (key: string, values: Partial<Row>) =>
    setRows((list) => (list ?? []).map((r) => (r.key === key ? { ...r, ...values, checked: true } : r)));

  const problemOf = (row: Row) => {
    if (!row.name.trim()) return "Give it a name.";
    if (!(amountOf(row) > 0)) return "I couldn't read how much — please type the amount, or remove it.";
    if (!row.unit) return "Choose g, ml or pc.";
    const shelf = shelfMatch(stock, row.name);
    if (shelf && shelf.unit !== row.unit) return `${shelf.name} is in your pantry in ${shelf.unit} — please give this amount in ${shelf.unit}.`;
    if (row.unsure && !row.checked) return row.note ? `Please check: ${row.note}` : "Please check this one and tick it if it's right.";
    return "";
  };

  const list = rows ?? [];
  const ready = list.length > 0 && list.every((r) => !problemOf(r));

  const save = async () => {
    if (!ready || addPurchases.isPending) return;
    const items: Purchase[] = list.map((r) => ({
      name: r.name.trim(),
      quantity: amountOf(r),
      unit: r.unit as ScanUnit,
      expires_on: r.expires_on || null,
      category: r.category,
    }));
    try {
      const result = await addPurchases.mutateAsync(items);
      if (result.conflicts.length) {
        setError(`Not added because the unit differs from your pantry: ${result.conflicts.map((c) => c.name).join(", ")}.`);
      }
      const summary = `${result.added} new and ${result.updated} topped up in your pantry. Your grocery list has been updated.`;
      setDone(summary);
      setRows(null);
      setPhoto("");
      setComment("");
      reactLily("heart");
      toast.success("Your shopping is in the pantry");
    } catch (e) {
      setError(e instanceof Error ? `Not saved: ${e.message}` : "Not saved. Please try again.");
    }
  };

  return (
    <section className="scan-plate my-5 overflow-hidden rounded-[2rem] border border-border/70 bg-card p-4 shadow-soft sm:p-5" aria-labelledby={`${prefix}-title`}>
      <div className="scan-plate-header -m-4 mb-4 flex items-center gap-3 p-4 sm:-m-5 sm:mb-5 sm:p-5">
        <LilyAvatar size={52} mood={busy ? "thinking" : done ? "heart" : "shopping"} interactive={false} />
        <div>
          <p className="text-[10px] font-bold text-caramel uppercase">Just back from the shop?</p>
          <h2 id={`${prefix}-title`} className="font-display text-2xl font-semibold">Scan my groceries</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">Show me your shopping and I'll put it in your pantry.</p>
        </div>
      </div>
      <input ref={camera} aria-label="Take a groceries photo" type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      <input ref={gallery} aria-label="Choose a groceries photo" type="file" accept="image/*" className="hidden" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} />
      <div className="rounded-[1.5rem] border border-dashed border-caramel/35 bg-secondary/45 p-4">
        <p className="mb-3 text-center text-[12px] text-muted-foreground">Lay things out with the labels facing up — I only record weights and dates I can actually read.</p>
        <div className="flex flex-wrap justify-center gap-2">
          <Button className="rounded-full" disabled={busy || addPurchases.isPending} onClick={() => camera.current?.click()}><Camera className="size-4" />Take a photo</Button>
          <Button variant="outline" className="rounded-full bg-card" disabled={busy || addPurchases.isPending} onClick={() => gallery.current?.click()}><ImagePlus className="size-4" />Choose photo</Button>
        </div>
      </div>
      {photo ? <img src={photo} alt="Your groceries for review" className="mt-4 max-h-72 w-full rounded-[1.5rem] bg-secondary object-contain" /> : null}
      {busy ? <p role="status" className="mt-3 text-sm text-muted-foreground">Lily is reading your shopping…</p> : null}
      {error ? <p role="alert" className="mt-3 text-sm text-destructive">{error}</p> : null}
      {done ? <p role="status" className="mt-3 rounded-2xl bg-olive/10 p-3 text-sm">{done}</p> : null}
      {photo && !busy && !rows ? <Button variant="outline" className="mt-3" onClick={() => void look(photo, comment, null)}>Try again</Button> : null}

      {rows ? (
        <div className="mt-4 space-y-4 rounded-[1.5rem] border border-border/60 bg-background/55 p-4">
          <p className="text-sm text-muted-foreground">Check each item before it goes in. Anything I couldn't read is left empty for you — I don't guess weights or dates.</p>
          <ul className="space-y-3">
            {list.map((row, i) => {
              const problem = problemOf(row);
              const shelf = shelfMatch(stock, row.name);
              return (
                <li key={row.key} className={`rounded-2xl border p-3 ${problem ? "border-terracotta/50 bg-terracotta/5" : "border-border/60 bg-card"}`}>
                  <div className="flex items-center gap-2">
                    <Input aria-label={`Item ${i + 1} name`} value={row.name} onChange={(e) => edit(row.key, { name: e.target.value })} />
                    <Button variant="ghost" size="icon" aria-label={`Remove item ${i + 1}`} onClick={() => setRows(list.filter((r) => r.key !== row.key))}><Trash2 className="size-4" /></Button>
                  </div>
                  <div className="mt-2 flex flex-wrap items-center gap-2">
                    <Input aria-label={`Item ${i + 1} amount`} inputMode="decimal" placeholder="Amount" value={row.quantity} className="w-24" onChange={(e) => edit(row.key, { quantity: e.target.value })} />
                    <select aria-label={`Item ${i + 1} unit`} value={row.unit} onChange={(e) => edit(row.key, { unit: e.target.value as Row["unit"] })} className="min-h-9 rounded-lg border border-input bg-card px-2 text-sm">
                      <option value="">unit</option>
                      <option value="g">g</option>
                      <option value="ml">ml</option>
                      <option value="pc">pc</option>
                    </select>
                    <label className="flex items-center gap-1 text-[12px] text-muted-foreground">
                      Best before
                      <input type="date" aria-label={`Item ${i + 1} best before`} value={row.expires_on} onChange={(e) => edit(row.key, { expires_on: e.target.value })} className="rounded-lg border border-input bg-card px-2 py-1 text-[12px]" />
                    </label>
                  </div>
                  {problem ? <p className="mt-2 text-[12px] font-semibold text-terracotta">{problem}</p> : null}
                  {row.unsure && !row.checked && amountOf(row) > 0 && row.unit ? (
                    <label className="mt-2 flex items-center gap-2 text-[12px]">
                      <input type="checkbox" aria-label={`Item ${i + 1} is right`} onChange={() => edit(row.key, {})} /> Yes, this is right
                    </label>
                  ) : null}
                  {!problem && shelf ? <p className="mt-2 text-[12px] text-muted-foreground">Tops up your {shelf.name} ({formatStock(shelf.quantity, shelf.unit)} at home now).</p> : null}
                </li>
              );
            })}
          </ul>
          <Button variant="outline" size="sm" className="rounded-full" onClick={() => setRows([...list, { key: `new-${Date.now()}`, name: "", quantity: "", unit: "", expires_on: "", category: "Other", unsure: false, note: "", checked: true }])}>
            <Plus className="size-4" />Add something I missed
          </Button>
          <div>
            <Label htmlFor={`${prefix}-comment`}>Anything I got wrong?</Label>
            <Textarea id={`${prefix}-comment`} value={comment} disabled={busy} onChange={(e) => setComment(e.target.value)} placeholder="The white bag is flour, 1 kg; there are 6 yoghurts…" />
            <Button variant="outline" className="mt-2" disabled={busy || !comment.trim()} onClick={() => void look(photo, comment, list)}>Ask Lily to look again</Button>
          </div>
          <Button className="min-h-11 w-full" disabled={!ready || busy || addPurchases.isPending} onClick={() => void save()}>
            {addPurchases.isPending ? "Saving…" : list.length ? `Confirm and add ${list.length} ${list.length === 1 ? "item" : "items"} to my pantry` : "Nothing to add"}
          </Button>
        </div>
      ) : null}
    </section>
  );
}
