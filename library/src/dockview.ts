// ---------------------------------------------------------- panel engine
// The panel engine (library 0.7.0; workspace windows joined it in
// 0.8.0): Dockview, behind the library's own facade.
//
// EVERY panel on the surface — the dashboard's panels AND the form
// windows (record forms, the Example form, Settings-as-a-panel, the
// Query view) — is managed by Dockview (MIT, zero runtime
// dependencies of its own), consumed through the pinned
// `dockview-react` package. There is exactly ONE panel engine and
// no hand-rolled window manager beside it: the MDI workspace-window
// layer that hosted forms through 0.7.0 was removed in 0.8.0, and
// its saved state migrates into the versioned layout payload (v3 —
// see migrateWorkspaceToFormPanels below). Dockview is an
// INTERNAL implementation detail of the panel layer:
//
//   - Hosts and integrators keep calling the library's own panel
//     operations (open / focus / close / cascade / serialize /
//     restore — the PanelEngineFacade shape below). No Dockview type
//     appears anywhere in the library's public contract: the facade
//     speaks in panel ids, titles, and plain JSON only, so the engine
//     can be serviced or swapped without a host change.
//   - The deep event handling (pointer / drag, focus, resize,
//     active-panel) is the framework's job. Library behaviors are
//     built on the framework's events — the active panel comes from
//     its active-panel-change event, bring-to-front from its panel
//     identity / focus semantics — never from home-grown listeners.
//   - The renderer is ALWAYS-MOUNTED: hidden / inactive panels never
//     unmount, so a form's in-progress state survives every switch.
//     This is a deliberate engine configuration, not a default to
//     drift away from (Dockview's default renderer unmounts hidden
//     panels; the integration sets `defaultRenderer: "always"`).
//
// This module is the engine's pure core: the versioned layout
// payload, the panel-identity / reuse rule, the cascade routine over
// floating groups, the form hierarchy title, and the keyboard rule.
// It imports nothing — the React binding lives in the host UI layer
// that implements the facade over Dockview's API.

/** The pinned engine version. EXACT, in the library's and the root
 * package.json alike: bumps land only after the full test suite
 * passes (the upgrade policy in INTEGRATION.md). MIT core only —
 * the commercial dockview-enterprise edition is never a dependency. */
export const DOCKVIEW_VERSION = "7.0.4";
export const DOCKVIEW_PACKAGE = "dockview-react";

export const PANEL_ENGINE = {
  name: "dockview",
  package: DOCKVIEW_PACKAGE,
  version: DOCKVIEW_VERSION,
  license: "MIT",
  /** The renderer the integration MUST configure: panels stay
   * mounted while hidden, so form state is never lost on a switch. */
  renderer: "always",
  /** The content component name every dashboard panel mounts under
   * in the engine — one component, keyed by panel id. */
  contentComponent: "dashboardPanel",
  /** The content component name every FORM panel (a record form,
   * the Example form, Settings-as-a-panel, the Query view) mounts
   * under in the SAME engine instance — one engine, two content
   * components, keyed by panel id. */
  formContentComponent: "formPanel",
} as const;

/** The saved-layout payload version. Version 1 (pre-Dockview) was a
 * bare panel array with no engine arrangement; version 2 wraps the
 * panels in an envelope naming the engine, and the engine's own
 * serialized arrangement travels alongside (see
 * DockviewLayoutEnvelope). Version 3 (0.8.0) adds `formPanels` to
 * the envelope: the form windows that used to live in the separate
 * hand-rolled workspace state now persist HERE, as Dockview panel
 * descriptors in the same payload as the arrangement that places
 * them. Readers accept v1 and v2 and migrate them; unknown or
 * corrupt payloads reset gracefully — a dashboard never wedges on
 * an old payload. */
export const LAYOUT_PAYLOAD_VERSION = 3;

// ------------------------------------------------------------ facade
// The library's public panel operations. A host UI layer implements
// this over the engine; callers (the dashboard, Ask, integrators)
// see only this shape. Panel identity is the panel id; a record's
// panel id is derived by recordPanelId, which is what makes the
// reuse rule (one record, one panel) enforceable from every path.

export interface PanelEnginePanel {
  id: string;
  title: string;
}

export interface FloatingGroupGeometry {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PanelEngineFacade {
  /** Open a panel, or focus + refresh the existing one when a panel
   * with this id is already open (never a duplicate). */
  openPanel: (panel: PanelEnginePanel) => { action: "added" | "focused"; panelId: string };
  /** Bring an open panel to the front and make it the active panel. */
  focusPanel: (panelId: string) => boolean;
  /** Close a panel: it leaves the engine's layout; the dashboard's
   * own record of the panel (visible: false) is the caller's side. */
  closePanel: (panelId: string) => boolean;
  /** Close EVERY open panel (0.8.2): each close goes through
   * closePanel — the same path as a panel's own close control, with
   * the same activity entries and state cleanup — never a bulk
   * removal beside it. Returns the ids that were closed, in open
   * order. The target set is panelIdsForCloseAll. */
  closeAllPanels: () => string[];
  /** Close every open panel EXCEPT keepPanelId (0.8.2), each
   * through closePanel like closeAllPanels. Returns the ids that
   * were closed, in open order. The target set is
   * panelIdsForCloseOthers. */
  closeOtherPanels: (keepPanelId: string) => string[];
  /** The active panel's id, from the engine's active-panel event. */
  activePanelId: () => string | null;
  /** Cascade the floating groups: staggered offsets, restored sizes. */
  cascade: () => void;
  /** The engine's arrangement as a versioned envelope (JSON-safe). */
  serialize: () => DockviewLayoutEnvelope;
  /** Restore an arrangement produced by serialize (or migrated). */
  restore: (envelope: DockviewLayoutEnvelope) => void;
}

// ------------------------------------------------- form panels (0.8.0)
// A form panel: one form / view hosted as a Dockview panel in the
// SAME engine instance as the dashboard panels. This type replaces
// the old workspace window + screen pair: where a window used to
// hold screens under TWO title bars (the window's bar and the
// per-view ViewFrame bar), a form panel is exactly ONE panel with
// ONE title bar (the engine's tab) and ONE set of header controls
// (the framework's header-action slot). Multiple views live as
// multiple panels — as tabs in a group or as separate groups —
// never as nested window chrome.
//
// Panel identity is deterministic (the id builders below), which
// is what makes the reuse rule enforceable from every open path:
// opening a form or record that is already open resolves to the
// same id, so the engine focuses + refreshes the existing panel
// instead of adding a duplicate.

export type FormPanelKind = "record" | "form" | "settings" | "query" | "tree" | "panel";

export interface FormPanelDescriptor {
  /** Deterministic panel id — the engine's panel identity. */
  id: string;
  kind: FormPanelKind;
  title: string;
  /** For record panels: which record the form shows. */
  recordKind?: string;
  recordId?: number;
  /** For form panels: the declared form (action + entity). The
   * Example form is entity "example". */
  form?: { action: "create" | "edit"; entity: string };
  /** For panel-kind form panels: the dashboard panel hosted. */
  panelId?: string;
  /** For query panels: the search to run on open. */
  query?: { entity: string; text: string; field: string };
  /** For record panels: which sub-view the panel is showing —
   * "layout" (the record's layout page, form closed) or "form"
   * (the edit form open). Persisted with the descriptor in the
   * layout envelope (0.8.4), so a panel that was showing its form
   * restores to the form after a reload, not back to the layout.
   * Absent = the panel's landing rule decides (the entity click
   * target setting), exactly as before this field existed. */
  subView?: "layout" | "form";
}

/** The panel id for a record's form — the SAME id recordPanelId
 * has always produced, so dashboard panels and form panels share
 * one identity space and can never duplicate each other. */
export function formPanelIdForRecord(kind: string, id: number): string {
  return recordPanelId(kind, id);
}

/** The panel id for a declared form: one form (entity + action),
 * one panel. The Example form is `form-example`. */
export function formPanelIdForForm(entity: string, action: "create" | "edit"): string {
  return entity === "example" ? "form-example" : `form-${entity}-${action}`;
}

export const FORM_PANEL_ID_SETTINGS = "form-settings";
export const FORM_PANEL_ID_QUERY = "form-query";
export const FORM_PANEL_ID_TREE = "form-tree";

export function formPanelForRecord(kind: string, id: number, title: string): FormPanelDescriptor {
  return { id: formPanelIdForRecord(kind, id), kind: "record", title, recordKind: kind, recordId: id };
}

export function formPanelForForm(entity: string, action: "create" | "edit", title: string): FormPanelDescriptor {
  return { id: formPanelIdForForm(entity, action), kind: "form", title, form: { action, entity } };
}

export function formPanelForSettings(title = "Settings"): FormPanelDescriptor {
  return { id: FORM_PANEL_ID_SETTINGS, kind: "settings", title };
}

export type FormPanelAction = { action: "focus"; panelId: string } | { action: "add"; panelId: string };

/** Decide what opening a form panel means given the panels
 * currently open (their ids): focus the existing panel, or add a
 * new one. Every open path (tree, list, breadcrumb, Ask, the
 * open-forms list) runs through this rule. */
export function formPanelAction(openPanelIds: readonly string[], descriptor: FormPanelDescriptor): FormPanelAction {
  return openPanelIds.includes(descriptor.id) ? { action: "focus", panelId: descriptor.id } : { action: "add", panelId: descriptor.id };
}

/** De-duplicate a form-panel list by panel id (first wins — the
 * first descriptor is the one already on the desktop). Pure. */
export function dedupeFormPanels(panels: readonly FormPanelDescriptor[]): FormPanelDescriptor[] {
  const seen = new Set<string>();
  const out: FormPanelDescriptor[] = [];
  for (const p of panels) {
    if (!p || typeof p.id !== "string" || !p.id || seen.has(p.id)) continue;
    seen.add(p.id);
    out.push(p);
  }
  return out;
}

/** The one title bar rule, stated as data: a form panel renders
 * exactly ONE header — the engine's tab + header-action row. The
 * form content itself carries no window bar of its own (the old
 * ViewFrame bar is gone). */
export function formPanelHeaderCount(_descriptor: FormPanelDescriptor): 1 {
  return 1;
}

/** Validate + normalize an untrusted form-panel list (from a saved
 * payload): keeps only well-formed descriptors, de-duplicated. */
export function sanitizeFormPanels(raw: unknown): FormPanelDescriptor[] {
  if (!Array.isArray(raw)) return [];
  const kinds: readonly string[] = ["record", "form", "settings", "query", "tree", "panel"];
  const out: FormPanelDescriptor[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const d = item as Record<string, unknown>;
    if (typeof d.id !== "string" || !d.id || typeof d.title !== "string" || !kinds.includes(String(d.kind))) continue;
    const desc: FormPanelDescriptor = { id: d.id, kind: String(d.kind) as FormPanelKind, title: d.title };
    if (typeof d.recordKind === "string") desc.recordKind = d.recordKind;
    if (typeof d.recordId === "number") desc.recordId = d.recordId;
    if (d.form && typeof d.form === "object") {
      const f = d.form as Record<string, unknown>;
      if ((f.action === "create" || f.action === "edit") && typeof f.entity === "string") desc.form = { action: f.action, entity: f.entity };
    }
    if (typeof d.panelId === "string") desc.panelId = d.panelId;
    if (d.subView === "layout" || d.subView === "form") desc.subView = d.subView;
    if (d.query && typeof d.query === "object") {
      const q = d.query as Record<string, unknown>;
      if (typeof q.entity === "string") desc.query = { entity: q.entity, text: typeof q.text === "string" ? q.text : "", field: typeof q.field === "string" ? q.field : "" };
    }
    out.push(desc);
  }
  return dedupeFormPanels(out);
}

/** The data tree's "Open forms" list, derived from the form
 * panels: one entry per open record / form panel — clicking an
 * entry focuses that panel (the reuse rule: focus, never a
 * duplicate). Derived from the panel list alone, so the list
 * updates by construction as forms open and close. */
export interface OpenFormPanelEntry {
  panelId: string;
  title: string;
  detail: string;
  active: boolean;
}

export function openFormEntriesFromFormPanels(panels: readonly FormPanelDescriptor[], activePanelId: string): OpenFormPanelEntry[] {
  return panels
    .filter((p) => p.kind === "record" || p.kind === "form")
    .map((p) => ({
      panelId: p.id,
      title: p.title,
      detail:
        p.kind === "record" && p.recordKind
          ? `${p.recordKind} record${p.recordId != null ? ` #${p.recordId}` : ""}`
          : p.kind === "form" && p.form
            ? `${p.form.entity} form · ${p.form.action}`
            : "",
      active: p.id === activePanelId,
    }));
}

// --------------------------------------- workspace migration (0.8.0)
// The pre-0.8.0 workspace state: windows holding screens, persisted
// in its own column. Its structural shape, declared locally so this
// module stays import-free (the facade rule).

export interface LegacyWorkspaceScreen {
  key: string;
  kind: string;
  panelId?: string;
  recordKind?: string;
  recordId?: number;
  title: string;
  form?: { action: "create" | "edit"; entity: string };
  query?: { entity: string; text: string; field: string };
}

export interface LegacyWorkspaceWindow {
  id: string;
  title: string;
  open: boolean;
  screens: LegacyWorkspaceScreen[];
}

export interface LegacyWorkspaceState {
  windows: LegacyWorkspaceWindow[];
  maximizedWindowId?: string;
}

/** Map ONE legacy workspace screen to its form-panel descriptor.
 * The descriptor id is derived from the screen's CONTENT (record /
 * form / kind), never from the window it sat in — so two windows
 * that both held the same record migrate to ONE panel. */
export function formPanelForLegacyScreen(screen: LegacyWorkspaceScreen): FormPanelDescriptor {
  if (screen.kind === "record" && screen.recordKind && screen.recordId != null) {
    return formPanelForRecord(screen.recordKind, screen.recordId, screen.title);
  }
  if (screen.kind === "form" && screen.form) {
    return formPanelForForm(screen.form.entity, screen.form.action, screen.title);
  }
  if (screen.kind === "settings") return { id: FORM_PANEL_ID_SETTINGS, kind: "settings", title: screen.title || "Settings" };
  if (screen.kind === "query") {
    return {
      id: `form-query-${screen.key}`.slice(0, 80),
      kind: "query",
      title: screen.title,
      ...(screen.query ? { query: { entity: screen.query.entity, text: screen.query.text, field: screen.query.field } } : {}),
    };
  }
  if (screen.kind === "tree") return { id: FORM_PANEL_ID_TREE, kind: "tree", title: screen.title };
  if (screen.kind === "panel" && screen.panelId) return { id: `form-panel-${screen.panelId}`, kind: "panel", title: screen.title, panelId: screen.panelId };
  // An unrecognized screen kind still migrates — as a panel keyed
  // by its own screen key — rather than wedging the migration.
  return { id: `form-screen-${screen.key}`.slice(0, 80), kind: "panel", title: screen.title };
}

/** Migrate a saved legacy workspace state into form panels: every
 * OPEN window's screens become form panels, de-duplicated by panel
 * id (a record open in two windows becomes one panel). Closed
 * windows and empty windows contribute nothing — no empty panels
 * are ever created. Never throws on a malformed state. */
export function migrateWorkspaceToFormPanels(workspace: LegacyWorkspaceState | null | undefined): FormPanelDescriptor[] {
  if (!workspace || !Array.isArray(workspace.windows)) return [];
  const out: FormPanelDescriptor[] = [];
  for (const w of workspace.windows) {
    if (!w || w.open !== true || !Array.isArray(w.screens)) continue;
    for (const s of w.screens) {
      if (!s || typeof s.title !== "string") continue;
      out.push(formPanelForLegacyScreen(s as LegacyWorkspaceScreen));
    }
  }
  return dedupeFormPanels(out);
}

// ------------------------------------------------- layout payload v3

/** The versioned envelope around the engine's serialized layout.
 * `dockview` is the engine's own serialization, treated as opaque
 * JSON by the facade: it is arrangement only (grid + floating
 * groups). The dashboard's panel list stays the content source of
 * truth for dashboard panels, and `formPanels` is the content
 * source of truth for form panels — a missing or stale arrangement
 * is rebuilt from them, never the other way round. */
export interface DockviewLayoutEnvelope {
  version: typeof LAYOUT_PAYLOAD_VERSION;
  engine: "dockview";
  engineVersion: string;
  activePanelId: string;
  dockview: unknown | null;
  /** The form panels open on the desktop (0.8.0): descriptors for
   * the record forms, declared forms, Settings panel, and Query
   * views that used to live in the legacy workspace state. */
  formPanels: FormPanelDescriptor[];
}

export function serializeDockviewLayout(dockview: unknown | null, activePanelId: string, formPanels: readonly FormPanelDescriptor[] = []): DockviewLayoutEnvelope {
  return {
    version: LAYOUT_PAYLOAD_VERSION,
    engine: "dockview",
    engineVersion: DOCKVIEW_VERSION,
    activePanelId,
    dockview: dockview ?? null,
    formPanels: dedupeFormPanels(formPanels),
  };
}

export interface ParsedDockviewLayout {
  envelope: DockviewLayoutEnvelope;
  /** A pre-v3 payload (v1 / v2 / unversioned) was read and migrated:
   * no v3 arrangement exists yet, so one is built from the panels —
   * and any legacy workspace state the caller still holds migrates
   * through migrateWorkspaceToFormPanels. */
  migrated: boolean;
  /** The payload was unreadable or of an unknown version: the
   * arrangement resets (empty) instead of wedging the dashboard. */
  reset: boolean;
}

/** Parse a saved engine-layout payload (the dashboard state's
 * dockviewLayout string, or an already-parsed value). Never throws. */
export function parseDockviewLayout(raw: string | unknown): ParsedDockviewLayout {
  const empty = serializeDockviewLayout(null, "");
  if (raw == null || raw === "") return { envelope: empty, migrated: false, reset: false };
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { envelope: empty, migrated: false, reset: true };
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    // A bare array / scalar is a pre-Dockview payload shape: migrate.
    return { envelope: empty, migrated: true, reset: false };
  }
  const v = value as { version?: unknown; engine?: unknown; dockview?: unknown; activePanelId?: unknown; formPanels?: unknown };
  if (v.version === LAYOUT_PAYLOAD_VERSION && v.engine === "dockview") {
    return {
      envelope: {
        version: LAYOUT_PAYLOAD_VERSION,
        engine: "dockview",
        engineVersion: DOCKVIEW_VERSION,
        activePanelId: typeof v.activePanelId === "string" ? v.activePanelId : "",
        dockview: v.dockview ?? null,
        formPanels: sanitizeFormPanels(v.formPanels),
      },
      migrated: false,
      reset: false,
    };
  }
  if (v.version === 2 && v.engine === "dockview") {
    // v2 → v3: the arrangement and active panel carry over; the
    // form panels start empty here — the caller folds in any
    // legacy workspace state it still holds (the migration path
    // for copies saved by 0.7.0).
    return {
      envelope: {
        version: LAYOUT_PAYLOAD_VERSION,
        engine: "dockview",
        engineVersion: DOCKVIEW_VERSION,
        activePanelId: typeof v.activePanelId === "string" ? v.activePanelId : "",
        dockview: v.dockview ?? null,
        formPanels: [],
      },
      migrated: true,
      reset: false,
    };
  }
  if (v.version == null || v.version === 1) {
    // Unversioned / v1 payload: panels survive (they are stored
    // separately); the arrangement is rebuilt from them.
    return { envelope: empty, migrated: true, reset: false };
  }
  return { envelope: empty, migrated: false, reset: true };
}

/** Parse a saved PANEL-list payload: a v1 bare array, or the
 * versioned envelope { v, engine: "dockview", panels } (v2 or v3).
 * Returns the panel list plus how it was read, so a caller can
 * tell a migration from a reset. Never throws; unknown shapes read
 * as an empty list + reset. */
export function parsePanelListPayload<T>(raw: string | unknown): { panels: T[]; migrated: boolean; reset: boolean } {
  if (raw == null || raw === "") return { panels: [], migrated: false, reset: false };
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return { panels: [], migrated: false, reset: true };
    }
  }
  if (Array.isArray(value)) return { panels: value as T[], migrated: true, reset: false };
  if (value && typeof value === "object" && Array.isArray((value as { panels?: unknown }).panels)) {
    const v = (value as { v?: unknown }).v;
    if (v === LAYOUT_PAYLOAD_VERSION) return { panels: (value as { panels: T[] }).panels, migrated: false, reset: false };
    if (v === 2) return { panels: (value as { panels: T[] }).panels, migrated: true, reset: false };
  }
  return { panels: [], migrated: false, reset: true };
}

export function serializePanelListPayload<T>(panels: T[]): string {
  return JSON.stringify({ v: LAYOUT_PAYLOAD_VERSION, engine: "dockview", panels });
}

// ------------------------------------------------- panel identity
// One record, one panel: every open path (tree, list, linked record,
// search result, Ask, the tree's open-forms list) derives the SAME
// panel id for a record, so opening an already-open record resolves
// to focus + refresh of the existing panel — the engine's panel
// identity / focus semantics do the rest.

export function recordPanelId(kind: string, id: number): string {
  return `record-${kind}-${id}`;
}

export type RecordPanelAction =
  | { action: "focus"; panelId: string }
  | { action: "add"; panelId: string };

/** Decide what opening a record means given the panels currently
 * open (their ids): focus the existing panel, or add a new one. */
export function recordPanelAction(openPanelIds: readonly string[], kind: string, id: number): RecordPanelAction {
  const panelId = recordPanelId(kind, id);
  return openPanelIds.includes(panelId) ? { action: "focus", panelId } : { action: "add", panelId };
}

// ---------------------------------------------------------- cascade
// Cascade is not an engine built-in: it is a positioning routine
// over the floating groups. Each group keeps its restored size
// (width / height are NEVER changed by cascading — restore returns a
// group to exactly the size it had); only its position staggers from
// the origin by the step, wrapping after `wrapAfter` groups so a
// long cascade stays on the desktop.
//
// With a viewport (0.8.2), each cascaded position is additionally
// CLAMPED so the whole group lies inside the visible dashboard
// area: a cascade always brings every floating panel fully into
// view, however far out a saved position had drifted (a layout
// saved on a wider screen, a group dragged past the edge). Without
// a viewport the historical slot math applies unchanged.

export interface CascadeOptions {
  originPx: number;
  stepPx: number;
  wrapAfter: number;
  /** The visible dashboard area's width, when known: cascaded
   * groups are clamped fully inside it (see the note above). */
  viewportWidth?: number;
  /** The visible dashboard area's height, when known. */
  viewportHeight?: number;
}

export const CASCADE_DEFAULTS: CascadeOptions = { originPx: 24, stepPx: 36, wrapAfter: 6 };

export function cascadeFloatingGroups<T extends FloatingGroupGeometry>(groups: readonly T[], options: CascadeOptions = CASCADE_DEFAULTS): T[] {
  return groups.map((g, i) => {
    const slot = i % Math.max(1, options.wrapAfter);
    const placed = { ...g, x: options.originPx + slot * options.stepPx, y: options.originPx + slot * options.stepPx };
    if (options.viewportWidth != null || options.viewportHeight != null) {
      return clampFloatingGeometry(placed, { width: options.viewportWidth ?? 0, height: options.viewportHeight ?? 0 });
    }
    return placed;
  });
}

// ------------------------------------------- floating viewport geometry
// The geometry rules for floating groups against the visible
// dashboard area (0.8.2). The engine's own maximize covers GRID
// groups only — for a floating group it is a no-op — so a floating
// panel's maximize / restore is the dashboard's own geometry pair,
// built on these pure rules:
//
//   - maximize: the group fills the whole dashboard area exactly
//     (maximizedFloatingGeometry) — its header, and with it the
//     close control, sits at the area's top edge, always reachable.
//   - restore: the group returns to the EXACT geometry it had
//     before maximizing (restoredFloatingGeometry), clamped into
//     view only if the area has shrunk since it was saved.
//   - neither direction ever writes the panel's saved geometry:
//     the pre-maximize geometry is held by the caller for the
//     duration of the maximized state, exactly like the grid
//     engine's maximize keeps its own restore state.

/** A floating group's position + size, without its identity. */
export interface FloatingGeometry {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The visible dashboard area a floating group lives in. */
export interface FloatingViewport {
  width: number;
  height: number;
}

/** Clamp a floating geometry so the whole group lies inside the
 * viewport: the position moves the minimum amount needed (a group
 * hanging off the right / bottom edge is pulled back; a negative
 * position returns to 0). Sizes are NEVER changed — a group wider
 * or taller than the viewport keeps its size and pins to the
 * origin on that axis (the closest "fully inside" placement there
 * is). A non-positive viewport dimension leaves that axis
 * untouched, so callers without a measured area get the input
 * back unchanged on that axis. Pure. */
export function clampFloatingGeometry<T extends FloatingGeometry>(geometry: T, viewport: FloatingViewport): T {
  const clampAxis = (pos: number, size: number, span: number): number => {
    if (!(span > 0)) return pos;
    return Math.min(Math.max(0, pos), Math.max(0, span - size));
  };
  return {
    ...geometry,
    x: clampAxis(geometry.x, geometry.width, viewport.width),
    y: clampAxis(geometry.y, geometry.height, viewport.height),
  };
}

/** The geometry of a maximized floating group: it fills the whole
 * dashboard area — origin 0,0 at the area's full size, so the
 * group's header (and its close control) is at the top of the
 * area, inside the visible dashboard by construction. */
export function maximizedFloatingGeometry(viewport: FloatingViewport): FloatingGeometry {
  return { x: 0, y: 0, width: Math.max(0, viewport.width), height: Math.max(0, viewport.height) };
}

/** The geometry Restore returns a floating group to: the exact
 * position and size it had before maximizing, clamped into the
 * current viewport (a no-op clamp when the area is unchanged, so
 * restore is exact; a real clamp only when the area shrank while
 * the group was maximized). */
export function restoredFloatingGeometry<T extends FloatingGeometry>(saved: T, viewport: FloatingViewport): T {
  return clampFloatingGeometry(saved, viewport);
}

// ------------------------------------------- desktop-area geometry
// The desktop area (0.8.3): the element the panels live in — the
// area below the app's top bar — MEASURED at runtime (its bounding
// box, e.g. from getBoundingClientRect), never assumed. The rules
// above take a bare width / height and treat the origin as 0,0;
// that is only correct when the desktop area starts at the page
// origin, which a hosted app's chrome (a top bar, a sidebar) makes
// false — geometry computed against the page then places the first
// cascaded panel under the top bar, and a "full" panel starts at
// the page top and ends short of the desktop's bottom by however
// much chrome surrounds it. These rules take the measured area
// itself and work in the SAME (page) coordinate space the box was
// measured in:
//
//   - cascade slots start at the area's own top-left corner plus
//     the origin offset, and clamp fully inside the area box;
//   - maximize fill IS the area box — its top edge is the area's
//     top (below the top bar, header and close control reachable)
//     and its bottom edge is the area's bottom, exactly;
//   - restore returns the exact geometry captured at maximize
//     time, clamped only if the area has since shrunk or moved.
//
// A caller whose engine speaks in area-relative coordinates (the
// engine's floating positions are relative to the desktop element)
// converts at the boundary with desktopSpaceGeometry /
// pageSpaceGeometry, measuring the area fresh at each conversion
// so a moved or scrolled area never skews the round trip.

/** The desktop area's measured bounding box, in page coordinates:
 * the position of the area's top-left corner plus its size. */
export interface DesktopArea {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Clamp a page-space floating geometry so the whole group lies
 * inside the desktop area box: the position moves the minimum
 * amount needed — a group above the area (under the app top bar)
 * is pulled DOWN to the area's top; a group hanging off the right
 * / bottom edge is pulled back to the area's edge. Sizes are NEVER
 * changed — a group wider or taller than the area keeps its size
 * and pins to the area's corner on that axis. A non-positive area
 * dimension leaves that axis untouched. Pure. */
export function clampFloatingGeometryToArea<T extends FloatingGeometry>(geometry: T, area: DesktopArea): T {
  const clampAxis = (pos: number, size: number, start: number, span: number): number => {
    if (!(span > 0)) return pos;
    return Math.min(Math.max(start, pos), Math.max(start, start + span - size));
  };
  return {
    ...geometry,
    x: clampAxis(geometry.x, geometry.width, area.left, area.width),
    y: clampAxis(geometry.y, geometry.height, area.top, area.height),
  };
}

/** Cascade the floating groups within a measured desktop area:
 * positions stagger from the AREA's top-left corner (plus the
 * origin offset) by the step, wrapping as cascadeFloatingGroups
 * does, and every position is clamped so the whole group lies
 * inside the area box — the first panel lands at the top of the
 * desktop area, never above it under the app chrome. Groups and
 * the result are in page coordinates; sizes are never changed.
 * Pure. */
export function cascadeFloatingGroupsInArea<T extends FloatingGroupGeometry>(groups: readonly T[], area: DesktopArea, options: CascadeOptions = CASCADE_DEFAULTS): T[] {
  return groups.map((g, i) => {
    const slot = i % Math.max(1, options.wrapAfter);
    const placed = { ...g, x: area.left + options.originPx + slot * options.stepPx, y: area.top + options.originPx + slot * options.stepPx };
    return clampFloatingGeometryToArea(placed, area);
  });
}

/** The geometry of a maximized floating group against a measured
 * desktop area: the area box itself — the group starts exactly at
 * the area's top-left (below the app top bar, so its header and
 * close control are reachable) and ends exactly at the area's
 * bottom-right, however the surrounding chrome offsets it. */
export function maximizedFloatingGeometryInArea(area: DesktopArea): FloatingGeometry {
  return { x: area.left, y: area.top, width: Math.max(0, area.width), height: Math.max(0, area.height) };
}

/** The geometry Restore returns a floating group to, against a
 * measured desktop area: the exact position and size captured at
 * the moment of maximizing, clamped into the area only if the
 * area has shrunk or moved since (a no-op clamp when the area is
 * unchanged, so restore is exact). Pure. */
export function restoredFloatingGeometryInArea<T extends FloatingGeometry>(saved: T, area: DesktopArea): T {
  return clampFloatingGeometryToArea(saved, area);
}

/** Convert a page-space geometry into desktop-area space (the
 * coordinate space an engine's floating positions use: origin at
 * the area's top-left corner). Size is unchanged. Pure. */
export function desktopSpaceGeometry<T extends FloatingGeometry>(geometry: T, area: DesktopArea): T {
  return { ...geometry, x: geometry.x - area.left, y: geometry.y - area.top };
}

/** Convert a desktop-area-space geometry into page space (the
 * space a measured bounding box uses). Size is unchanged. Pure. */
export function pageSpaceGeometry<T extends FloatingGeometry>(geometry: T, area: DesktopArea): T {
  return { ...geometry, x: geometry.x + area.left, y: geometry.y + area.top };
}

/** The self-correcting maximize step (0.8.4): a maximize attempt
 * requested `requested` (in the engine's own coordinates) and the
 * panel's LIVE overlay then measured `measuredOverlay` in page
 * coordinates — but the target is the desktop `area` box, and on
 * a hosted copy the two can disagree (the element a host measures
 * as "the desktop area" is not always the element the engine
 * positions overlays against: chrome between them shifts the
 * rendered box off the measured one, which is how 0.8.3's fill —
 * exact in the space preview — landed ~24px above the desktop
 * area and ~142px short of its bottom on the hosted demo). The
 * correction assumes the engine's mapping is a constant offset +
 * size delta between requested and rendered geometry (true for a
 * positioned overlay in an untransformed layout): shifting the
 * request by the measured error makes the rendered box land
 * exactly on the target. Applied once, from a fresh measurement,
 * it converges by construction — and when the first attempt was
 * already exact, every delta is 0 and the request comes back
 * unchanged. Pure. */
export function correctedFloatingGeometry<T extends FloatingGeometry>(requested: T, measuredOverlay: FloatingGeometry, area: DesktopArea): T {
  return {
    ...requested,
    x: requested.x + (area.left - measuredOverlay.x),
    y: requested.y + (area.top - measuredOverlay.y),
    width: Math.max(0, requested.width + (area.width - measuredOverlay.width)),
    height: Math.max(0, requested.height + (area.height - measuredOverlay.height)),
  };
}

/** The maximize REQUEST for a target desktop-area box, in the
 * engine's own coordinates (0.8.5): the target is the VISIBLE
 * desktop area (the element the user sees as the desktop), while
 * the engine positions overlays against its own shell — and on a
 * hosted copy the shell's box can extend ABOVE the visible area
 * (the live demo measured the maximized panel's left / right /
 * bottom within 1px of the desktop area but its top exactly 24px
 * above it, height 24px over: the fill had targeted the shell
 * box, so the correction compared the live overlay against the
 * shell, saw an exact match, and never moved the top edge). The
 * request is therefore the target box converted through the
 * ENGINE area's origin — when the two boxes coincide this is the
 * plain {0, 0, width, height} fill; when the shell sits above
 * the visible area the request starts that far DOWN inside the
 * shell, so the rendered top lands on the visible area's top.
 * Pure. */
export function maximizedRequestGeometry(targetArea: DesktopArea, engineArea: DesktopArea): FloatingGeometry {
  return desktopSpaceGeometry(maximizedFloatingGeometryInArea(targetArea), engineArea);
}

/** Whether a measured overlay box already IS the target area box,
 * every edge within `tolerancePx` (0.8.5) — the maximize
 * correction loop's stop condition. The TOP edge is checked
 * exactly like the other three: a panel 24px too high with the
 * other edges flush does NOT match. Pure. */
export function floatingGeometryMatchesArea(measuredOverlay: FloatingGeometry, area: DesktopArea, tolerancePx = 1): boolean {
  return (
    Math.abs(measuredOverlay.x - area.left) <= tolerancePx &&
    Math.abs(measuredOverlay.y - area.top) <= tolerancePx &&
    Math.abs(measuredOverlay.width - area.width) <= tolerancePx &&
    Math.abs(measuredOverlay.height - area.height) <= tolerancePx
  );
}

/** One step of the maximize correction LOOP (0.8.5): null when
 * the live overlay already matches the target area box (stop —
 * nothing moves), otherwise the next request, corrected from the
 * LAST request by the measured error on every edge, top
 * included. The caller re-anchors, re-measures on the next
 * frame, and steps again (bounded): a constant mapping error
 * converges in one step, and a non-linear one (an engine clamp,
 * a title-bar height added to the overlay, a bottom anchor)
 * converges over the following steps instead of leaving the
 * residual on whichever edge the single 0.8.4 correction could
 * not move. Pure. */
export function nextMaximizeCorrection<T extends FloatingGeometry>(requested: T, measuredOverlay: FloatingGeometry, targetArea: DesktopArea, tolerancePx = 1): T | null {
  if (floatingGeometryMatchesArea(measuredOverlay, targetArea, tolerancePx)) return null;
  return correctedFloatingGeometry(requested, measuredOverlay, targetArea);
}

// --------------------------------- maximize session + resize (0.8.6)
// A floating maximize is a SESSION: the panel's id, the EXACT
// geometry Restore returns it to (captured at the moment of
// maximizing, in desktop-area space), and the desktop area's size
// at capture. Through 0.8.5 the fill was computed ONCE from that
// session's area and never re-applied: closing the data tree (or
// resizing the window) widened the shell, and the maximized panel
// kept its old width — the live demo measured the panel at ~1250
// wide against a shell widened to ~1563. The session rules below
// are what a host drives on container resize:
//
//   - `remaximizedRequest` — while the session is live, EVERY
//     container resize re-derives the fill from the CURRENT shell
//     box, so the maximized panel tracks the shell on all four
//     edges (it is `maximizedRequestGeometry` over the fresh
//     boxes: when the shell fills its container, target and
//     engine area are the same box and the request is the plain
//     {0, 0, width, height} fill of the NEW box).
//   - `sessionRestoreGeometry` — Restore is unaffected by any
//     number of resizes: it returns the captured geometry
//     EXACTLY while the area's size is the size at capture, and
//     clamps it into the area only when the area has a DIFFERENT
//     size at restore time (the panel still lands fully inside
//     the desktop it returns to; its size is never changed).
//   - neither direction ever writes the panel's saved geometry:
//     the session is held by the caller for the duration of the
//     maximized state, exactly as before. Pure.

/** One floating-maximize session (0.8.6): which panel is
 * maximized, the exact geometry Restore returns it to (in
 * desktop-area space, captured at maximize time), and the
 * desktop area's size at capture. */
export interface FloatingMaximizeSession {
  panelId: string;
  restore: FloatingGeometry;
  areaWidth: number;
  areaHeight: number;
}

/** Open a maximize session: capture the panel's pre-maximize
 * geometry (desktop-area space) and the area's size at capture. */
export function floatingMaximizeSession(panelId: string, restore: FloatingGeometry, area: FloatingViewport): FloatingMaximizeSession {
  return { panelId, restore: { ...restore }, areaWidth: area.width, areaHeight: area.height };
}

/** The fill request for a live session against the CURRENT
 * boxes (0.8.6): re-derived on every container resize, so a
 * maximized panel tracks the shell box it must fill — the data
 * tree closing beside it widens the shell and the panel widens
 * with it, on all four edges. Pure. */
export function remaximizedRequest(session: FloatingMaximizeSession, targetArea: DesktopArea, engineArea: DesktopArea): FloatingGeometry {
  void session;
  return maximizedRequestGeometry(targetArea, engineArea);
}

/** Whether the desktop area's size differs from the size the
 * session captured at maximize time (0.8.6) — the one condition
 * under which Restore clamps instead of returning the captured
 * geometry unchanged. Pure. */
export function sessionAreaResized(session: FloatingMaximizeSession, area: FloatingViewport): boolean {
  return area.width !== session.areaWidth || area.height !== session.areaHeight;
}

/** The geometry Restore returns the session's panel to, in
 * desktop-area space (0.8.6): the EXACT captured geometry while
 * the area still has its capture size — any resizes in between
 * (each re-applied to the fill by `remaximizedRequest`) leave
 * it untouched — and the captured geometry clamped into the
 * area, via a page-space round trip against the current area,
 * only when the area's size at restore time differs from the
 * capture size. Pure. */
export function sessionRestoreGeometry(session: FloatingMaximizeSession, area: DesktopArea): FloatingGeometry {
  if (!sessionAreaResized(session, area)) return { ...session.restore };
  return desktopSpaceGeometry(restoredFloatingGeometryInArea(pageSpaceGeometry(session.restore, area), area), area);
}

// --------------------------------------------- close all / close others
// The target sets for the bulk closes (0.8.2), as pure functions
// over the open panel ids, in open order. Every entry point — the
// View menu's "Close all panels", the Data Tree's "Open forms"
// Close all, a tab's right-click "Close others" / "Close all" —
// resolves its target set here and then closes each id through
// the facade's closePanel, so a bulk close produces exactly the
// per-panel close's activity entries and state cleanup, and the
// open-forms list empties by construction.

/** Close-all's target set: every open panel id, in open order.
 * Returns a fresh array; the input is never mutated. */
export function panelIdsForCloseAll(openPanelIds: readonly string[]): string[] {
  return [...openPanelIds];
}

/** Close-others' target set: every open panel id except the one
 * being kept (the tab the context menu was opened on), in open
 * order. A keep id that is not open keeps nothing — every open
 * panel is a target. Returns a fresh array; the input is never
 * mutated. */
export function panelIdsForCloseOthers(openPanelIds: readonly string[], keepPanelId: string): string[] {
  return openPanelIds.filter((id) => id !== keepPanelId);
}

// --------------------------------------------- hierarchy title (forms)
// A form panel's header shows its hierarchy — entity › record — as
// clickable segments. Dockview titles are flat tab labels, so the
// breadcrumb is the library's own header content, built on the panel
// header: each segment names a level, and clicking a level navigates
// up to / brings forward that level.

export interface HierarchySegment {
  /** "entity" — the level up (the entity's list / panel);
   * "record" — this form's own record. */
  level: "entity" | "record";
  label: string;
}

export function formHierarchy(entityLabel: string, recordTitle: string): HierarchySegment[] {
  return [
    { level: "entity", label: entityLabel },
    { level: "record", label: recordTitle },
  ];
}

/** The breadcrumb as it renders in a header: "Entity › Record". */
export function hierarchyTitle(segments: readonly HierarchySegment[]): string {
  return segments.map((s) => s.label).join(" › ");
}

// ------------------------------------------------- front / z-order
// The front rule (0.8.4): a panel that is OPENED — newly added or
// focused through an open path — comes to the FRONT of the
// floating z-order and becomes the active panel; it never opens
// behind a panel that was already there. The z-order is kept as a
// list of panel ids, back to front (the LAST id is the front-most
// panel): opening or focusing a panel moves its id to the end.
// Restore applies the same rule to the saved active panel, so the
// panel that was active when the layout was saved is the front
// panel after a reload. Pure.

export function bringPanelToFront(zOrder: readonly string[], panelId: string): string[] {
  if (!panelId) return [...zOrder];
  return [...zOrder.filter((id) => id !== panelId), panelId];
}

/** The front-most panel in a z-order (the last id), or null when
 * no panel is open. */
export function frontPanelId(zOrder: readonly string[]): string | null {
  return zOrder.length > 0 ? zOrder[zOrder.length - 1]! : null;
}

// --------------------------------------------------------- keyboard
// The keyboard layer rides the engine's focus events: focus order is
// the panels' own order (no roving tabindex), and Escape closes the
// ACTIVE panel. Escape closes it regardless of which field inside
// the panel has focus (0.8.4) — focus inside a form input or
// textarea does not swallow it; the only things that take Escape
// first are Ask (when open) and an open overlay (a menu, a dialog,
// or the engine's own context-menu popover), whose own Escape
// handling runs instead.

export function escapeClosesPanel(args: { overlayOpen: boolean; askOpen: boolean; activePanelId: string | null }): boolean {
  if (args.overlayOpen || args.askOpen) return false;
  return args.activePanelId != null && args.activePanelId !== "";
}

// ------------------------------------------------- header actions
// The panel header's declared action set, in order. The framework
// provides the chrome (tab, close cross, group maximize/restore);
// the library's own controls render in the framework's header-action
// slot. `own` actions are the library's; `framework` actions are
// driven through the engine's panel API, never re-implemented.

export interface PanelHeaderAction {
  action: "back" | "dockLeft" | "dockRight" | "undock" | "editQuery" | "refresh" | "export" | "maximize" | "close";
  label: string;
  providedBy: "library" | "framework";
}

export const PANEL_HEADER_ACTIONS: PanelHeaderAction[] = [
  { action: "back", label: "Back", providedBy: "library" },
  { action: "dockLeft", label: "Dock left", providedBy: "library" },
  { action: "dockRight", label: "Dock right", providedBy: "library" },
  { action: "undock", label: "Undock", providedBy: "library" },
  { action: "editQuery", label: "Edit query", providedBy: "library" },
  { action: "refresh", label: "Refresh", providedBy: "library" },
  { action: "export", label: "Export", providedBy: "library" },
  { action: "maximize", label: "Maximize / restore", providedBy: "framework" },
  { action: "close", label: "Close", providedBy: "framework" },
];

// ------------------------------------------- hierarchy navigation
// What clicking a hierarchy segment does: the entity level navigates
// UP (the entity opens as its own panel / comes forward); the record
// level brings THIS form forward (focus, never a duplicate).

export type HierarchySegmentAction = "open-entity" | "focus-form";

export function hierarchySegmentAction(segment: HierarchySegment): HierarchySegmentAction {
  return segment.level === "entity" ? "open-entity" : "focus-form";
}

// ------------------------------------------------------ focus order
// The panels' focus order is their layout order — visible panels
// only, in the order the layout lists them. The keyboard layer and
// the framework's focus events both ride this order; there is no
// separate tab sequence to maintain.

export function panelFocusOrder(panels: readonly { id: string; visible: boolean }[]): string[] {
  return panels.filter((p) => p.visible).map((p) => p.id);
}

// ------------------------------------------------- docked grid rule
// How the builder places panels in the docked / desktop grid: a
// two-column arrangement filled column-wise. Panel 0 stands alone;
// panel 1 opens the second column (right of panel 0); every later
// panel stacks BELOW the panel two back — in its own column. The
// rule only ever references an earlier panel in the same column,
// so building any number of panels yields exactly two balanced
// columns of top-level groups: no panel ever splits another
// panel's cell sideways, and no group is squeezed into a sliver.

export interface DockedPanelPosition {
  direction: "right" | "below";
  /** Index (into the visible panel list) of the panel to place
   * relative to — always an earlier panel in the same column. */
  referenceIndex: number;
}

export function dockedPanelPosition(index: number): DockedPanelPosition | null {
  if (index <= 0) return null;
  if (index === 1) return { direction: "right", referenceIndex: 0 };
  return { direction: "below", referenceIndex: index - 2 };
}
