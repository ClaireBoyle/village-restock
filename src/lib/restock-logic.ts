// The rules of a restock, as pure functions shared by the device and the server.
// No storage, no React: easy to test and to reason about.
import { barConfectionWall } from './bar-confection-wall';
import type { Catalogue, CatArea, CatDepartment, ReadyTarget, RestockMethod } from './catalogue-types';
import { defrostSuggestion, type DefrostSuggestion } from './defrost-rows';
import { formatQty, requiredForPar, round2 } from './restock-math';

export type ShortReason = 'insufficient' | 'access' | 'time' | 'other';
export type AreaStatus = 'not_started' | 'in_progress' | 'complete' | 'skipped';
export type CardState = 'none' | 'ok' | 'warn' | 'bad';
/** full: every area, once a night · quick: a picked list · area: one area on its own (e.g. Candy Bar's confection stand). */
export type SessionKind = 'full' | 'quick' | 'area';
/** Area restocks follow the full-restock rules, just for one area. */
const asFull = (kind: SessionKind) => kind !== 'quick';

/** Two devices entered different values for the same thing. The server kept "theirs". */
export interface Conflict {
  field: 'currentQty' | 'requestedQty' | 'routineChoice';
  theirs: number | string | null; theirsBy: string | null; theirsAt: string | null;
  mine: number | string | null; mineBy: string | null; mineAt: string | null;
}
/** Fields where a clash between two people must be resolved by a person. */
export const CONFLICT_FIELDS = ['currentQty', 'requestedQty', 'routineChoice'] as const;
export type LineState = 'todo' | 'done' | 'part' | 'short';

export const SHORT_REASONS: [ShortReason, string][] = [
  ['insufficient', 'Not enough in storeroom'],
  ['access', 'Couldn’t access stock'],
  ['time', 'Interrupted / ran out of time'],
  ['other', 'Other'],
];
/** Reasons that mean "couldn't finish collecting", not "the storeroom was short". */
export const isOperational = (r: ShortReason | null | undefined) => r === 'access' || r === 'time' || r === 'other';
export const SKIP_REASONS = ['Being cleaned or defrosted', 'Another staff member is doing it', 'Ran out of time', 'Not in use tonight'];
export const EXCEPTION_REASONS = ['Ran out of time before close', 'Stock or area unavailable', 'Manager approved', 'Other'];

/** One product in one checking area, with everything a card needs. */
export interface PlacementView {
  placementId: string;
  productId: string;
  areaId: string;
  areaName: string;
  productName: string;
  unitSingular: string;
  unitPlural: string;
  method: RestockMethod;
  par: number | null;
  allowDecimal: boolean;
  locationId: string | null;
  locationName: string | null;
  instructions: string;
  categoryName: string | null;
  /** The product's type on the collection list (its category, or the broader group it's in), and that type's order. */
  typeGroup?: string | null;
  typeOrder?: number;
  categoryOrder?: number;
  /** Menu items to mark as sold out if this product runs out. */
  affects: string[];
  /** Reference photo, if one has been added. */
  /** The area whose screen this product appears on (its own area, or the area its section belongs to). */
  screenAreaId: string;
  /** In an optional section (e.g. Spirits cupboard): never required, collapsed by default. */
  optional: boolean;
  /** In a side of a stand (e.g. the Candy Bar confection stand's "Side A"): staff enter what each side needs;
   *  it's collected as one total and filled side by side. */
  side?: string | null;
  /** Subheading shown above this product (starts a group, e.g. "Mixers, Water & Milk"). */
  heading?: string | null;
  /** Full restock: grabbed from this upstairs area for front of house ("Refill FOH"), not from downstairs. */
  pickupAreaId?: string | null;
  pickupAreaName?: string | null;
  /** What's grabbed is suggested for the same product in the pickup area, to replace it from downstairs. */
  pickupSuggest?: boolean;
  photoPath: string | null;
  photoCredit?: string | null;
  /** Where to reach in the storeroom (collection line), and what to take down for this product (top of the list). */
  collectNote?: string | null;
  collectReminder?: string | null;
  /** A "Needs refill" task done from another area's stock (e.g. the malt powder container, from the coffee cupboard):
   *  ticked, it's a reminder at the top of that area's screen, not a line on the downstairs list. */
  remindAreaId?: string | null;
  remindAreaName?: string | null;
  /** Defrost rows (Gold Class Kitchen): pull an amount or "Not needed", with where it's from and where it goes. */
  defrost?: boolean;
  grabNote?: string | null;
  fallbackNote?: string | null;
  putNote?: string | null;
  readyUnitSingular?: string | null;
  readyUnitPlural?: string | null;
  readyPer?: number | null;
  readyTargets?: ReadyTarget[];
  /** Made or portioned in morning prep (e.g. cut carrot): entered amounts are for the morning team, not collected. */
  prepTaskId?: string | null;
  prepTaskName?: string | null;
  /** A working drawer or tub refilled from stock already upstairs: a task (Refilled / Already full / Needs stock), never an amount. */
  refillSource?: string | null;
  /** Shows and edits another row's requirement (e.g. "Already planned in Defrost"): never a requirement of its own. */
  linkedPlacementId?: string | null;
  /** Where the product comes from when the usual spot is empty (its storeroom), if not the same as this row's. */
  fallbackLocationId?: string | null;
  fallbackLocationName?: string | null;
  /** (On the collection list only) a defrost pull: only what upstairs didn't have is collected. */
  pullRemainder?: boolean;
}

/** What staff have recorded for one placement during a restock. Blank = not yet. */
export interface ItemState {
  currentQty: number | null;
  requestedQty: number | null;
  routineChoice: 'needed' | 'not_needed' | null;
  collectedMode: 'all' | 'partial' | null;
  collectedQty: number | null;
  shortfallReason: ShortReason | null;
  flagged: boolean;
  /** Candy Bar: nothing collected and none left on display (Out of stock). */
  noneOnDisplay?: boolean;
  /** Kitchen refill task: refilled · full (already full) · needs_stock (still to do). */
  /** A working drawer or tub: refilled (Stocked; 'full' from older versions also means Stocked) or needs_stock. */
  refillStatus?: 'refilled' | 'full' | 'needs_stock' | null;
  /** Defrost: pulled from the upstairs freezer (null = not yet). Less than needed: the rest comes from downstairs. */
  upstairsQty?: number | null;
  /** Gold Class Bar: "None left here" ticked on the check (an open bottle that can still be used counts as stock). */
  noneLeftHere?: boolean;
  /** Gold Class Bar: "Some left" / "None left" at that spot (an open bottle or jar with usable stock is Some left). Null = not said. */
  leftHere?: 'some' | 'none' | null;
  /** Gold Class Bar: shortage status chosen on the Finish screen (null = worked out from the checks). */
  statusOverride?: 'out' | 'low' | 'unconfirmed' | null;
  /** Set when two people entered different counts; cleared when someone chooses. */
  conflict?: Conflict | null;
}

export const EMPTY_ITEM: ItemState = {
  currentQty: null, requestedQty: null, routineChoice: null,
  collectedMode: null, collectedQty: null, shortfallReason: null, flagged: false, noneOnDisplay: false, refillStatus: null, upstairsQty: null, noneLeftHere: false, leftHere: null, statusOverride: null, conflict: null,
};

/** A section shown inside an area's screen (e.g. "Spirits cupboard" inside Back bench). */
export interface AreaSection { area: CatArea; mode: 'open' | 'collapsed' | 'optional' | 'side'; placements: PlacementView[] }

/** A side's short name: "Confection stand · Side A" → "Side A". */
export const sideLabel = (sectionName: string, parentName: string) => (sectionName.startsWith(`${parentName} · `) ? sectionName.slice(parentName.length + 3) : sectionName).trim();

export interface DepartmentView {
  department: CatDepartment;
  /** Screens staff move between. Each area's placements include those of its sections, after its own. */
  areas: { area: CatArea; placements: PlacementView[]; own: PlacementView[]; sections: AreaSection[] }[];
  placements: PlacementView[];
  byId: Map<string, PlacementView>;
  locationOrder: Map<string, number>;
  /** Storeroom reminders for the collection list, by storeroom id. */
  locationNotes: Map<string, string>;
  /**
   * Refill FOH: screens that are upstairs pickup spots (they hold an area something is grabbed from).
   * Empty for departments without pickups, which keep the plain Check → Collect → Finish flow.
   */
  bohScreenIds: Set<string>;
  /** Pickup spots in walking order (the department's area order), for grouping the Refill FOH list. */
  pickupOrder: Map<string, number>;
}

/** Arrange a department's catalogue area by area, in staff checking order. */
export function departmentView(cat: Catalogue, departmentId: string): DepartmentView | null {
  const department = cat.departments.find((d) => d.id === departmentId);
  if (!department) return null;
  const products = new Map(cat.products.map((p) => [p.id, p]));
  const locations = new Map(cat.locations.map((l) => [l.id, l]));
  const categories = new Map(cat.categories.map((c) => [c.id, c.name]));
  // Types for the collection list: a category's broader group (e.g. Wine), ordered by its first category.
  const typeOf = new Map<string, { label: string; order: number; own: number }>();
  {
    const first = new Map<string, number>();
    cat.categories.forEach((c, i) => {
      const label = c.collectGroup?.trim() || c.name;
      const k = `${c.departmentId}|${label.toLowerCase()}`;
      if (!first.has(k)) first.set(k, c.sortOrder * 1000 + i);
      typeOf.set(c.id, { label, order: first.get(k)!, own: c.sortOrder * 1000 + i });
    });
  }
  const prepNames = new Map((cat.prepTasks ?? []).filter((t) => t.departmentId === departmentId && t.active !== false).map((t) => [t.id, t.name]));
  const all = cat.areas
    .filter((a) => a.departmentId === departmentId)
    .sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  const ids = new Set(all.map((a) => a.id));
  const byArea = new Map(all.map((a) => [a.id, a]));
  // A section belongs to another area's screen; one whose parent is gone or itself a section stands alone.
  const parentOf = (a: CatArea) => {
    const pid = a.parentAreaId;
    if (!pid || pid === a.id || !ids.has(pid)) return null;
    const parent = all.find((x) => x.id === pid)!;
    return parent.parentAreaId && ids.has(parent.parentAreaId) ? null : pid;
  };
  // An area with defrost rows (e.g. Defrost): every "staff enter" product in it is one, even one just added without notes.
  const placementsOf = (area: CatArea, screenAreaId: string, optional: boolean) => {
    const list = placementRows(area, screenAreaId, optional);
    return list.some((p) => p.defrost) ? list.map((p) => (p.method === 'manual' && !p.defrost ? { ...p, defrost: true, readyTargets: [] } : p)) : list;
  };
  const placementRows = (area: CatArea, screenAreaId: string, optional: boolean) => cat.placements
    .filter((pl) => pl.checkAreaId === area.id && products.get(pl.productId)?.departmentId === departmentId)
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .map((pl): PlacementView => {
      const p = products.get(pl.productId)!;
      const locId = pl.locationId ?? p.defaultLocationId;
      const pick = pl.pickupAreaId && pl.pickupAreaId !== area.id ? byArea.get(pl.pickupAreaId) : undefined;
      const remind = p.method === 'routine' && pl.remindAreaId && pl.remindAreaId !== area.id ? byArea.get(pl.remindAreaId) : undefined;
      // A unit override needs both words (e.g. bottle / bottles), or it's ignored.
      const ownUnit = pl.unitSingular?.trim() && pl.unitPlural?.trim();
      return {
        placementId: pl.id, productId: p.id, areaId: area.id, areaName: area.name, productName: p.name,
        unitSingular: ownUnit ? pl.unitSingular!.trim() : p.unitSingular, unitPlural: ownUnit ? pl.unitPlural!.trim() : p.unitPlural, method: p.method,
        pickupAreaId: pick?.id ?? null, pickupAreaName: pick?.name ?? null, pickupSuggest: !!pick && !!pl.pickupSuggest,
        par: pl.parLevel, allowDecimal: p.allowDecimal, locationId: locId,
        locationName: locId ? locations.get(locId)?.name ?? null : null,
        instructions: pl.instructions ?? p.instructions,
        categoryName: p.categoryId ? categories.get(p.categoryId) ?? null : null,
        typeGroup: p.categoryId ? typeOf.get(p.categoryId)?.label ?? null : null,
        typeOrder: p.categoryId ? typeOf.get(p.categoryId)?.order ?? 1e9 : 1e9,
        categoryOrder: p.categoryId ? typeOf.get(p.categoryId)?.own ?? 1e9 : 1e9,
        affects: p.affects ?? [],
        photoPath: p.photoPath ?? null,
        photoCredit: p.photoCredit ?? null,
        collectNote: pl.collectNote?.trim() || null,
        collectReminder: p.collectReminder?.trim() || null,
        remindAreaId: remind?.id ?? null, remindAreaName: remind?.name ?? null,
        heading: pl.heading?.trim() || null,
        screenAreaId, optional,
        refillSource: pl.refillSource?.trim() || null,
        fallbackLocationId: p.defaultLocationId && p.defaultLocationId !== locId ? p.defaultLocationId : null,
        fallbackLocationName: p.defaultLocationId && p.defaultLocationId !== locId ? locations.get(p.defaultLocationId)?.name ?? null : null,
        linkedPlacementId: pl.linkedPlacementId && pl.linkedPlacementId !== pl.id ? pl.linkedPlacementId : null,
        prepTaskId: pl.prepTaskId && prepNames.has(pl.prepTaskId) ? pl.prepTaskId : null,
        prepTaskName: pl.prepTaskId ? prepNames.get(pl.prepTaskId) ?? null : null,
        ...defrostFields(pl, p.method),
      };
    });
  const areas = all.filter((a) => !parentOf(a)).map((area) => {
    const rows = placementsOf(area, area.id, false);
    const own = department.name === 'Gold Class Bar' && area.name === 'Confection' ? barConfectionWall(rows) : rows;
    const sections: AreaSection[] = all.filter((a) => parentOf(a) === area.id).map((sec) => {
      const mode = sec.sectionMode === 'optional' || sec.sectionMode === 'collapsed' || sec.sectionMode === 'side' ? sec.sectionMode : 'open';
      const list = placementsOf(sec, area.id, mode === 'optional');
      return { area: sec, mode, placements: mode === 'side' ? list.map((p) => ({ ...p, side: sideLabel(sec.name, area.name) })) : list };
    });
    return { area, own, sections, placements: [...own, ...sections.flatMap((x) => x.placements)] };
  });
  const placements = areas.flatMap((a) => a.placements);
  // A link to a row that isn't in this department (or is hidden) is ignored.
  const known = new Set(placements.map((p) => p.placementId));
  for (const p of placements) if (p.linkedPlacementId && !known.has(p.linkedPlacementId)) p.linkedPlacementId = null;
  // Upstairs pickup spots, and the screens they're on (an area, or the area a section belongs to).
  const pickupOrder = new Map<string, number>();
  areas.forEach((a, i) => { pickupOrder.set(a.area.id, i * 100); a.sections.forEach((x, j) => pickupOrder.set(x.area.id, i * 100 + j + 1)); });
  // Not an Upstairs step: defrost pulls (pulled on the Defrost screen) and refills from the same screen
  // (e.g. the chicken tenders drawer, refilled from the box in another compartment of the same freezer).
  const screenOf = (id: string) => { const a = byArea.get(id)!; return parentOf(a) ?? a.id; };
  const bohScreenIds = new Set(placements.filter((p) => p.pickupAreaId && !p.defrost && screenOf(p.pickupAreaId) !== p.screenAreaId)
    .map((p) => screenOf(p.pickupAreaId!)));
  return {
    department: department.name === 'Gold Class Kitchen' ? { ...department, noneLeftCheck: true } : department,
    areas, placements, bohScreenIds, pickupOrder,
    byId: new Map(placements.map((p) => [p.placementId, p])),
    locationOrder: new Map(cat.locations.map((l, i) => [l.id, l.sortOrder * 1000 + i])),
    locationNotes: new Map(cat.locations.filter((l) => l.collectNote?.trim()).map((l) => [l.id, l.collectNote!.trim()])),
  };
}

/** Defrost notes and targets, only on "staff enter" products that have any. */
function defrostFields(pl: Catalogue['placements'][number], method: RestockMethod): Partial<PlacementView> {
  const t = (v: string | null | undefined) => v?.trim() || null;
  const grabNote = t(pl.grabNote), fallbackNote = t(pl.fallbackNote), putNote = t(pl.putNote);
  const readyTargets = pl.readyTargets ?? [];
  if (method !== 'manual' || !(grabNote || putNote || fallbackNote || readyTargets.length)) return {};
  return {
    defrost: true, grabNote, fallbackNote, putNote, readyTargets,
    readyUnitSingular: t(pl.readyUnitSingular), readyUnitPlural: t(pl.readyUnitPlural), readyPer: pl.readyPer ?? null,
  };
}

/** The view has defrost rows with admits targets: ask for tomorrow's forecast admits. */
export const usesAdmits = (placements: PlacementView[]) => placements.some((p) => p.defrost && p.readyTargets?.length);

/** The same view, narrowed to one area (and its sections): what an area restock covers. */
export function scopeView(view: DepartmentView, areaId: string | null | undefined): DepartmentView {
  const areas = view.areas.filter((a) => a.area.id === areaId);
  const placements = areas.flatMap((a) => a.placements);
  return { ...view, areas, placements, byId: new Map(placements.map((p) => [p.placementId, p])) };
}

// ---------------------------------------------------------------------------
// One product card
// ---------------------------------------------------------------------------
/** Amount to collect, or null while the card hasn't been filled in. */
export function needOf(p: PlacementView, i: ItemState): number | null {
  // A working drawer (Stocked / Needs stock: what's needed from downstairs is entered under the spare stock) or a
  // linked row is never a requirement of its own.
  if (p.refillSource || p.linkedPlacementId) return null;
  // Quick Restock asks for the amount needed directly, also for target-level products (no shelf count).
  if (p.method === 'par') return i.currentQty === null && i.requestedQty !== null ? i.requestedQty : p.par === null ? null : requiredForPar(p.par, i.currentQty);
  if (p.method === 'manual') return i.requestedQty;
  return null;
}

/** Quick Restock: products picked by amount. Refill tasks, linked rows and prep-made stock are restocked other ways. */
export const isQuickPick = (p: PlacementView) => !p.refillSource && !p.linkedPlacementId && !p.prepTaskId && !p.remindAreaId;

/** Quick Restock: the amount entered as needed (null = not on the list). */
export const quickNeed = (p: PlacementView, i: ItemState): number | null => (p.method === 'routine' ? null : i.requestedQty);

/**
 * Quick Restock's list: what's been picked (an amount above zero, or a task marked needed), in the order
 * it was added on this device and then as listed, so another device resuming it sees the same list.
 */
export function quickPlacements(view: DepartmentView, items: Map<string, ItemState>, order: string[]): PlacementView[] {
  const on = (p: PlacementView) => {
    const i = items.get(p.placementId) ?? EMPTY_ITEM;
    return isQuickPick(p) && (p.method === 'routine' ? i.routineChoice === 'needed' : (i.requestedQty ?? 0) > 0);
  };
  const picked = view.placements.filter(on);
  const rank = new Map(order.map((id, n) => [id, n]));
  return picked.map((p, n) => ({ p, n })).sort((a, b) => (rank.get(a.p.placementId) ?? 1e6 + a.n) - (rank.get(b.p.placementId) ?? 1e6 + b.n)).map((x) => x.p);
}

/**
 * Restocking is exception-based: staff enter numbers only for what needs topping up.
 * Only target-level (par) products need a count before a restock can finish cleanly;
 * a blank "staff enter" product or routine task simply wasn't needed (still recorded as
 * "not entered", which is different from 0).
 */
export function isRequired(p: PlacementView): boolean {
  return p.method === 'par' && !p.optional && !p.refillSource && !p.linkedPlacementId;
}

export function isChecked(p: PlacementView, i: ItemState): boolean {
  if (p.refillSource) return !!i.refillStatus;
  if (p.linkedPlacementId) return false; // its requirement is counted on the row it's linked to
  if (i.conflict) return false; // needs a person to choose first
  if (p.method === 'par') return i.currentQty !== null || i.requestedQty !== null;
  if (p.method === 'manual') return i.requestedQty !== null;
  return i.routineChoice !== null;
}

/** none = not checked (grey) · warn = something to collect (amber) · ok = stocked (green). */
export function cardState(p: PlacementView, i: ItemState): CardState {
  if (i.conflict) return 'bad';
  if (!isChecked(p, i)) return 'none';
  if (p.method === 'routine') return i.routineChoice === 'needed' ? 'warn' : 'ok';
  return (needOf(p, i) ?? 0) > 0 ? 'warn' : 'ok';
}

// ---------------------------------------------------------------------------
// Instructions: say general things once per area, not under every product
// ---------------------------------------------------------------------------
/**
 * Splits product instructions into notes for the whole area (the same text on
 * several products, e.g. "check both sides of the stand") and notes that are
 * really about one product. Nothing is removed from the data: shared text is
 * just shown once at the top of the area instead of under every product.
 */
export function areaNotes(placements: PlacementView[]): { shared: string[]; own: Map<string, string> } {
  const norm = (t: string) => t.trim().replace(/\s+/g, ' ').toLowerCase();
  const withText = placements.filter((p) => p.method !== 'routine' && p.instructions.trim());
  const counts = new Map<string, { text: string; n: number }>();
  for (const p of withText) {
    const k = norm(p.instructions);
    const c = counts.get(k);
    if (c) c.n++; else counts.set(k, { text: p.instructions.trim(), n: 1 });
  }
  // Shared = on at least 3 products, or on every product when the area is small (2+).
  const isShared = (n: number) => n >= 3 || (n >= 2 && n === placements.length);
  const shared = [...counts.values()].filter((c) => isShared(c.n)).map((c) => c.text);
  const sharedKeys = new Set(shared.map(norm));
  const own = new Map<string, string>();
  for (const p of withText) if (!sharedKeys.has(norm(p.instructions))) own.set(p.placementId, p.instructions.trim());
  return { shared, own };
}

// ---------------------------------------------------------------------------
// Areas
// ---------------------------------------------------------------------------
export function areaStatus(recorded: AreaStatus | undefined, placements: PlacementView[], items: Map<string, ItemState>): AreaStatus {
  if (recorded === 'complete' || recorded === 'skipped') return recorded;
  return placements.some((p) => isChecked(p, items.get(p.placementId) ?? EMPTY_ITEM)) ? 'in_progress' : 'not_started';
}

// ---------------------------------------------------------------------------
// Collection list
// ---------------------------------------------------------------------------
export interface CollectionLine {
  key: string;
  kind: 'qty' | 'task';
  productName: string;
  unitSingular: string;
  unitPlural: string;
  locationId: string | null;
  locationName: string;
  total: number;
  instructions: string;
  /** Reference photo of the product, if one has been added. */
  photoPath?: string | null;
  photoCredit?: string | null;
  /** Defrost rows: where to grab it, where to look if that's empty, and where it goes. */
  grabNote?: string | null;
  fallbackNote?: string | null;
  putNote?: string | null;
  /** Where to reach in the storeroom (e.g. "Lower-right compartment, beside the zucchini wedges"). */
  collectNote?: string | null;
  /** What to take down for it (e.g. "Take tubs and boxes for the burger patties"), shown at the top of the list. */
  collectReminder?: string | null;
  /** Each placement this line restocks, with how much it needs. label: what that share is for, on a merged line.
   *  side: the side of a stand it's for (e.g. "Side A"), so it can be filled side by side. */
  parts: { placementId: string; areaName: string; need: number; label?: string; side?: string }[];
}

/**
 * Everything that needs collecting, one line per product per storeroom.
 * The same product needed in two areas becomes one line with both amounts
 * listed (products have one unit, so amounts never mix units).
 */
export function collectionLines(placements: PlacementView[], items: Map<string, ItemState>): CollectionLine[] {
  const map = new Map<string, CollectionLine>();
  for (const p of placements) {
    const i = items.get(p.placementId) ?? EMPTY_ITEM;
    const locationName = p.locationName ?? 'No storeroom set';
    if (p.method === 'routine') {
      if (i.routineChoice !== 'needed') continue;
      map.set(`task:${p.placementId}`, {
        key: `task:${p.placementId}`, kind: 'task', productName: p.productName, unitSingular: p.unitSingular,
        unitPlural: p.unitPlural, locationId: p.locationId, locationName, total: 0, instructions: p.instructions, photoPath: p.photoPath ?? null, photoCredit: p.photoCredit ?? null,
        collectNote: p.collectNote ?? null, collectReminder: p.collectReminder ?? null,
        parts: [{ placementId: p.placementId, areaName: p.areaName, need: 0 }],
      });
      continue;
    }
    if (p.pullRemainder) {
      // Defrost pull: only what upstairs didn't have, from the downstairs storeroom.
      const ps = pullState(p, i);
      if (ps.state !== 'short') continue;
      const locId = p.fallbackLocationId ?? p.locationId;
      const key = `rest:${p.placementId}`;
      map.set(key, {
        key, kind: 'qty', productName: p.productName, unitSingular: p.unitSingular, unitPlural: p.unitPlural,
        locationId: locId, locationName: p.fallbackLocationName ?? p.locationName ?? 'No storeroom set', total: ps.rest, instructions: '',
        photoPath: p.photoPath ?? null, photoCredit: p.photoCredit ?? null, grabNote: p.fallbackNote ?? null, fallbackNote: null, putNote: p.putNote ?? null,
        collectReminder: p.collectReminder ?? null,
        parts: [{ placementId: p.placementId, areaName: p.areaName, need: ps.rest }],
      });
      continue;
    }
    const need = needOf(p, i);
    if (!need) continue;
    // Same product, same storeroom, same unit (packs for the fridge never merge with single bottles).
    const key = `${p.productId}|${p.locationId ?? ''}|${p.unitPlural}`;
    const line = map.get(key) ?? {
      key, kind: 'qty' as const, productName: p.productName, unitSingular: p.unitSingular, unitPlural: p.unitPlural,
      locationId: p.locationId, locationName, total: 0, instructions: p.instructions, photoPath: p.photoPath ?? null, photoCredit: p.photoCredit ?? null, parts: [],
      ...(p.defrost ? { grabNote: p.grabNote ?? null, fallbackNote: p.fallbackNote ?? null, putNote: p.putNote ?? null } : {}),
      collectNote: null as string | null, collectReminder: p.collectReminder ?? null,
    };
    // Where to reach: the first row that says (rows for the same product and storeroom are kept in one place).
    line.collectNote = line.collectNote ?? p.collectNote ?? null;
    line.total = round2(line.total + need);
    line.parts.push({ placementId: p.placementId, areaName: p.areaName, need, ...(p.side ? { side: p.side } : {}) });
    map.set(key, line);
  }
  // Defrost short upstairs + the same product going back into a freezer, from the same storeroom: one line
  // ("4 tubs: 2 to defrost · 2 back into Freezer 1"), defrost first so it's collected first.
  for (const [key, l] of [...map]) {
    if (!key.startsWith('rest:')) continue;
    const p = placements.find((x) => x.placementId === l.parts[0].placementId);
    const other = p ? map.get(`${p.productId}|${l.locationId ?? ''}|${l.unitPlural}`) : undefined;
    if (!p || !other || other.kind !== 'qty') continue;
    map.set(`${p.productId}|${l.locationId ?? ''}|${l.unitPlural}`, {
      ...other, total: round2(l.total + other.total), grabNote: l.grabNote, fallbackNote: null, putNote: l.putNote,
      parts: [{ ...l.parts[0], label: `to defrost${l.putNote ? ` → ${l.putNote}` : ''}` }, ...other.parts.map((x) => ({ ...x, label: `back into ${x.areaName.replace(/ · Check remaining spare stock$/i, ' spare stock')}` }))],
    });
    map.delete(key);
  }
  return [...map.values()];
}

/**
 * What to take down for the run (e.g. "Take tubs and boxes for the burger patties"): one per reminder, for
 * products still to collect, in the order of the list. Nothing to collect for a product (e.g. Freezer 1 had
 * enough patties), or already collected: no reminder.
 */
export function collectReminders(lines: CollectionLine[], items: Map<string, ItemState>): { text: string; products: string[] }[] {
  const out = new Map<string, { text: string; products: string[] }>();
  for (const l of lines) {
    const text = l.collectReminder?.trim();
    if (!text || l.kind !== 'qty' || lineState(l, items) === 'done') continue;
    const k = text.toLowerCase();
    const r = out.get(k) ?? { text, products: [] };
    if (!r.products.includes(l.productName)) r.products.push(l.productName);
    out.set(k, r);
  }
  return [...out.values()];
}

/** A storeroom's lines in groups, for reading and picking: by product type, or by where they're going. */
export interface LineGroup { key: string; label: string; lines: CollectionLine[]; areaName?: string }

/**
 * Inside one storeroom: 'type' groups by product type (e.g. Beer, cider & hard soda · Wine · Spirits), in the
 * department's category order; 'area' groups by where each line goes (the screen of its first part: To defrost,
 * Freezer 1, Freezer 2…), in walk order. Lines keep their order inside a group. Untyped lines come last ("Other").
 */
export function lineGroups(lines: CollectionLine[], view: DepartmentView, by: 'type' | 'area'): LineGroup[] {
  const screens = new Map(view.areas.map((a, i) => [a.area.id, { i, a }]));
  const groups = new Map<string, LineGroup & { order: number }>();
  for (const l of lines) {
    const p = view.byId.get(l.parts[0]?.placementId ?? '');
    let key: string, label: string, order: number, areaName: string | undefined;
    if (by === 'type') {
      label = p?.typeGroup ?? 'Other'; key = label.toLowerCase(); order = p?.typeGroup ? p.typeOrder ?? 1e9 : 2e9;
    } else {
      const s = p ? screens.get(p.screenAreaId) : undefined;
      key = s?.a.area.id ?? ''; order = s ? s.i : 2e9; areaName = s?.a.area.name;
      // A screen of defrost rows (e.g. Defrost): "To defrost"; otherwise where it goes ("For Freezer 1").
      label = !s ? 'Other' : s.a.placements.length && s.a.placements.every((x) => x.defrost) ? 'To defrost' : `For ${s.a.area.name}`;
    }
    const g = groups.get(key) ?? { key, label, order, lines: [], ...(areaName ? { areaName } : {}) };
    g.lines.push(l);
    groups.set(key, g);
  }
  const sorted = [...groups.values()].sort((a, b) => a.order - b.order);
  // By type: each category together inside its group (e.g. the rums, then the gins), otherwise as listed.
  if (by === 'type') {
    const rank = (l: CollectionLine) => view.byId.get(l.parts[0]?.placementId ?? '')?.categoryOrder ?? 1e9;
    for (const g of sorted) g.lines = g.lines.map((l, i) => ({ l, i })).sort((a, b) => rank(a.l) - rank(b.l) || a.i - b.i).map((x) => x.l);
  }
  return sorted.map((g): LineGroup => ({ key: g.key, label: g.label, lines: g.lines, ...(g.areaName ? { areaName: g.areaName } : {}) }));
}

/**
 * Refill tasks to remind staff about on a screen (e.g. Coffee cupboard: "Refill the malt powder container"): those
 * ticked "Needs refill" elsewhere whose stock is on this screen (the area or one of its sections), with whether
 * they're done.
 */
export function areaReminders(view: DepartmentView, screenAreaId: string, items: Map<string, ItemState>): { p: PlacementView; done: boolean }[] {
  const screen = view.areas.find((a) => a.area.id === screenAreaId);
  if (!screen) return [];
  const here = new Set([screen.area.id, ...screen.sections.map((s) => s.area.id)]);
  return view.placements
    .filter((p) => p.remindAreaId && here.has(p.remindAreaId) && (items.get(p.placementId) ?? EMPTY_ITEM).routineChoice === 'needed')
    .map((p) => ({ p, done: (items.get(p.placementId) ?? EMPTY_ITEM).collectedMode === 'all' }));
}

/** Lines grouped by storeroom, storerooms in the admin's order. */
export function groupByStoreroom(lines: CollectionLine[], locationOrder: Map<string, number>) {
  const groups = new Map<string, { name: string; order: number; lines: CollectionLine[] }>();
  for (const l of lines) {
    const k = l.locationId ?? '';
    const g = groups.get(k) ?? { name: l.locationName, order: l.locationId ? locationOrder.get(l.locationId) ?? 1e9 : 2e9, lines: [] };
    g.lines.push(l);
    groups.set(k, g);
  }
  return [...groups.values()].sort((a, b) => a.order - b.order);
}

/** How much of a line has been collected (all parts added up). */
export function lineGot(line: CollectionLine, items: Map<string, ItemState>): number {
  if (line.kind === 'task') return 0;
  return round2(line.parts.reduce((sum, part) => {
    const i = items.get(part.placementId) ?? EMPTY_ITEM;
    if (i.collectedMode === 'all') return sum + part.need;
    if (i.collectedMode === 'partial') return sum + Math.min(i.collectedQty ?? 0, part.need);
    return sum;
  }, 0));
}

export function lineInfo(line: CollectionLine, items: Map<string, ItemState>) {
  const first = items.get(line.parts[0].placementId) ?? EMPTY_ITEM;
  const modes = line.parts.map((p) => (items.get(p.placementId) ?? EMPTY_ITEM).collectedMode);
  return { reason: first.shortfallReason, flagged: first.flagged, noneOnDisplay: !!first.noneOnDisplay, anyPartial: modes.includes('partial'), allAll: modes.every((m) => m === 'all') };
}

/** todo = not touched · done = all collected · part = fewer, no reason yet · short = fewer, reason given. */
export function lineState(line: CollectionLine, items: Map<string, ItemState>): LineState {
  const info = lineInfo(line, items);
  if (info.allAll) return 'done';
  if (!info.anyPartial) return 'todo';
  if (line.kind === 'qty' && lineGot(line, items) >= line.total) return 'done';
  return info.reason ? 'short' : 'part';
}

/** Changes to record "got all" on every part of a line. */
export function gotAllUpdates(line: CollectionLine): { placementId: string; fields: Partial<ItemState> }[] {
  return line.parts.map((p) => ({
    placementId: p.placementId,
    fields: { collectedMode: 'all', collectedQty: line.kind === 'task' ? null : p.need, shortfallReason: null, flagged: false, noneOnDisplay: false },
  }));
}

/**
 * Changes to record "got fewer": the collected amount is shared out across the
 * line's areas in list order, so each area knows how much it actually received.
 */
export function gotFewerUpdates(line: CollectionLine, got: number, reason: ShortReason | null, flagged: boolean, noneOnDisplay = false) {
  let left = Math.max(0, Math.min(got, line.total));
  // "None on display" only means something when nothing was collected.
  const none = noneOnDisplay && left === 0;
  return line.parts.map((p) => {
    const share = round2(Math.min(left, p.need));
    left = round2(left - share);
    return { placementId: p.placementId, fields: { collectedMode: 'partial' as const, collectedQty: share, shortfallReason: reason, flagged, noneOnDisplay: none } };
  });
}

/**
 * Got fewer on a line split between sides of a stand: staff choose how many go to each side (e.g. 4 collected of
 * 5: Side A 3, Side B 1). Each share is capped at what that side asked for.
 */
export function gotFewerSplitUpdates(line: CollectionLine, shares: Map<string, number>, reason: ShortReason | null, flagged: boolean, noneOnDisplay = false) {
  const total = line.parts.reduce((s, p) => s + Math.min(Math.max(0, shares.get(p.placementId) ?? 0), p.need), 0);
  const none = noneOnDisplay && total === 0;
  return line.parts.map((p) => ({
    placementId: p.placementId,
    fields: { collectedMode: 'partial' as const, collectedQty: round2(Math.min(Math.max(0, shares.get(p.placementId) ?? 0), p.need)), shortfallReason: reason, flagged, noneOnDisplay: none },
  }));
}

/** A line split between sides of a stand (two or more sides), or null. */
export const isSideLine = (line: CollectionLine) => line.kind === 'qty' && line.parts.length > 0 && line.parts.every((p) => p.side);

/** Each side's share of a line: what it asked for, and what was collected for it (null = not collected yet). */
export function sideShares(line: CollectionLine, items: Map<string, ItemState>) {
  return line.parts.map((p) => {
    const i = items.get(p.placementId) ?? EMPTY_ITEM;
    const got = i.collectedMode === 'all' ? p.need : i.collectedMode === 'partial' ? Math.min(i.collectedQty ?? 0, p.need) : null;
    return { placementId: p.placementId, side: p.side ?? p.areaName, requested: p.need, collected: got };
  });
}

/**
 * Fill the stand: for each side, the products to put out there, in list order. The amount is what was collected
 * for that side, or what it asked for while it's still to collect (a reference, nothing to tick).
 */
export function sideFillLists(lines: CollectionLine[], items: Map<string, ItemState>) {
  const out = new Map<string, { productName: string; qty: number; requested: number; collected: number | null; unitSingular: string; unitPlural: string }[]>();
  for (const l of lines) {
    if (l.kind !== 'qty') continue;
    for (const s of sideShares(l, items)) {
      if (!l.parts.find((p) => p.placementId === s.placementId)?.side) continue;
      const qty = s.collected ?? s.requested;
      if (s.requested <= 0) continue;
      out.set(s.side, [...(out.get(s.side) ?? []), { productName: l.productName, qty, requested: s.requested, collected: s.collected, unitSingular: l.unitSingular, unitPlural: l.unitPlural }]);
    }
  }
  return [...out.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([side, list]) => ({ side, list }));
}

/**
 * How a confirmed storeroom shortage reads. Usually none collected = Out of stock. With the
 * "None on display" rule (Candy Bar) anything short is Low stock, even at zero, until staff
 * say there's none left on display.
 */
export function shortStatus(got: number, noneOnDisplay: boolean, displayRule: boolean): 'out' | 'low' {
  if (displayRule) return got === 0 && noneOnDisplay ? 'out' : 'low';
  return got === 0 ? 'out' : 'low';
}

export function clearCollectedUpdates(line: CollectionLine) {
  return line.parts.map((p) => ({
    placementId: p.placementId,
    fields: { collectedMode: null, collectedQty: null, shortfallReason: null, flagged: false, noneOnDisplay: false } as Partial<ItemState>,
  }));
}

// ---------------------------------------------------------------------------
// Finishing
// ---------------------------------------------------------------------------
export interface Exception { kind: 'area' | 'unchecked' | 'collect'; status: AreaStatus | 'warn'; text: string; detail: string; areaId?: string }

/**
 * Everything that stops a clean "Finish restock". A confirmed storeroom
 * shortage is NOT an exception: it's a recorded outcome managers act on.
 */
export function exceptions(args: {
  kind: SessionKind;
  view: DepartmentView;
  placements: PlacementView[];          // what this session covers (all, or the quick list)
  recordedAreas: Map<string, AreaStatus>;
  items: Map<string, ItemState>;
}): Exception[] {
  const { kind, view, placements, recordedAreas, items } = args;
  const out: Exception[] = [];
  if (asFull(kind)) {
    for (const { area, placements: ps } of view.areas) {
      const st = areaStatus(recordedAreas.get(area.id), ps, items);
      const req = ps.filter(isRequired);
      const done = req.filter((p) => isChecked(p, items.get(p.placementId) ?? EMPTY_ITEM)).length;
      if (st === 'skipped') out.push({ kind: 'area', status: st, text: `${area.name} skipped`, detail: '', areaId: area.id });
      else if (st !== 'complete' && done < req.length) out.push({ kind: 'area', status: st, text: `${area.name}: ${req.length - done} target count${req.length - done === 1 ? '' : 's'} missing`, detail: `${done} of ${req.length} counted`, areaId: area.id });
    }
  } else {
    const un = placements.filter((p) => isRequired(p) && !isChecked(p, items.get(p.placementId) ?? EMPTY_ITEM));
    if (un.length) out.push({ kind: 'unchecked', status: 'not_started', text: `${un.length} product${un.length === 1 ? '' : 's'} without a number`, detail: un.map((p) => p.productName).join(', ') });
  }
  const covered = activePlacements(kind, placements, recordedAreas);
  const clashes = covered.filter((p) => items.get(p.placementId)?.conflict);
  if (clashes.length) out.push({ kind: 'unchecked', status: 'not_started', text: `${clashes.length} product${clashes.length === 1 ? ' needs' : 's need'} a decision`, detail: `Two different counts: ${clashes.map((p) => p.productName).join(', ')}`, areaId: clashes[0].areaId });
  // Outstanding = nobody has recorded what happened yet. A confirmed result (all, fewer with
  // "not enough in storeroom", or a reason such as "couldn't access stock") is resolved.
  const outstanding = collectionLines(collectPlacements(kind, placements, recordedAreas), items).filter((l) => {
    const st = lineState(l, items);
    return st === 'todo' || st === 'part';
  });
  if (outstanding.length) {
    out.push({ kind: 'collect', status: 'warn', text: `${outstanding.length} item${outstanding.length === 1 ? '' : 's'} not fully collected`, detail: outstanding.map((l) => l.productName).join(', ') });
  }
  return out;
}

/** Placements that still count: skipped areas are left out of collecting. */
export function activePlacements(kind: SessionKind, placements: PlacementView[], recordedAreas: Map<string, AreaStatus>) {
  // Skipping an area also skips its sections (they're on the same screen).
  return asFull(kind) ? placements.filter((p) => recordedAreas.get(p.screenAreaId ?? p.areaId) !== 'skipped') : placements;
}

// ---------------------------------------------------------------------------
// Refill FOH (Gold Class Bar): grab from upstairs first, then replace it from downstairs
// ---------------------------------------------------------------------------
/** This restock uses the Refill FOH flow: Check FOH → Refill FOH → Check BOH → Collect → Finish. */
export const usesRefill = (kind: SessionKind, view: DepartmentView) => kind === 'full' && view.bohScreenIds.size > 0;

/**
 * Grabbed upstairs for front of house (Refill FOH), or pulled from a freezer on the Defrost screen:
 * on that list, not the downstairs list (full restocks only).
 */
export const isPickup = (kind: SessionKind, p: PlacementView) => kind === 'full' && !!p.pickupAreaId;

/** Refills answered "Needs stock": still to do (e.g. once the stock is up from downstairs). Never a shortage by itself. */
/**
 * A working drawer's stock row: the same product checked further down the same screen (e.g. Freezer 2's
 * "Check remaining spare stock" under its drawers). Its amount is entered there, once.
 */
export function drawerStockRow(drawer: PlacementView, placements: PlacementView[]): PlacementView | undefined {
  if (!drawer.refillSource) return undefined;
  return placements.find((x) => x.productId === drawer.productId && x.screenAreaId === drawer.screenAreaId && !x.refillSource && x.placementId !== drawer.placementId);
}

/** Stock rows whose drawer is still short ("Need stock"): highlighted with "Drawer short". Placement ids. */
export function drawerShortRows(placements: PlacementView[], items: Map<string, ItemState>): Set<string> {
  const out = new Set<string>();
  for (const d of placements) {
    if (!d.refillSource || items.get(d.placementId)?.refillStatus !== 'needs_stock') continue;
    const row = drawerStockRow(d, placements);
    if (row) out.add(row.placementId);
  }
  return out;
}

export function pendingRefills(kind: SessionKind, placements: PlacementView[], recordedAreas: Map<string, AreaStatus>, items: Map<string, ItemState>) {
  return activePlacements(kind, placements, recordedAreas).filter((p) => p.refillSource && items.get(p.placementId)?.refillStatus === 'needs_stock');
}

/** Made or portioned in morning prep (e.g. cut carrot, vodka sauce): shown for the morning team, never collected. */
export const isPrepMade = (p: PlacementView) => !!p.prepTaskId;

/**
 * What the downstairs collection list covers: skipped areas, upstairs pickups and prep-made stock left out.
 * A defrost pull stays in, marked: only what upstairs didn't have ("Not enough upstairs") is collected.
 */
export function collectPlacements(kind: SessionKind, placements: PlacementView[], recordedAreas: Map<string, AreaStatus>): PlacementView[] {
  return activePlacements(kind, placements, recordedAreas).flatMap((p) => (isPickup(kind, p) ? (p.defrost ? [{ ...p, pullRemainder: true }] : []) : isPrepMade(p) || p.remindAreaId ? [] : [p]));
}

/** Defrost pull state: todo (not pulled yet) · pulled (all of it) · short (not enough upstairs: the rest is on the collection list). */
export function pullState(p: PlacementView, i: ItemState): { need: number; pulled: number | null; rest: number; state: 'todo' | 'pulled' | 'short' } {
  const need = needOf(p, i) ?? 0;
  const pulled = i.upstairsQty ?? null;
  if (pulled === null) return { need, pulled, rest: need, state: 'todo' };
  const rest = Math.max(0, round2(need - pulled));
  return { need, pulled, rest, state: rest > 0 ? 'short' : 'pulled' };
}

/** "Walk in freezer(Downstairs)" → "Downstairs walk-in freezer"; other names unchanged. */
export function storeLabel(name: string | null | undefined): string {
  if (!name) return 'No storeroom set';
  const m = name.match(/^(.*?)\s*\(\s*(.+?)\s*\)$/);
  const s = m ? `${m[2]} ${m[1].charAt(0).toLowerCase()}${m[1].slice(1)}` : name;
  return s.replace(/\bwalk in\b/i, 'walk-in');
}

/** Where a defrost item is grabbed: its freezer spot ("Freezer 1 · Lower left") or its storeroom. */
export function defrostSource(p: PlacementView): string {
  if (p.pickupAreaName) {
    const [freezer, spot] = p.pickupAreaName.split(' · ');
    return spot && !/^(Check|Refill) /.test(spot) ? `${freezer} · ${spot}` : freezer;
  }
  return storeLabel(p.locationName);
}

/**
 * What tonight's stock check says about each morning prep task:
 *   need     staff entered how much needs preparing on a prep-made row ("2 tubs for morning prep"):
 *            the task is added with that amount;
 *   context  shown beside the task only: stock on hand (a count) or what was pulled for defrost.
 */
export interface PrepHint { kind: 'need' | 'context'; text: string; productName: string }
export function prepFromStock(kind: SessionKind, placements: PlacementView[], recordedAreas: Map<string, AreaStatus>, items: Map<string, ItemState>) {
  const out = new Map<string, PrepHint[]>();
  const add = (id: string, h: PrepHint) => out.set(id, [...(out.get(id) ?? []), h]);
  for (const p of activePlacements(kind, placements, recordedAreas)) {
    if (!p.prepTaskId) continue;
    const i = items.get(p.placementId) ?? EMPTY_ITEM;
    const q = (n: number) => formatQty(n, p.unitSingular, p.unitPlural);
    if (p.method === 'par') { if (i.currentQty !== null) add(p.prepTaskId, { kind: 'context', text: `${q(i.currentQty)} on hand`, productName: p.productName }); continue; }
    const need = needOf(p, i) ?? 0;
    if (need <= 0) continue;
    add(p.prepTaskId, p.defrost ? { kind: 'context', text: `${q(need)} pulled for defrost`, productName: p.productName } : { kind: 'need', text: q(need), productName: p.productName });
  }
  return out;
}

/** The amount to prepare for a task, from what staff entered for it (null = nothing entered). */
export function prepNeedText(hints: PrepHint[] | undefined): string | null {
  const need = (hints ?? []).filter((h) => h.kind === 'need');
  if (!need.length) return null;
  return need.length === 1 ? need[0].text : need.map((h) => `${h.text} ${h.productName.toLowerCase()}`).join(', ');
}

/** The areas (screens) for one part of the flow: front of house first, then upstairs back of house. */
export function phaseAreas(view: DepartmentView, phase: 'foh' | 'boh' | 'all') {
  if (phase === 'all' || !view.bohScreenIds.size) return view.areas;
  return view.areas.filter((a) => view.bohScreenIds.has(a.area.id) === (phase === 'boh'));
}

/** The Refill FOH list: what to grab from each upstairs spot, one line per product per spot. */
export function refillLines(kind: SessionKind, placements: PlacementView[], recordedAreas: Map<string, AreaStatus>, items: Map<string, ItemState>) {
  const picks = activePlacements(kind, placements, recordedAreas).filter((p) => isPickup(kind, p))
    .map((p) => ({ ...p, locationId: p.pickupAreaId!, locationName: p.pickupAreaName ?? 'Upstairs' }));
  return collectionLines(picks, items);
}

export interface Suggestion {
  /** short: not enough here for that bar spot, so this is what it still needs (from downstairs, via here). */
  qty: number; from: { areaName: string; need: number; short?: boolean }[];
  /** Defrost rows: worked out from tomorrow's admits and what's already ready. */
  defrost?: DefrostSuggestion;
}

/**
 * What staff actually grabbed upstairs for FOH, suggested for the same product in the spot it came
 * from (e.g. 1 Shiraz grabbed from the Wine cupboard → 1 Shiraz suggested for the Wine cupboard).
 * Based on what was collected on "Collect upstairs" (all of it, or the amount under Got fewer):
 * nothing grabbed (or not ticked yet) suggests nothing. Only for pickups marked "suggest" (wine,
 * spirits, small sparkling water), never for beers taken as single bottles out of packs.
 */
export function suggestions(kind: SessionKind, view: DepartmentView, items: Map<string, ItemState>, recordedAreas: Map<string, AreaStatus>, admits: number | null = null): Map<string, Suggestion> {
  const out = new Map<string, Suggestion>();
  // Defrost rows: from tomorrow's admits and what staff counted as already ready (0 = nothing to pull).
  if (admits !== null) {
    for (const p of activePlacements(kind, view.placements, recordedAreas)) {
      if (!p.defrost) continue;
      const d = defrostSuggestion(p, admits, (items.get(p.placementId) ?? EMPTY_ITEM).currentQty);
      if (d) out.set(p.placementId, { qty: d.qty, from: [], defrost: d });
    }
  }
  if (kind !== 'full') return out;
  const picks = activePlacements(kind, view.placements, recordedAreas).filter((p) => p.pickupSuggest && p.pickupAreaId);
  for (const p of picks) {
    const raw = items.get(p.placementId) ?? EMPTY_ITEM;
    // A defrost amount suggested from admits counts as entered (until staff change it).
    const ds = out.get(p.placementId);
    const i = raw.requestedQty === null && ds?.defrost ? { ...raw, requestedQty: ds.qty } : raw;
    const want = needOf(p, i) ?? 0;
    // Defrost: everything set to defrost goes back into its freezer from downstairs, as soon as it's set
    // (whether it was there or not: none upstairs = 2 to defrost + 2 back into the freezer).
    // Bar: what was grabbed here is replaced. Not enough here (e.g. the last bottle taken for the back bench):
    // what the bar still needs comes up from downstairs instead (3 needed, 1 grabbed: 2 more).
    const grabbed = i.collectedMode === 'partial' ? Math.min(want, i.collectedQty ?? 0) : 0;
    const short = !p.defrost && i.collectedMode === 'partial' && grabbed < want;
    const need = p.defrost ? want
      : i.collectedMode === 'all' ? want : short ? round2(want - grabbed) : 0;
    if (need <= 0) continue;
    // The same product in the pickup spot, counted in the same unit and entered by staff.
    const t = view.placements.find((x) => x.areaId === p.pickupAreaId && x.productId === p.productId && x.method === 'manual' && x.unitPlural === p.unitPlural);
    if (!t) continue;
    const s = out.get(t.placementId) ?? { qty: 0, from: [] };
    s.qty = round2(s.qty + need);
    s.from.push({ areaName: p.areaName, need, ...(short ? { short: true } : {}) });
    out.set(t.placementId, s);
  }
  return out;
}

/**
 * The items as they count: a suggestion stands until staff change it. Whatever they leave is
 * final (change 1 to 3 → 3 in total; remove it → 0). Nothing is saved until they touch it.
 */
export function withSuggestions(kind: SessionKind, view: DepartmentView, items: Map<string, ItemState>, recordedAreas: Map<string, AreaStatus>, admits: number | null = null): Map<string, ItemState> {
  const sug = suggestions(kind, view, items, recordedAreas, admits);
  if (!sug.size) return items;
  const out = new Map(items);
  for (const [id, s] of sug) {
    const i = items.get(id) ?? EMPTY_ITEM;
    if (i.requestedQty === null && !i.conflict) out.set(id, { ...i, requestedQty: s.qty });
  }
  return out;
}

// ---------------------------------------------------------------------------
// Stock after the restock: what we're now low on or out of
// ---------------------------------------------------------------------------
export type StockStatus = 'out' | 'low' | 'unconfirmed' | 'not_topped_up';

/**
 * Gold Class Bar: what the checks say about a product upstairs (the bar and the upstairs stops).
 *   stock    usable stock confirmed: a checked spot needed none, has a count on the shelf, or stock was grabbed for the bar
 *   empty    every spot it was added at was ticked "None left here" (and nothing was grabbed for the bar)
 *   unknown  otherwise: an unticked box only means staff didn't report that spot empty
 */
export type UpstairsCheck = 'stock' | 'empty' | 'unknown';

export function upstairsCheck(kind: SessionKind, placements: PlacementView[], recordedAreas: Map<string, AreaStatus>, items: Map<string, ItemState>): Map<string, UpstairsCheck> {
  return new Map([...upstairsDetail(kind, placements, recordedAreas, items)].map(([id, d]) => [id, d.check]));
}

/**
 * Gold Class Bar: per product, what the checks say (stock / empty / unknown) and where usable stock was confirmed:
 * 'bar' (e.g. the last bottle grabbed for the back bench, or "Some left" at a bar spot), 'upstairs' (e.g. an open jar
 * in the walk-in fridge), or null (only implied, e.g. a checked spot that needed nothing). `boh`: the upstairs screens.
 */
export function upstairsDetail(kind: SessionKind, placements: PlacementView[], recordedAreas: Map<string, AreaStatus>, items: Map<string, ItemState>, boh?: Set<string>) {
  type Seen = { v: UpstairsCheck; sure: boolean; bar: boolean };
  const seen = new Map<string, Seen[]>();
  for (const p of placements) {
    if (p.method === 'routine' || p.defrost || p.refillSource || p.linkedPlacementId) continue;
    const i = items.get(p.placementId) ?? EMPTY_ITEM;
    const area = recordedAreas.get(p.screenAreaId ?? p.areaId);
    const need = needOf(p, i);
    const bar = boh ? !boh.has(p.screenAreaId) : false;
    const said = i.leftHere ?? (i.noneLeftHere ? 'none' : null);
    let v: UpstairsCheck, sure = false;
    if (asFull(kind) && area === 'skipped') v = 'unknown';
    // Grabbed for the bar: that stock is at the bar now (e.g. the last bottle from the cupboard).
    else if (isPickup(kind, p) && (i.collectedMode === 'all' ? (need ?? 0) > 0 : i.collectedMode === 'partial' && (i.collectedQty ?? 0) > 0)) { v = 'stock'; sure = true; }
    else if (p.method === 'par' && i.currentQty !== null) { v = i.currentQty > 0 ? 'stock' : 'empty'; sure = i.currentQty > 0; }
    // A top-up entered there: "Some left" (an open bottle or jar counts) or "None left"; not said = unknown.
    else if (need !== null && need > 0) { v = said === 'some' ? 'stock' : said === 'none' ? 'empty' : 'unknown'; sure = said === 'some'; }
    // Checked and nothing needed (0, or left blank in a checked area): there's stock there.
    else if (need === 0 || (need === null && (!asFull(kind) || area === 'complete'))) v = 'stock';
    else v = 'unknown';
    seen.set(p.productId, [...(seen.get(p.productId) ?? []), { v, sure, bar }]);
  }
  const out = new Map<string, { check: UpstairsCheck; where: 'bar' | 'upstairs' | null }>();
  for (const [id, vs] of seen) {
    const check: UpstairsCheck = vs.some((x) => x.v === 'stock') ? 'stock' : vs.every((x) => x.v === 'empty') ? 'empty' : 'unknown';
    const sure = vs.filter((x) => x.v === 'stock' && x.sure);
    const where = !boh ? null : sure.some((x) => x.bar) ? 'bar' : sure.length ? 'upstairs' : null;
    out.set(id, { check, where });
  }
  return out;
}

/**
 * Gold Class Bar status of a confirmed shortfall (not enough downstairs): collected some, or usable stock
 * upstairs = Low stock · Still available; every spot empty and none collected = Out of stock; otherwise
 * Top-up incomplete (upstairs unconfirmed). Staff can change it on Finish (only when none was collected).
 */
export function upstairsStatus(got: number, check: UpstairsCheck, override: ItemState['statusOverride'] = null): 'out' | 'low' | 'unconfirmed' {
  if (got > 0) return 'low';
  if (override) return override;
  return check === 'stock' ? 'low' : check === 'empty' ? 'out' : 'unconfirmed';
}

/**
 * Has anyone actually done anything in a restock yet? Opening a full restock (or tapping Start) isn't enough: it only
 * counts as started once something is entered (an amount, a count, a tick, a refill, a collection) or an area is
 * marked done or skipped. Until then home and the department page still say "Not started".
 */
export function restockStarted(items: Iterable<Partial<ItemState>>, areaStatuses: Iterable<string | null | undefined> = []): boolean {
  for (const a of areaStatuses) if (a === 'complete' || a === 'skipped') return true;
  for (const i of items) {
    if (i.requestedQty != null || i.currentQty != null || i.routineChoice != null || i.collectedMode != null || i.refillStatus != null
      || i.upstairsQty != null || i.leftHere != null || i.statusOverride != null || i.noneLeftHere || i.noneOnDisplay) return true;
  }
  return false;
}

export interface StockOutcome {
  productName: string; unitSingular: string; unitPlural: string;
  status: StockStatus;
  /** How much was needed, collected, and is still missing. */
  needed: number; got: number; short: number;
  /** For target-level products: what's now on the shelf vs the target (all areas added up). */
  onShelf: number | null; target: number | null;
  reason: ShortReason | null; flagged: boolean;
  /** Menu items to mark as sold out (from the product's settings). */
  affects: string[];
  /** Candy Bar: staff said none is left on display. */
  noneOnDisplay?: boolean;
  /** Gold Class Bar: what the checks said upstairs, whether staff changed the status on Finish, and the line's placements. */
  upstairs?: UpstairsCheck;
  /** Low stock: where it's still available to serve ("at the bar" or "upstairs"). */
  availableAt?: 'bar' | 'upstairs';
  auto?: 'out' | 'low' | 'unconfirmed';
  overridden?: boolean;
  placementIds?: string[];
  /** A stand filled side by side (Candy Bar confection stand): what each side is still short. */
  sides?: { side: string; short: number }[];
}

/**
 * One entry per product that is still below target after collecting:
 *   out           the storeroom had none (confirmed),
 *   low           the storeroom only had some (confirmed),
 *   not_topped_up not collected for another reason (time, access, not done).
 * Worst first: out, then low, then not topped up.
 */
export function stockOutcomes(lines: CollectionLine[], items: Map<string, ItemState>, byId: Map<string, PlacementView>, displayRule = false,
  /** Gold Class Bar: the upstairs checks per product (see upstairsCheck), and where stock was confirmed (upstairsDetail). */
  upstairs?: Map<string, UpstairsCheck>, where?: Map<string, 'bar' | 'upstairs' | null>): StockOutcome[] {
  const out: StockOutcome[] = [];
  for (const l of lines) {
    if (l.kind !== 'qty') continue;
    const st = lineState(l, items);
    if (st === 'done') continue;
    const info = lineInfo(l, items), got = lineGot(l, items), short = round2(l.total - got);
    let onShelf: number | null = 0, target: number | null = 0;
    for (const part of l.parts) {
      const p = byId.get(part.placementId), i = items.get(part.placementId) ?? EMPTY_ITEM;
      if (!p || p.method !== 'par' || p.par === null || i.currentQty === null) { onShelf = null; target = null; break; }
      const collected = i.collectedMode === 'all' ? part.need : i.collectedMode === 'partial' ? Math.min(i.collectedQty ?? 0, part.need) : 0;
      onShelf = round2(onShelf! + i.currentQty + collected);
      target = round2(target! + p.par);
    }
    const confirmed = info.reason === 'insufficient';
    const first = byId.get(l.parts[0].placementId);
    const bar = upstairs && confirmed ? (() => {
      const check = upstairs.get(first?.productId ?? '') ?? 'unknown';
      const override = (items.get(l.parts[0].placementId) ?? EMPTY_ITEM).statusOverride ?? null;
      const auto = upstairsStatus(got, check), status = upstairsStatus(got, check, override);
      return { upstairs: check, auto, status, overridden: status !== auto, placementIds: l.parts.map((p) => p.placementId) };
    })() : null;
    // Filled side by side: the shortfall of each side (e.g. 8 of 10 collected, 6 on Side A → Side A still needs 2).
    const sides = isSideLine(l) && l.parts.length > 1
      ? sideShares(l, items).map((s) => ({ side: s.side, short: round2(Math.max(0, s.requested - (s.collected ?? 0))) })).filter((s) => s.short > 0) : [];
    out.push({
      ...(sides.length ? { sides } : {}),
      productName: l.productName, unitSingular: l.unitSingular, unitPlural: l.unitPlural,
      status: bar ? bar.status : confirmed ? shortStatus(got, info.noneOnDisplay, displayRule) : 'not_topped_up',
      noneOnDisplay: confirmed && got === 0 && info.noneOnDisplay,
      needed: l.total, got, short, onShelf, target, reason: info.reason, flagged: info.flagged,
      affects: first?.affects ?? [],
      ...(bar ? { upstairs: bar.upstairs, auto: bar.auto, overridden: bar.overridden, placementIds: bar.placementIds,
        ...(bar.status === 'low' ? { availableAt: (where?.get(first?.productId ?? '') ?? 'upstairs') as 'bar' | 'upstairs' } : {}) } : {}),
    });
  }
  const rank: Record<StockStatus, number> = { out: 0, low: 1, unconfirmed: 2, not_topped_up: 3 };
  return out.sort((a, b) => rank[a.status] - rank[b.status] || a.productName.localeCompare(b.productName));
}

/** The stock outcomes of a restock, with the department's rule (Candy Bar "None on display", Gold Class Bar "None left here"). */
export function restockOutcomes(kind: SessionKind, view: DepartmentView, placements: PlacementView[], recordedAreas: Map<string, AreaStatus>, items: Map<string, ItemState>, lines?: CollectionLine[]): StockOutcome[] {
  const ls = lines ?? collectionLines(collectPlacements(kind, placements, recordedAreas), items);
  const detail = view.department.noneLeftCheck ? upstairsDetail(kind, placements, recordedAreas, items, view.department.name === 'Gold Class Bar' ? view.bohScreenIds : undefined) : undefined;
  const up = detail ? new Map([...detail].map(([id, d]) => [id, d.check])) : undefined;
  const where = detail ? new Map([...detail].map(([id, d]) => [id, d.where])) : undefined;
  return stockOutcomes(ls, items, view.byId, !!view.department.noneOnDisplay, up, where);
}

/** A storeroom shortage: out of stock, low, or (Gold Class Bar) top-up incomplete with upstairs unconfirmed. */
export const isShortage = (o: StockOutcome) => o.status === 'out' || o.status === 'low' || o.status === 'unconfirmed';

/**
 * How many stock shortages (out of stock or low) a restock recorded: the same count as
 * "Stock shortages" on its Review screen. Upstairs suggestions count as entered.
 */
export function shortageCount(kind: SessionKind, view: DepartmentView, items: Map<string, ItemState>, recordedAreas: Map<string, AreaStatus>, admits: number | null = null): number {
  const it = withSuggestions(kind, view, items, recordedAreas, admits);
  return restockOutcomes(kind, view, view.placements, recordedAreas, it).filter(isShortage).length;
}

export function outcomeLine(o: StockOutcome): string {
  const q = (n: number) => formatQty(n, o.unitSingular, o.unitPlural);
  if (o.upstairs) {
    // Gold Class Bar wording (same as the Finish screen and the email).
    const what = o.status === 'out' ? 'Out of stock' : o.status === 'low' ? 'Low stock' : 'Top-up incomplete';
    const why = o.status === 'out' ? 'none upstairs or downstairs' : o.status === 'low' ? `still available ${o.availableAt === 'bar' ? 'at the bar' : 'upstairs'}` : 'upstairs stock not confirmed';
    return `${o.productName}: ${what} \u00b7 ${q(o.short)} short (${why})${o.overridden ? ' [changed on Finish]' : ''}`;
  }
  const shelf = o.onShelf !== null && o.target !== null ? ` \u00b7 ${round2(o.onShelf)} of ${round2(o.target)} on the shelf` : '';
  if (o.status === 'out' && o.noneOnDisplay) return `${o.productName}: none on display and none in the storeroom (needed ${q(o.needed)})${shelf}`;
  if (o.status === 'out') return `${o.productName}: none in the storeroom (needed ${q(o.needed)})${shelf}`;
  if (o.status === 'low' && o.got === 0) return `${o.productName}: none collected, short ${q(o.short)}${shelf}`;
  if (o.status === 'low') return `${o.productName}: only ${q(o.got)} in the storeroom, short ${q(o.short)}${shelf}`;
  const why = o.reason === 'time' ? 'interrupted / ran out of time' : o.reason === 'access' ? 'couldn\u2019t access stock' : o.reason === 'other' ? 'other reason' : 'not collected';
  return `${o.productName}: ${q(o.short)} not collected (${why})${shelf}`;
}

/** The plain-text summary staff copy for managers. Leads with what we're low on or out of. */
export function summaryText(args: {
  departmentName: string; kind: SessionKind; finishedLabel: string | null; exceptionReason: string | null;
  people: string[]; view: DepartmentView; placements: PlacementView[]; recordedAreas: Map<string, AreaStatus>;
  /** The name confirmed on the Finish screen. */
  completedBy?: string | null;
  skipReasons: Map<string, string>; items: Map<string, ItemState>; dateLabel: string;
}): string {
  const { view, items, recordedAreas } = args;
  const L: string[] = [];
  L.push(`VILLAGE RESTOCK: ${args.departmentName}`);
  L.push(`${args.kind === 'full' ? 'Full restock' : args.kind === 'area' ? `${view.areas[0]?.area.name ?? 'Area'} restock` : 'Stock top-up'} \u00b7 ${args.finishedLabel ? `finished ${args.finishedLabel}` : 'not finished'} \u00b7 ${args.dateLabel}${args.people.length ? ` \u00b7 ${args.people.join(', ')}` : ''}`);
  L.push(`Status: ${!args.finishedLabel ? 'In progress' : args.exceptionReason ? `Finished with exceptions (${args.exceptionReason})` : 'Complete'}`);
  if (args.completedBy) L.push(`Completed by: ${args.completedBy}`);

  const lines = collectionLines(collectPlacements(args.kind, args.placements, recordedAreas), items);
  const outcomes = restockOutcomes(args.kind, view, args.placements, recordedAreas, items, lines);
  const group = (st: StockStatus, title: string) => {
    const g = outcomes.filter((o) => o.status === st);
    if (g.length) {
      L.push(''); L.push(`${title} (${g.length})`);
      for (const o of g) {
        L.push(`- ${outcomeLine(o)}${o.flagged ? ' [flagged]' : ''}`);
        if (o.affects.length && st === 'out') L.push(`    Set as sold out: ${o.affects.join(', ')}`);
      }
    }
  };
  if (!outcomes.length) { L.push(''); L.push('Nothing low or out of stock. Everything collected is back to target.'); }
  group('out', 'OUT OF STOCK');
  group('low', view.department.noneLeftCheck ? 'LOW STOCK \u00b7 STILL AVAILABLE' : view.department.noneOnDisplay ? 'LOW STOCK' : 'RUNNING LOW');
  group('unconfirmed', 'TOP-UP INCOMPLETE (upstairs stock not confirmed)');
  group('not_topped_up', 'COLLECTION INCOMPLETE (not a storeroom shortage)');

  const flaggedDone = lines.filter((l) => lineInfo(l, items).flagged && lineState(l, items) === 'done').map((l) => l.productName);
  if (flaggedDone.length) { L.push(''); L.push(`FLAGGED FOR MANAGER: ${flaggedDone.join(', ')}`); }

  // Only missing target counts: a blank "staff enter" product simply didn't need anything.
  const notChecked: string[] = [];
  if (asFull(args.kind)) {
    for (const { area, placements } of view.areas) {
      const st = areaStatus(recordedAreas.get(area.id), placements, items);
      if (st === 'skipped') notChecked.push(`${area.name} skipped (${args.skipReasons.get(area.id) || 'no reason'})`);
      else if (st !== 'complete') {
        const un = placements.filter((p) => isRequired(p) && !isChecked(p, items.get(p.placementId) ?? EMPTY_ITEM)).map((p) => p.productName);
        if (un.length) notChecked.push(`${area.name}: ${un.join(', ')}`);
      }
    }
  } else {
    const un = args.placements.filter((p) => isRequired(p) && !isChecked(p, items.get(p.placementId) ?? EMPTY_ITEM)).map((p) => p.productName);
    if (un.length) notChecked.push(un.join(', '));
  }
  if (notChecked.length) { L.push(''); L.push('NOT CHECKED'); L.push(...notChecked.map((s) => `- ${s}`)); }
  const refills = pendingRefills(args.kind, args.placements, recordedAreas, items);
  if (refills.length) { L.push(''); L.push('REFILLS STILL TO DO'); L.push(...refills.map((p) => `- ${p.productName} (from ${p.refillSource})`)); }

  const collected = lines.flatMap((l) => {
    const got = lineGot(l, items);
    if (l.kind === 'task') return lineState(l, items) === 'done' ? [`${l.productName} (done)`] : [];
    return got > 0 ? [`${l.productName} ${formatQty(got, l.unitSingular, l.unitPlural)}`] : [];
  });
  L.push(''); L.push(`Collected: ${collected.join('; ') || 'Nothing'}`);
  return L.join('\n');
}
