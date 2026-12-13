// Pure data helpers: everything here is computed from a DashboardData
// payload, with no I/O. Panels, the workspace summary view, and charts
// all share these so every presentation of the same data agrees.

import type { DashboardData, EntityGroups, EntityKind, Panel, WorkspaceWindow } from "./types";

/**
 * The groups a role sees in the layout: a group with an empty `roles`
 * list shows for every role; otherwise only the listed roles. This is
 * the whole role rule — roles filter which groups appear in the layout
 * (tree, Lookup); they never lock a function or a record.
 */
export function groupsVisibleForRole(entityGroups: EntityGroups, role: string): EntityGroups["groups"] {
  return entityGroups.groups.filter((g) => g.roles.length === 0 || g.roles.includes(role));
}

/** The signed-in user's role from the user → role table (first user is
 * the fallback, matching the one-default-user rule). */
export function roleForUser(entityGroups: EntityGroups, username: string): string {
  return entityGroups.users.find((u) => u.username === username)?.role ?? entityGroups.users[0]?.role ?? "Admin";
}

/** Pie segments for an entity: what the Breakdown panel and the summary
 * view chart. master → linked + transactions per master record; linked →
 * linked per master; transactions → grouped by status; activity →
 * grouped by time label. */
export function apiPieSegments(data: DashboardData, entity: EntityKind = "master"): { label: string; value: number }[] {
  if (entity === "linked") {
    return data.masterRecords
      .map((m) => ({ label: m.name.replace(/^Master:\s*/, ""), value: m.linked.length }))
      .filter((s) => s.value > 0);
  }
  if (entity === "transactions") {
    const groups = new Map<string, number>();
    for (const t of data.transactions) groups.set(t.status || "No status", (groups.get(t.status || "No status") ?? 0) + 1);
    return [...groups.entries()].map(([label, value]) => ({ label, value }));
  }
  if (entity === "activity") {
    const groups = new Map<string, number>();
    for (const a of data.activity) groups.set(a.timeLabel || "Untimed", (groups.get(a.timeLabel || "Untimed") ?? 0) + 1);
    return [...groups.entries()].map(([label, value]) => ({ label, value }));
  }
  const slices = data.masterRecords.map((m) => ({
    label: m.name.replace(/^Master:\s*/, ""),
    value: m.linked.length + data.transactions.filter((t) => t.masterId === m.id).length,
  }));
  const unassigned = data.transactions.filter((t) => t.masterId == null).length;
  if (unassigned > 0) slices.push({ label: "Unassigned transactions", value: unassigned });
  return slices.filter((s) => s.value > 0);
}

/** Bar values for a chart bound to an entity; null = use the panel's own values. */
export function entityBarValues(data: DashboardData, entity: EntityKind): number[] | null {
  if (entity === "master") return data.masterRecords.map((m) => m.linked.length + data.transactions.filter((t) => t.masterId === m.id).length);
  if (entity === "linked") return data.masterRecords.map((m) => m.linked.length);
  if (entity === "transactions")
    return data.transactions.map((t) => {
      const n = Number(String(t.amount).replace(/[^0-9.]/g, ""));
      return Number.isFinite(n) && n > 0 ? n : 1;
    });
  if (entity === "activity") {
    const groups = new Map<string, number>();
    for (const a of data.activity) groups.set(a.timeLabel || "Untimed", (groups.get(a.timeLabel || "Untimed") ?? 0) + 1);
    return [...groups.values()];
  }
  return null;
}

/** Whether an ISO creation instant falls on the calendar day
 * `daysAgo` days before `now` — the created-date condition the Query
 * window and the agentic interface apply ("created five days ago"). */
export function isCreatedDaysAgo(iso: string, daysAgo: number, now: Date = new Date()): boolean {
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  const d = new Date(iso);
  return d.getFullYear() === target.getFullYear() && d.getMonth() === target.getMonth() && d.getDate() === target.getDate();
}

/** Grouped statistics over a set of values: counts per distinct value,
 * in first-seen order — the segments a query panel's chart shows for
 * its filtered list (e.g. transactions grouped by status). */
export function groupedCounts(values: string[]): { label: string; value: number }[] {
  const groups = new Map<string, number>();
  for (const v of values) groups.set(v, (groups.get(v) ?? 0) + 1);
  return [...groups.entries()].map(([label, value]) => ({ label, value }));
}

/** Record count for a stat bound to an entity; null for "none". */
export function entityCount(data: DashboardData, entity: EntityKind): number | null {
  if (entity === "master") return data.masterRecords.length;
  if (entity === "linked") return data.masterRecords.reduce((s, m) => s + m.linked.length, 0);
  if (entity === "transactions") return data.transactions.length;
  if (entity === "activity") return data.activity.length;
  return null;
}

/**
 * The existing MVC navigation flow, as pure functions over a panel's
 * screens — the same rules the dashboard's workspace implements:
 * navigating to another view replaces/closes the current view in the
 * panel (the closed view is kept on the panel's history stack), and
 * Back pops it back open within the same panel, never leaving it.
 */
export interface NavigableScreen {
  key: string;
}

/** Navigate from the current view to `next` inside one panel: the
 * current view closes and is pushed onto the panel's history; the
 * target becomes the active view (added if it was not open). */
export function navigateView<S extends NavigableScreen>(
  screens: S[],
  history: S[],
  fromKey: string,
  next: S,
): { screens: S[]; history: S[]; activeKey: string } {
  const from = screens.find((s) => s.key === fromKey);
  const rest = screens.filter((s) => s.key !== fromKey);
  const nextScreens = rest.some((s) => s.key === next.key) ? rest : [...rest, next].slice(-12);
  const nextHistory = from && from.key !== next.key ? [...history, from].slice(-25) : history;
  return { screens: nextScreens, history: nextHistory, activeKey: next.key };
}

/**
 * Dock a dragged panel to the LEFT or RIGHT of a target panel:
 * the new panel order after dropping `draggedId` on the left half
 * (dock before the target) or the right half (dock after it) of
 * `targetId`. Dropping a panel on itself, or an unknown id, is a
 * no-op (the input order, copied). Pure — the layout saves the
 * returned order as the panels' new positions.
 */
export function dockPanelOrder(ids: string[], draggedId: string, targetId: string, side: "left" | "right"): string[] {
  if (draggedId === targetId) return [...ids];
  const from = ids.indexOf(draggedId);
  const to = ids.indexOf(targetId);
  if (from === -1 || to === -1) return [...ids];
  const next = [...ids];
  next.splice(from, 1);
  const targetAt = next.indexOf(targetId);
  next.splice(side === "left" ? targetAt : targetAt + 1, 0, draggedId);
  return next;
}

/** One query-builder condition: a declared field, a comparison,
 * and the value it is compared against (blank for empty checks). */
export interface QueryCondition {
  field: string;
  op: "contains" | "equals" | "starts" | "notcontains" | "empty" | "notempty";
  value: string;
}

/** Apply query-builder conditions to rows (AND semantics): every
 * condition must hold for a row to stay. Comparisons are
 * case-insensitive over the row's declared field values; a
 * condition naming a field the row doesn't carry only holds for
 * the "empty" check. Pure — the Query view's builder runs this
 * over the entity's rows and shows what survives. */
/** A declared field's identity for value parsing: its name (the
 * key conditions and displays read) and every label it is known
 * by — the contract's label and the form's label for the same
 * field, which can differ (the form's "Meta line" is the
 * contract's "Meta"). */
export interface FieldValueIdentity {
  name: string;
  labels: readonly string[];
}

/** Parse a record's extended-profile values out of its detail:
 * the "Label: value" lines the record's form folds into the
 * detail on save, keyed by field NAME. A line belongs to the
 * first field (in declaration order) whose ANY known label
 * prefixes it — so a value the form wrote and displays is found
 * under exactly the name a query condition uses, whichever label
 * the writing surface used. This is the one parsing rule behind
 * "conditions evaluate against the same values the UI displays":
 * core columns are keyed by their declared names by the caller
 * (never by display aliases), and this supplies the rest. Pure. */
export function parseDetailFieldValues(fields: readonly FieldValueIdentity[], detail: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of (detail ?? "").split("\n")) {
    const f = fields.find((x) => x.labels.some((label) => label !== "" && line.startsWith(`${label}: `)));
    if (f && out[f.name] === undefined) {
      const label = f.labels.find((l) => l !== "" && line.startsWith(`${l}: `))!;
      out[f.name] = line.slice(label.length + 2);
    }
  }
  return out;
}

/** Build the saved view a query-builder "Save query" persists
 * (0.8.4): the view IS the query, per the design — the builder's
 * entity, conditions, created window, relationship, and SQL view
 * travel into the named view in the configuration data, so the
 * view shows in Settings' saved views and applying it (opening
 * it, or promoting it to a panel) filters results by exactly
 * these conditions. The legacy field/text pair is derived from
 * the first condition, for the surfaces that still read it.
 * Returns null when the name is blank — saving asks for a name
 * first, it never persists an unnamed view. Pure. */
export function savedViewFromQuery(args: {
  name: string;
  owner: string;
  entity: import("./types").RecordKind;
  related?: string;
  createdDaysAgo?: number | null;
  sqlView?: string;
  conditions: readonly QueryCondition[];
}): import("./types").SavedView | null {
  const name = args.name.trim();
  if (!name) return null;
  const conditions = args.conditions.filter((c) => c.field).map((c) => ({ ...c }));
  const first = conditions[0];
  return {
    id: `view-${name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "query"}`,
    name,
    owner: args.owner,
    entity: args.entity,
    related: args.related ?? "",
    field: first?.field ?? "",
    text: first?.value ?? "",
    createdDaysAgo: args.createdDaysAgo ?? null,
    sqlView: args.sqlView ?? "",
    conditions,
  };
}

export function applyQueryConditions<T extends { values: Record<string, string> }>(rows: T[], conditions: QueryCondition[]): T[] {
  const active = conditions.filter((c) => c.field && (c.op === "empty" || c.op === "notempty" || c.value.trim() !== ""));
  if (active.length === 0) return rows;
  return rows.filter((row) =>
    active.every((c) => {
      const v = (row.values[c.field] ?? "").trim().toLowerCase();
      const want = c.value.trim().toLowerCase();
      switch (c.op) {
        case "contains":
          return v.includes(want);
        case "equals":
          return v === want;
        case "starts":
          return v.startsWith(want);
        case "notcontains":
          return !v.includes(want);
        case "empty":
          return v === "";
        case "notempty":
          return v !== "";
      }
    }),
  );
}

/**
 * Overlap-desktop geometry — the cascade rule, as pure functions over
 * a panel's saved geometry. A panel is "not placed yet" while it still
 * carries the untouched defaults (origin position and z = 1): it
 * renders at the cascade slot for its index among the shown panels —
 * origin plus one step per panel — at its saved size, so a fresh
 * Overlap desktop reads as a cascade of overlapping windows, never as
 * a docked grid. A placed panel renders exactly at its saved geometry.
 */
export interface OverlapBehaviorShape {
  originPx: number;
  cascadeStepPx: number;
  defaultPanelWidthPx: number;
  defaultPanelHeightPx: number;
}

/** Whether the panel carries real saved overlap geometry yet, as
 * opposed to the untouched defaults that mean "cascade me". */
export function panelIsPlaced(panel: Pick<Panel, "posX" | "posY" | "z">, behavior: OverlapBehaviorShape): boolean {
  return !(panel.posX === behavior.originPx && panel.posY === behavior.originPx && panel.z === 1);
}

/** The geometry a panel renders at on the Overlap desktop: its saved
 * geometry when placed; otherwise the cascade slot for its index —
 * offset by one step per panel from the origin, at its saved size
 * (falling back to the behavior defaults when the size is unset). */
export function overlapPanelGeometry(
  panel: Pick<Panel, "posX" | "posY" | "winWidth" | "winHeight" | "z">,
  index: number,
  behavior: OverlapBehaviorShape,
): { x: number; y: number; w: number; h: number } {
  if (panelIsPlaced(panel, behavior)) return { x: panel.posX, y: panel.posY, w: panel.winWidth, h: panel.winHeight };
  const step = (Math.max(0, index) % 8) * behavior.cascadeStepPx;
  return {
    x: behavior.originPx + step,
    y: behavior.originPx + step,
    w: panel.winWidth || behavior.defaultPanelWidthPx,
    h: panel.winHeight || behavior.defaultPanelHeightPx,
  };
}


/**
 * The windows that actually render on the desktop: open AND holding
 * at least one view. An empty window — open but with nothing in it —
 * never occupies the desktop: windows appear when they hold a view
 * (or when the user explicitly opens one and puts a view in it),
 * and a window whose last view closes goes away (its `open` flag is
 * cleared by the close path; this filter is the render-side rule
 * that keeps even a saved empty window off the desktop).
 */
export function openWindowsWithViews<T extends { open: boolean; screens: readonly unknown[] }>(windows: readonly T[]): T[] {
  return windows.filter((w) => w.open && w.screens.length > 0);
}

/**
 * The data tree's "Open forms" list: one entry per record or form
 * screen currently open in an open window — the title the user sees,
 * plus which entity/record it is. Derived from the workspace state
 * alone, so the list updates by construction as forms open and close;
 * clicking an entry brings that window (and its active view) forward.
 */
export interface OpenFormEntry {
  windowId: string;
  screenKey: string;
  title: string;
  /** Which entity/record the form is for, in plain words ("" when the
   * screen carries no record reference). */
  detail: string;
  /** True when this entry is the window's active (front) view. */
  active: boolean;
}

export function openFormEntries(windows: WorkspaceWindow[]): OpenFormEntry[] {
  const entries: OpenFormEntry[] = [];
  for (const w of windows) {
    if (!w.open) continue;
    for (const s of w.screens) {
      if (s.kind !== "record" && s.kind !== "form") continue;
      const detail =
        s.kind === "record" && s.recordKind
          ? `${s.recordKind} record${s.recordId != null ? ` #${s.recordId}` : ""}`
          : s.kind === "form" && s.form
            ? `${s.form.entity} form · ${s.form.action}`
            : "";
      entries.push({ windowId: w.id, screenKey: s.key, title: s.title, detail, active: w.activeKey === s.key });
    }
  }
  return entries;
}

/**
 * A panel's Back stack: snapshots of the panel taken just before its
 * view changes (a mode switch, a query edit), keyed by panel id. The
 * panel header's Back link pops the latest snapshot and restores it —
 * Back returns the panel to the view it showed before, and never
 * leaves the panel. Session state, deliberately not persisted: the
 * stack is a navigation convenience, not layout.
 */
export type PanelBackStacks = Record<string, Panel[]>;

export function pushPanelSnapshot(stacks: PanelBackStacks, panel: Panel, cap = 25): PanelBackStacks {
  const prev = stacks[panel.id] ?? [];
  if (prev[prev.length - 1] === panel) return stacks;
  return { ...stacks, [panel.id]: [...prev, panel].slice(-cap) };
}

export function popPanelSnapshot(stacks: PanelBackStacks, panelId: string): { panel: Panel | null; stacks: PanelBackStacks } {
  const stack = stacks[panelId] ?? [];
  if (stack.length === 0) return { panel: null, stacks };
  const panel = stack[stack.length - 1]!;
  const rest = stack.slice(0, -1);
  const next = { ...stacks };
  if (rest.length > 0) next[panelId] = rest;
  else delete next[panelId];
  return { panel, stacks: next };
}

/** Back inside one panel: pop the most recent closed view off the
 * panel's history and reopen it as the active view; with no history
 * left, return to the panel's first (home) view. Back never closes
 * or leaves the panel. */
export function backInPanel<S extends NavigableScreen>(
  screens: S[],
  history: S[],
  activeKey: string,
): { screens: S[]; history: S[]; activeKey: string } {
  const stack = [...history];
  while (stack.length > 0) {
    const prev = stack.pop()!;
    if (prev.key === activeKey) continue;
    const nextScreens = screens.some((s) => s.key === prev.key) ? screens : [...screens, prev].slice(-12);
    return { screens: nextScreens, history: stack, activeKey: prev.key };
  }
  return { screens, history: stack, activeKey: screens[0]?.key ?? activeKey };
}
