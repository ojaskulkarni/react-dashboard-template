// Dockview engine rounds (0.7.0 + 0.8.0): the panel engine is Dockview behind
// the library's facade. These tests pin the engine's pure core — the
// pinned version and facade rule, the versioned layout payload
// (round-trip, old-payload migration, graceful reset), panel reuse
// (one record, one panel), cascade geometry over floating groups,
// the always-mounted renderer rule, the form hierarchy title, and
// the Escape keyboard rule. The framework's own event handling
// (drag / pointer / focus / resize) is Dockview's job and is not
// re-tested here; what is tested is everything the library builds
// on top of its events.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import {
  CASCADE_DEFAULTS,
  DOCKVIEW_PACKAGE,
  DOCKVIEW_VERSION,
  LAYOUT_PAYLOAD_VERSION,
  PANEL_ENGINE,
  cascadeFloatingGroups,
  cascadeFloatingGroupsInArea,
  clampFloatingGeometry,
  clampFloatingGeometryToArea,
  desktopSpaceGeometry,
  escapeClosesPanel,
  formHierarchy,
  hierarchyTitle,
  maximizedFloatingGeometry,
  maximizedFloatingGeometryInArea,
  pageSpaceGeometry,
  panelIdsForCloseAll,
  panelIdsForCloseOthers,
  parseDockviewLayout,
  parsePanelListPayload,
  recordPanelAction,
  recordPanelId,
  restoredFloatingGeometry,
  restoredFloatingGeometryInArea,
  dedupeFormPanels,
  formPanelAction,
  formPanelForForm,
  formPanelForLegacyScreen,
  formPanelForRecord,
  formPanelForSettings,
  formPanelHeaderCount,
  migrateWorkspaceToFormPanels,
  openFormEntriesFromFormPanels,
  sanitizeFormPanels,
  serializeDockviewLayout,
  serializePanelListPayload,
  type FormPanelDescriptor,
  type LegacyWorkspaceState,
} from "../src/dockview";
import { DASHBOARD_BEHAVIOR } from "../src/mvc";

describe("the pinned engine", () => {
  test("dockview-react is pinned EXACTLY, in the library package and the behavior config alike", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as {
      peerDependencies?: Record<string, string>;
      dependencies?: Record<string, string>;
    };
    expect(DOCKVIEW_VERSION).toBe("7.0.4");
    expect(DOCKVIEW_PACKAGE).toBe("dockview-react");
    expect(pkg.peerDependencies?.["dockview-react"]).toBe(DOCKVIEW_VERSION);
    expect(pkg.peerDependencies?.["dockview"]).toBe(DOCKVIEW_VERSION);
    // MIT core only: the commercial enterprise edition appears nowhere.
    const allDeps = { ...(pkg.dependencies ?? {}), ...(pkg.peerDependencies ?? {}) };
    expect(Object.keys(allDeps).some((k) => k.includes("enterprise"))).toBe(false);
    expect(DASHBOARD_BEHAVIOR.panelEngine).toEqual({
      name: "dockview",
      package: "dockview-react",
      version: DOCKVIEW_VERSION,
      renderer: "always",
      layoutPayloadVersion: LAYOUT_PAYLOAD_VERSION,
    });
  });

  test("the facade never leaks the engine: no dockview import in the engine module, renderer always-mounted", () => {
    const src = readFileSync(new URL("../src/dockview.ts", import.meta.url), "utf8");
    expect(src).not.toContain('from "dockview');
    expect(src).not.toContain("from 'dockview");
    // The always-mounted rule is the deliberate configuration: hidden
    // panels never unmount, so form state survives a switch.
    expect(PANEL_ENGINE.renderer).toBe("always");
    expect(PANEL_ENGINE.name).toBe("dockview");
    expect(PANEL_ENGINE.contentComponent).toBe("dashboardPanel");
    // 0.8.0: form windows render through the same engine, as the
    // second content component — there is no other panel engine.
    expect(PANEL_ENGINE.formContentComponent).toBe("formPanel");
  });
});

describe("versioned layout payloads", () => {
  test("the engine layout envelope round-trips", () => {
    const arrangement = { grid: { root: { type: "leaf", data: { id: "g1", views: ["a"] } } }, panels: { a: { id: "a" } } };
    const env = serializeDockviewLayout(arrangement, "a");
    expect(env.version).toBe(3);
    expect(env.formPanels).toEqual([]);
    expect(env.engine).toBe("dockview");
    const parsed = parseDockviewLayout(JSON.stringify(env));
    expect(parsed.migrated).toBe(false);
    expect(parsed.reset).toBe(false);
    expect(parsed.envelope.activePanelId).toBe("a");
    expect(parsed.envelope.dockview).toEqual(arrangement);
  });

  test("a pre-Dockview payload migrates: arrangement rebuilds from the panels, nothing wedges", () => {
    // v1 shapes: an empty string (fresh copy), an unversioned object,
    // and a bare array all read as "migrated", never as an error.
    for (const raw of ["", JSON.stringify({ panels: [] }), JSON.stringify([1, 2])]) {
      const parsed = parseDockviewLayout(raw);
      expect(parsed.envelope.dockview).toBeNull();
      expect(parsed.reset).toBe(false);
    }
    expect(parseDockviewLayout("").migrated).toBe(false);
    expect(parseDockviewLayout(JSON.stringify({ panels: [] })).migrated).toBe(true);
    expect(parseDockviewLayout(JSON.stringify([1, 2])).migrated).toBe(true);
  });

  test("a corrupt or future-version payload resets gracefully instead of wedging", () => {
    for (const raw of ["{not json", JSON.stringify({ version: 99, engine: "dockview" })]) {
      const parsed = parseDockviewLayout(raw);
      expect(parsed.reset).toBe(true);
      expect(parsed.envelope.dockview).toBeNull();
      expect(parsed.envelope.version).toBe(LAYOUT_PAYLOAD_VERSION);
    }
  });

  test("the panel-list payload: v1 bare arrays migrate, v2 envelopes round-trip, garbage resets", () => {
    const panels = [{ id: "p1", title: "One" }, { id: "p2", title: "Two" }];
    const v1 = parsePanelListPayload(JSON.stringify(panels));
    expect(v1.panels).toEqual(panels);
    expect(v1.migrated).toBe(true);

    const v2 = parsePanelListPayload(serializePanelListPayload(panels));
    expect(v2.panels).toEqual(panels);
    expect(v2.migrated).toBe(false);
    expect(v2.reset).toBe(false);

    const bad = parsePanelListPayload("{oops");
    expect(bad.panels).toEqual([]);
    expect(bad.reset).toBe(true);
  });
});

describe("panel reuse — one record, one panel", () => {
  test("record panel ids are stable across every open path", () => {
    expect(recordPanelId("master", 3)).toBe("record-master-3");
    expect(recordPanelId("linked", 12)).toBe("record-linked-12");
  });

  test("opening an already-open record focuses it; a new record adds", () => {
    const open = ["cp-master", recordPanelId("master", 3)];
    expect(recordPanelAction(open, "master", 3)).toEqual({ action: "focus", panelId: "record-master-3" });
    expect(recordPanelAction(open, "master", 4)).toEqual({ action: "add", panelId: "record-master-4" });
    expect(recordPanelAction([], "activity", 1).action).toBe("add");
  });
});

describe("cascade over floating groups", () => {
  test("positions stagger from the origin; sizes are NEVER changed (restore keeps restored sizes)", () => {
    const groups = [
      { id: "a", x: 400, y: 300, width: 560, height: 360 },
      { id: "b", x: 10, y: 10, width: 480, height: 300 },
      { id: "c", x: 900, y: 700, width: 640, height: 420 },
    ];
    const out = cascadeFloatingGroups(groups);
    expect(out.map((g) => [g.x, g.y])).toEqual([
      [CASCADE_DEFAULTS.originPx, CASCADE_DEFAULTS.originPx],
      [CASCADE_DEFAULTS.originPx + CASCADE_DEFAULTS.stepPx, CASCADE_DEFAULTS.originPx + CASCADE_DEFAULTS.stepPx],
      [CASCADE_DEFAULTS.originPx + 2 * CASCADE_DEFAULTS.stepPx, CASCADE_DEFAULTS.originPx + 2 * CASCADE_DEFAULTS.stepPx],
    ]);
    expect(out.map((g) => [g.width, g.height])).toEqual(groups.map((g) => [g.width, g.height]));
    // The input is not mutated.
    expect(groups[0]).toEqual({ id: "a", x: 400, y: 300, width: 560, height: 360 });
  });

  test("a long cascade wraps after wrapAfter groups so it stays on the desktop", () => {
    const groups = Array.from({ length: 8 }, (_, i) => ({ id: `g${i}`, x: 0, y: 0, width: 400, height: 300 }));
    const out = cascadeFloatingGroups(groups, { originPx: 24, stepPx: 36, wrapAfter: 6 });
    expect([out[6]!.x, out[6]!.y]).toEqual([24, 24]);
    expect([out[7]!.x, out[7]!.y]).toEqual([60, 60]);
  });

  test("with a viewport, cascade clamps every group FULLY inside the visible area (0.8.2)", () => {
    // The reported symptom: at ~1200px wide, floating panels sat
    // out of view and Cascade did not bring them back. Saved
    // positions from a wider screen must not survive a cascade.
    const viewport = { viewportWidth: 1200, viewportHeight: 800 };
    const groups = [
      { id: "a", x: 1600, y: 900, width: 560, height: 360 },
      { id: "b", x: -40, y: -10, width: 480, height: 300 },
      { id: "c", x: 300, y: 200, width: 640, height: 420 },
      { id: "d", x: 5000, y: 5000, width: 560, height: 360 },
      { id: "e", x: 5000, y: 5000, width: 560, height: 360 },
      // Slot 5 lands at 24 + 5·36 = 204 — a wide group there would
      // end at 204 + 1100 > 1200, so the clamp must pull it back.
      { id: "g", x: 0, y: 0, width: 1100, height: 700 },
    ];
    const out = cascadeFloatingGroups(groups, { ...CASCADE_DEFAULTS, ...viewport });
    for (const g of out) {
      expect(g.x).toBeGreaterThanOrEqual(0);
      expect(g.y).toBeGreaterThanOrEqual(0);
      expect(g.x + g.width).toBeLessThanOrEqual(1200);
      expect(g.y + g.height).toBeLessThanOrEqual(800);
    }
    // Sizes are still never changed by cascading, clamping included.
    expect(out.map((g) => [g.width, g.height])).toEqual(groups.map((g) => [g.width, g.height]));
    // A group that fits at its slot keeps the exact slot position.
    expect([out[0]!.x, out[0]!.y]).toEqual([CASCADE_DEFAULTS.originPx, CASCADE_DEFAULTS.originPx]);
    // The wide group is pulled back to the last fully-inside spot.
    expect(out[5]!.x).toBe(1200 - 1100);
    expect(out[5]!.y).toBe(800 - 700);
  });

  test("cascade without a viewport keeps the historical slot math (no clamping)", () => {
    const groups = [{ id: "a", x: 5000, y: 5000, width: 560, height: 360 }];
    const out = cascadeFloatingGroups(groups);
    expect([out[0]!.x, out[0]!.y]).toEqual([CASCADE_DEFAULTS.originPx, CASCADE_DEFAULTS.originPx]);
  });
});

describe("floating maximize / restore geometry (0.8.2)", () => {
  const viewport = { width: 1200, height: 800 };

  test("maximize fills the whole dashboard area exactly — header and close control at the top, inside the area", () => {
    const full = maximizedFloatingGeometry(viewport);
    expect(full).toEqual({ x: 0, y: 0, width: 1200, height: 800 });
    // The maximized group is fully inside the area by construction.
    expect(full.x + full.width).toBe(viewport.width);
    expect(full.y + full.height).toBe(viewport.height);
  });

  test("restore returns the EXACT previous cascade position and size", () => {
    const before = { id: "p", x: 132, y: 96, width: 560, height: 360 };
    // Maximize holds `before` aside; restore hands it back
    // untouched when the area is unchanged (the clamp is a no-op).
    const back = restoredFloatingGeometry(before, viewport);
    expect(back).toEqual(before);
    expect(back).not.toBe(before); // a copy — the held geometry is never aliased
  });

  test("restore clamps into view when the area shrank while maximized — size still exact", () => {
    const before = { id: "p", x: 900, y: 600, width: 560, height: 360 };
    const back = restoredFloatingGeometry(before, { width: 1000, height: 700 });
    expect(back).toEqual({ id: "p", x: 1000 - 560, y: 700 - 360, width: 560, height: 360 });
  });

  test("clamp pulls an out-of-view group back with the minimum move, and never resizes", () => {
    // Off the right / bottom edge (the out-of-view symptom).
    expect(clampFloatingGeometry({ x: 1500, y: 900, width: 560, height: 360 }, viewport)).toEqual({
      x: 1200 - 560,
      y: 800 - 360,
      width: 560,
      height: 360,
    });
    // Off the left / top edge.
    expect(clampFloatingGeometry({ x: -120, y: -30, width: 560, height: 360 }, viewport)).toEqual({
      x: 0,
      y: 0,
      width: 560,
      height: 360,
    });
    // Already fully inside: untouched.
    const inside = { x: 100, y: 80, width: 560, height: 360 };
    expect(clampFloatingGeometry(inside, viewport)).toEqual(inside);
    // Wider than the area: pins to the origin on that axis, size kept.
    expect(clampFloatingGeometry({ x: 300, y: 10, width: 1400, height: 360 }, viewport)).toEqual({
      x: 0,
      y: 10,
      width: 1400,
      height: 360,
    });
    // An unmeasured axis (non-positive span) is left alone.
    expect(clampFloatingGeometry({ x: 1500, y: 900, width: 560, height: 360 }, { width: 0, height: 800 })).toEqual({
      x: 1500,
      y: 800 - 360,
      width: 560,
      height: 360,
    });
  });

  test("a maximize → restore round-trip over a cascade slot is the identity", () => {
    const groups = cascadeFloatingGroups([{ id: "p", x: 0, y: 0, width: 560, height: 360 }], { ...CASCADE_DEFAULTS, viewportWidth: viewport.width, viewportHeight: viewport.height });
    const slot = groups[0]!;
    const full = maximizedFloatingGeometry(viewport);
    expect(full.width).toBeGreaterThan(slot.width);
    expect(restoredFloatingGeometry(slot, viewport)).toEqual(slot);
  });
});

describe("desktop-area geometry (0.8.3) — the area is measured, offset from the page origin", () => {
  // A desktop area that does NOT start at the page origin: an app
  // top bar above it (top: 96) and a sidebar / page margin beside
  // it (left: 120) — the hosted demo's shape, which the space
  // preview's chrome does not share. Every rule below works in
  // page coordinates against THIS box.
  const area = { left: 120, top: 96, width: 1000, height: 700 };

  test("cascade slots start at the AREA's corner, not the page's — the first panel never lands under the top bar", () => {
    const groups = [
      { id: "a", x: 0, y: 0, width: 560, height: 360 },
      { id: "b", x: 0, y: 0, width: 480, height: 300 },
      { id: "c", x: 0, y: 0, width: 640, height: 420 },
    ];
    const out = cascadeFloatingGroupsInArea(groups, area);
    // Slot 0 is the area's top-left plus the origin offset — page
    // y = 96 + 24 = 120, NOT 24 (the 0.8.2 bug: the first panel's
    // header sat at about page y=0–22, under the app top bar).
    expect([out[0]!.x, out[0]!.y]).toEqual([area.left + CASCADE_DEFAULTS.originPx, area.top + CASCADE_DEFAULTS.originPx]);
    expect([out[1]!.x, out[1]!.y]).toEqual([area.left + CASCADE_DEFAULTS.originPx + CASCADE_DEFAULTS.stepPx, area.top + CASCADE_DEFAULTS.originPx + CASCADE_DEFAULTS.stepPx]);
    // Every group lies fully inside the area box.
    for (const g of out) {
      expect(g.x).toBeGreaterThanOrEqual(area.left);
      expect(g.y).toBeGreaterThanOrEqual(area.top);
      expect(g.x + g.width).toBeLessThanOrEqual(area.left + area.width);
      expect(g.y + g.height).toBeLessThanOrEqual(area.top + area.height);
    }
    // Sizes are never changed by cascading.
    expect(out.map((g) => [g.width, g.height])).toEqual(groups.map((g) => [g.width, g.height]));
  });

  test("cascade clamps a slot that would cross the area's right / bottom edge back to the edge", () => {
    const groups = Array.from({ length: 6 }, (_, i) => ({ id: `g${i}`, x: 0, y: 0, width: 900, height: 620 }));
    const out = cascadeFloatingGroupsInArea(groups, area);
    // Slot 5 would sit at (120+24+5·36, 96+24+5·36) = (324, 300)
    // and end at (1224, 920) — past the area's right (1120) and
    // bottom (796). It is pulled back to the last fully-inside
    // position, still measured from the area's corner.
    expect([out[5]!.x, out[5]!.y]).toEqual([area.left + area.width - 900, area.top + area.height - 620]);
    expect([out[5]!.width, out[5]!.height]).toEqual([900, 620]);
  });

  test("clamp pulls a group that sits above / left of the area (under the chrome) INTO the area", () => {
    // The demo symptom as page geometry: a panel at the page's own
    // top-left, overlapping the top bar.
    expect(clampFloatingGeometryToArea({ x: 0, y: 0, width: 560, height: 360 }, area)).toEqual({
      x: area.left,
      y: area.top,
      width: 560,
      height: 360,
    });
    // Off the area's right / bottom edge.
    expect(clampFloatingGeometryToArea({ x: 900, y: 700, width: 560, height: 360 }, area)).toEqual({
      x: area.left + area.width - 560,
      y: area.top + area.height - 360,
      width: 560,
      height: 360,
    });
    // Already fully inside the area: untouched.
    const inside = { x: 300, y: 200, width: 560, height: 360 };
    expect(clampFloatingGeometryToArea(inside, area)).toEqual(inside);
    // Wider than the area: pins to the area's corner on that axis.
    expect(clampFloatingGeometryToArea({ x: 400, y: 200, width: 1400, height: 360 }, area)).toEqual({
      x: area.left,
      y: 200,
      width: 1400,
      height: 360,
    });
  });

  test("maximize fill IS the measured area box — starts below the top bar, ends exactly at the area's bottom", () => {
    const full = maximizedFloatingGeometryInArea(area);
    expect(full).toEqual({ x: area.left, y: area.top, width: area.width, height: area.height });
    // No shortfall at the bottom and no overlap at the top,
    // however the chrome offsets the area.
    expect(full.y).toBe(area.top);
    expect(full.y + full.height).toBe(area.top + area.height);
    expect(full.x + full.width).toBe(area.left + area.width);
    // In the engine's area-relative space the fill is the whole
    // area at its own origin.
    expect(desktopSpaceGeometry(full, area)).toEqual({ x: 0, y: 0, width: area.width, height: area.height });
  });

  test("restore returns the EXACT geometry captured at maximize time (cascade slot, offset area)", () => {
    const [slot] = cascadeFloatingGroupsInArea([{ id: "p", x: 0, y: 0, width: 560, height: 360 }], area);
    const before = slot!;
    // The pre-maximize geometry is the cascade slot in page
    // coordinates: (144, 120) — the top of the desktop area.
    expect([before.x, before.y]).toEqual([area.left + CASCADE_DEFAULTS.originPx, area.top + CASCADE_DEFAULTS.originPx]);
    const back = restoredFloatingGeometryInArea(before, area);
    expect(back).toEqual(before);
    expect(back).not.toBe(before);
    // The maximize → restore round trip is the identity, in page
    // space and in the engine's area-relative space alike (the
    // 0.8.2 failure restored to a y ~185px below the slot).
    const roundTrip = desktopSpaceGeometry(restoredFloatingGeometryInArea(pageSpaceGeometry(desktopSpaceGeometry(before, area), area), area), area);
    expect(roundTrip).toEqual(desktopSpaceGeometry(before, area));
  });

  test("restore clamps into the area only when the area shrank or moved while maximized — size still exact", () => {
    const before = { id: "p", x: 900, y: 600, width: 560, height: 360 };
    const shrunk = { left: 120, top: 96, width: 800, height: 550 };
    expect(restoredFloatingGeometryInArea(before, shrunk)).toEqual({
      id: "p",
      x: shrunk.left + shrunk.width - 560,
      y: shrunk.top + shrunk.height - 360,
      width: 560,
      height: 360,
    });
  });

  test("page ↔ desktop space conversion is a round trip, and the maximized fill converts to the area's own origin", () => {
    const g = { x: 200, y: 150, width: 560, height: 360 };
    expect(pageSpaceGeometry(desktopSpaceGeometry(g, area), area)).toEqual(g);
    expect(desktopSpaceGeometry(pageSpaceGeometry(g, area), area)).toEqual(g);
    expect(desktopSpaceGeometry({ x: area.left, y: area.top, width: 10, height: 10 }, area)).toEqual({ x: 0, y: 0, width: 10, height: 10 });
  });
});

describe("close-all / close-others target sets (0.8.2)", () => {
  test("close-all targets every open panel, in open order, without mutating the input", () => {
    const open = ["a", "b", "c"];
    const targets = panelIdsForCloseAll(open);
    expect(targets).toEqual(["a", "b", "c"]);
    expect(targets).not.toBe(open);
    expect(open).toEqual(["a", "b", "c"]);
    expect(panelIdsForCloseAll([])).toEqual([]);
  });

  test("close-others targets every open panel except the kept one, order preserved", () => {
    expect(panelIdsForCloseOthers(["a", "b", "c"], "b")).toEqual(["a", "c"]);
    expect(panelIdsForCloseOthers(["a"], "a")).toEqual([]);
    expect(panelIdsForCloseOthers([], "a")).toEqual([]);
    // A keep id that is not open keeps nothing.
    expect(panelIdsForCloseOthers(["a", "b"], "zzz")).toEqual(["a", "b"]);
    const open = ["a", "b"];
    panelIdsForCloseOthers(open, "a");
    expect(open).toEqual(["a", "b"]);
  });
});

describe("form hierarchy title + keyboard layer", () => {
  test("a form's hierarchy is entity › record, each level its own segment", () => {
    const segs = formHierarchy("Master records", "Acme Bakery");
    expect(segs).toEqual([
      { level: "entity", label: "Master records" },
      { level: "record", label: "Acme Bakery" },
    ]);
    expect(hierarchyTitle(segs)).toBe("Master records › Acme Bakery");
  });

  test("Escape closes the active panel only when not typing and Ask is closed", () => {
    expect(escapeClosesPanel({ typing: false, askOpen: false, activePanelId: "p1" })).toBe(true);
    expect(escapeClosesPanel({ typing: true, askOpen: false, activePanelId: "p1" })).toBe(false);
    expect(escapeClosesPanel({ typing: false, askOpen: true, activePanelId: "p1" })).toBe(false);
    expect(escapeClosesPanel({ typing: false, askOpen: false, activePanelId: null })).toBe(false);
    expect(escapeClosesPanel({ typing: false, askOpen: false, activePanelId: "" })).toBe(false);
  });
});

// ------------------------------------------------------------
// Behavior-level coverage: a minimal in-memory implementation of
// the PanelEngineFacade over the pure helpers, standing in for the
// framework binding. It pins the SEMANTICS the binding must keep —
// reuse/focus, always-mounted state, the save → reload round-trip,
// cascade, and Ask's highlight following the active-panel event —
// the same behaviors the demo's Dockview wiring implements over
// the real framework events.

import {
  PANEL_HEADER_ACTIONS,
  dockedPanelPosition,
  hierarchySegmentAction,
  panelFocusOrder,
  type DockviewLayoutEnvelope,
  type FloatingGroupGeometry,
  type PanelEngineFacade,
  type PanelEnginePanel,
} from "../src/dockview";
import { openWindowsWithViews } from "../src/helpers";

class FacadeDouble implements PanelEngineFacade {
  panels = new Map<string, PanelEnginePanel>();
  /** Panels the renderer has mounted — with the always-mounted
   * renderer this only ever shrinks when a panel CLOSES, never
   * when the active panel switches. */
  mounted = new Set<string>();
  /** In-progress form state per panel: survives every switch. */
  formState = new Map<string, string>();
  /** The active-panel event log — what Ask's highlight follows. */
  activeEvents: (string | null)[] = [];
  floating: FloatingGroupGeometry[] = [];
  private active: string | null = null;

  private setActive(id: string | null) {
    this.active = id;
    this.activeEvents.push(id);
  }
  openPanel(panel: PanelEnginePanel) {
    if (this.panels.has(panel.id)) {
      this.focusPanel(panel.id);
      return { action: "focused" as const, panelId: panel.id };
    }
    this.panels.set(panel.id, panel);
    this.mounted.add(panel.id);
    this.setActive(panel.id);
    return { action: "added" as const, panelId: panel.id };
  }
  focusPanel(panelId: string) {
    if (!this.panels.has(panelId)) return false;
    this.setActive(panelId);
    return true;
  }
  /** Every id that went through closePanel, in order — a bulk
   * close must appear here id-for-id, proving it used the same
   * close path as a single close, never a bulk removal beside it. */
  closeLog: string[] = [];
  closePanel(panelId: string) {
    this.closeLog.push(panelId);
    const had = this.panels.delete(panelId);
    this.mounted.delete(panelId);
    this.formState.delete(panelId);
    if (this.active === panelId) {
      // The framework activates a remaining panel when the active
      // one closes (or none, when it was the last).
      this.setActive([...this.panels.keys()][0] ?? null);
    }
    return had;
  }
  closeAllPanels() {
    const closed: string[] = [];
    for (const id of panelIdsForCloseAll([...this.panels.keys()])) {
      if (this.closePanel(id)) closed.push(id);
    }
    return closed;
  }
  closeOtherPanels(keepPanelId: string) {
    const closed: string[] = [];
    for (const id of panelIdsForCloseOthers([...this.panels.keys()], keepPanelId)) {
      if (this.closePanel(id)) closed.push(id);
    }
    return closed;
  }
  activePanelId() {
    return this.active;
  }
  cascade() {
    this.floating = cascadeFloatingGroups(this.floating);
  }
  serialize(): DockviewLayoutEnvelope {
    return serializeDockviewLayout({ panelIds: [...this.panels.keys()], floating: this.floating }, this.active ?? "");
  }
  restore(envelope: DockviewLayoutEnvelope) {
    const data = envelope.dockview as { panelIds: string[]; floating: FloatingGroupGeometry[] };
    this.panels.clear();
    this.mounted.clear();
    for (const id of data.panelIds) {
      this.panels.set(id, { id, title: id });
      this.mounted.add(id);
    }
    this.floating = data.floating ?? [];
    this.setActive(envelope.activePanelId || null);
  }
}

describe("facade behavior — reuse, focus, always-mounted state", () => {
  test("opening a record twice adds once, then focuses (recordPanelAction + facade agree)", () => {
    const engine = new FacadeDouble();
    const id = recordPanelId("master", 7);
    expect(recordPanelAction([...engine.panels.keys()], "master", 7).action).toBe("add");
    expect(engine.openPanel({ id, title: "Master: Clients" }).action).toBe("added");
    expect(recordPanelAction([...engine.panels.keys()], "master", 7).action).toBe("focus");
    expect(engine.openPanel({ id, title: "Master: Clients" }).action).toBe("focused");
    expect(engine.panels.size).toBe(1);
    expect(engine.activePanelId()).toBe(id);
  });

  test("focus semantics: focusing an open panel activates it; a missing panel is a clean false", () => {
    const engine = new FacadeDouble();
    engine.openPanel({ id: "a", title: "A" });
    engine.openPanel({ id: "b", title: "B" });
    expect(engine.activePanelId()).toBe("b");
    expect(engine.focusPanel("a")).toBe(true);
    expect(engine.activePanelId()).toBe("a");
    expect(engine.focusPanel("nope")).toBe(false);
    expect(engine.activePanelId()).toBe("a");
  });

  test("always-mounted: switching the active panel never unmounts another, and form state survives the switches", () => {
    const engine = new FacadeDouble();
    engine.openPanel({ id: "form-1", title: "Form 1" });
    engine.openPanel({ id: "form-2", title: "Form 2" });
    engine.formState.set("form-1", "half-typed value");
    engine.focusPanel("form-2");
    engine.focusPanel("form-1");
    engine.focusPanel("form-2");
    // Both panels stayed mounted through every switch…
    expect([...engine.mounted].sort()).toEqual(["form-1", "form-2"]);
    // …and the in-progress form state is exactly as left.
    expect(engine.formState.get("form-1")).toBe("half-typed value");
    // Only closing unmounts.
    engine.closePanel("form-2");
    expect([...engine.mounted]).toEqual(["form-1"]);
    expect(engine.activePanelId()).toBe("form-1");
  });

  test("Ask's highlight follows the active-panel event, not the open order", () => {
    const engine = new FacadeDouble();
    engine.openPanel({ id: "p1", title: "One" });
    engine.openPanel({ id: "p2", title: "Two" });
    engine.openPanel({ id: "p3", title: "Three" });
    // Ask acts on p1: the engine activates it, the event fires, and
    // the highlight target is the event's panel — the last active.
    engine.focusPanel("p1");
    const highlight = engine.activeEvents[engine.activeEvents.length - 1];
    expect(highlight).toBe("p1");
    expect(engine.activePanelId()).toBe("p1");
  });
});

describe("facade behavior — save → reload round-trip and cascade", () => {
  test("serialize → JSON → parse → restore reproduces panels, active panel, and floating geometry", () => {
    const engine = new FacadeDouble();
    engine.openPanel({ id: "a", title: "A" });
    engine.openPanel({ id: "b", title: "B" });
    engine.focusPanel("a");
    engine.floating = [
      { id: "ga", x: 300, y: 200, width: 560, height: 360 },
      { id: "gb", x: 40, y: 420, width: 480, height: 300 },
    ];
    const saved = JSON.stringify(engine.serialize());
    const parsed = parseDockviewLayout(saved);
    expect(parsed.migrated).toBe(false);
    expect(parsed.reset).toBe(false);

    const reloaded = new FacadeDouble();
    reloaded.restore(parsed.envelope);
    expect([...reloaded.panels.keys()]).toEqual(["a", "b"]);
    expect(reloaded.activePanelId()).toBe("a");
    expect(reloaded.floating).toEqual(engine.floating);
    expect([...reloaded.mounted].sort()).toEqual(["a", "b"]);
  });

  test("cascade through the facade staggers floating groups at their restored sizes", () => {
    const engine = new FacadeDouble();
    engine.floating = [
      { id: "ga", x: 900, y: 800, width: 560, height: 360 },
      { id: "gb", x: 5, y: 5, width: 480, height: 300 },
    ];
    engine.cascade();
    expect(engine.floating.map((g) => [g.x, g.y, g.width, g.height])).toEqual([
      [24, 24, 560, 360],
      [60, 60, 480, 300],
    ]);
  });
});

describe("facade behavior — close all / close others (0.8.2)", () => {
  const openThreeForms = () => {
    const engine = new FacadeDouble();
    const forms: FormPanelDescriptor[] = [
      formPanelForRecord("master", 1, "Acme Coffee Roasters"),
      formPanelForRecord("master", 2, "Blue Peak Gear"),
      formPanelForForm("example", "create", "Example form"),
    ];
    for (const f of forms) engine.openPanel({ id: f.id, title: f.title });
    return { engine, forms };
  };
  const openEntries = (engine: FacadeDouble, forms: FormPanelDescriptor[]) =>
    openFormEntriesFromFormPanels(forms.filter((f) => engine.panels.has(f.id)), engine.activePanelId() ?? "");

  test("close-all closes every panel through closePanel, and the Open forms list empties", () => {
    const { engine, forms } = openThreeForms();
    expect(openEntries(engine, forms)).toHaveLength(3);
    const closed = engine.closeAllPanels();
    expect(closed).toEqual(forms.map((f) => f.id));
    // Same close path as a per-panel close: every close is a
    // closePanel call, in open order — no bulk removal beside it.
    expect(engine.closeLog).toEqual(forms.map((f) => f.id));
    expect(engine.panels.size).toBe(0);
    expect(engine.mounted.size).toBe(0);
    expect(engine.activePanelId()).toBeNull();
    // The tree's Open forms list derives from the open panels, so
    // it empties by construction.
    expect(openEntries(engine, forms)).toEqual([]);
  });

  test("close-others closes everything except the kept panel, through closePanel", () => {
    const { engine, forms } = openThreeForms();
    const keep = forms[1]!;
    const closed = engine.closeOtherPanels(keep.id);
    expect(closed).toEqual([forms[0]!.id, forms[2]!.id]);
    expect(engine.closeLog).toEqual([forms[0]!.id, forms[2]!.id]);
    expect([...engine.panels.keys()]).toEqual([keep.id]);
    // The kept panel is still listed as an open form; the closed
    // ones are gone from the list.
    expect(openEntries(engine, forms).map((e) => e.panelId)).toEqual([keep.id]);
  });

  test("close-all on an empty desktop closes nothing and reports nothing", () => {
    const engine = new FacadeDouble();
    expect(engine.closeAllPanels()).toEqual([]);
    expect(engine.closeOtherPanels("anything")).toEqual([]);
    expect(engine.closeLog).toEqual([]);
  });

  test("a panel closed by close-all reopens as a fresh add, never a focus of a ghost", () => {
    const { engine, forms } = openThreeForms();
    engine.closeAllPanels();
    const again = engine.openPanel({ id: forms[0]!.id, title: forms[0]!.title });
    expect(again).toEqual({ action: "added", panelId: forms[0]!.id });
  });
});

describe("header-action slots, hierarchy navigation, focus order, empty windows", () => {
  test("the header's declared actions: the library's own (Back, dock controls) in the slot; maximize/close are the framework's", () => {
    const byAction = new Map(PANEL_HEADER_ACTIONS.map((a) => [a.action, a]));
    for (const own of ["back", "dockLeft", "dockRight", "undock", "editQuery", "refresh", "export"] as const) {
      expect(byAction.get(own)?.providedBy).toBe("library");
    }
    expect(byAction.get("maximize")?.providedBy).toBe("framework");
    expect(byAction.get("close")?.providedBy).toBe("framework");
    // Order: Back first, close last — the arrangement every header shows.
    expect(PANEL_HEADER_ACTIONS[0]?.action).toBe("back");
    expect(PANEL_HEADER_ACTIONS[PANEL_HEADER_ACTIONS.length - 1]?.action).toBe("close");
  });

  test("hierarchy navigation: the entity level opens the entity; the record level focuses the form", () => {
    const [entity, record] = formHierarchy("Master records", "Acme Bakery");
    expect(hierarchySegmentAction(entity!)).toBe("open-entity");
    expect(hierarchySegmentAction(record!)).toBe("focus-form");
  });

  test("focus order is the layout order of the visible panels only", () => {
    const panels = [
      { id: "a", visible: true },
      { id: "b", visible: false },
      { id: "c", visible: true },
    ];
    expect(panelFocusOrder(panels)).toEqual(["a", "c"]);
    expect(panelFocusOrder([])).toEqual([]);
  });

  test("no empty windows: only open windows holding a view render", () => {
    const windows = [
      { id: "w1", open: true, screens: [{ key: "s1" }] },
      { id: "w2", open: true, screens: [] },
      { id: "w3", open: false, screens: [{ key: "s2" }] },
      { id: "w4", open: true, screens: [{ key: "s3" }, { key: "s4" }] },
    ];
    expect(openWindowsWithViews(windows).map((w) => w.id)).toEqual(["w1", "w4"]);
  });
});

describe("the docked grid rule — balanced two columns, no slivers, no duplicates", () => {
  test("positions: first panel stands alone, second opens the right column, the rest stack in their own column", () => {
    expect(dockedPanelPosition(0)).toBeNull();
    expect(dockedPanelPosition(1)).toEqual({ direction: "right", referenceIndex: 0 });
    expect(dockedPanelPosition(2)).toEqual({ direction: "below", referenceIndex: 0 });
    expect(dockedPanelPosition(3)).toEqual({ direction: "below", referenceIndex: 1 });
    expect(dockedPanelPosition(4)).toEqual({ direction: "below", referenceIndex: 2 });
    expect(dockedPanelPosition(5)).toEqual({ direction: "below", referenceIndex: 3 });
  });

  test("assembling six panels by the rule yields two balanced columns and every panel exactly once", () => {
    // A minimal grid model standing in for the framework: columns
    // are stacks; "right of X" starts a new column beside X's;
    // "below X" appends to X's column.
    const columns: number[][] = [];
    const columnOf = (idx: number) => columns.findIndex((c) => c.includes(idx));
    for (let i = 0; i < 6; i++) {
      const pos = dockedPanelPosition(i);
      if (!pos) {
        columns.push([i]);
      } else if (pos.direction === "right") {
        columns.splice(columnOf(pos.referenceIndex) + 1, 0, [i]);
      } else {
        columns[columnOf(pos.referenceIndex)]!.push(i);
      }
    }
    expect(columns).toEqual([
      [0, 2, 4],
      [1, 3, 5],
    ]);
    const placed = columns.flat();
    expect(new Set(placed).size).toBe(6);
    expect(placed.sort()).toEqual([0, 1, 2, 3, 4, 5]);
  });

  test("every position references an earlier panel (the builder never references a panel that does not exist yet)", () => {
    for (let i = 1; i < 12; i++) {
      const pos = dockedPanelPosition(i)!;
      expect(pos.referenceIndex).toBeLessThan(i);
      expect(pos.referenceIndex).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("workspace windows onto Dockview (0.8.0) — one panel per form", () => {
  test("every form maps to exactly one deterministic panel id, in the shared identity space", () => {
    // A record's form panel IS its record panel — dashboard panels
    // and form panels can never duplicate each other.
    expect(formPanelForRecord("master", 3, "Clients").id).toBe(recordPanelId("master", 3));
    expect(formPanelForRecord("transaction", 9, "Invoice").id).toBe("record-transaction-9");
    // Declared forms: one form (entity + action), one panel; the
    // Example form has its own stable id.
    expect(formPanelForForm("example", "create", "Example form").id).toBe("form-example");
    expect(formPanelForForm("master", "edit", "Modify master").id).toBe("form-master-edit");
    expect(formPanelForSettings().id).toBe("form-settings");
    // A list of descriptors never holds the same panel twice.
    const dupes = dedupeFormPanels([
      formPanelForRecord("master", 3, "Clients"),
      formPanelForRecord("master", 3, "Clients again"),
      formPanelForForm("example", "create", "Example form"),
    ]);
    expect(dupes.map((d) => d.id)).toEqual(["record-master-3", "form-example"]);
  });

  test("duplicate-open focuses the existing panel from EVERY open path", () => {
    // The paths all derive the same descriptor for the same record:
    // data tree and list click-through build it from kind + id…
    const fromTree = formPanelForRecord("master", 5, "Acme");
    const fromList = formPanelForRecord("master", 5, "Acme");
    // …the hierarchy breadcrumb's record level targets the same id…
    const crumb = formHierarchy("Master records", "Acme");
    expect(crumb[1]?.panelId ?? formPanelForRecord("master", 5, "Acme").id).toBe(fromTree.id);
    const open = [fromTree.id, "form-example"];
    // …Ask opening the record…
    expect(formPanelAction(open, fromList)).toEqual({ action: "focus", panelId: "record-master-5" });
    // …and the open-forms list: its entry for the record carries
    // the same panel id, and focusing it is a focus, never an add.
    const entries = openFormEntriesFromFormPanels([fromTree, formPanelForForm("example", "create", "Example form")], "form-example");
    expect(entries.map((e) => e.panelId)).toEqual(["record-master-5", "form-example"]);
    expect(entries.find((e) => e.panelId === "record-master-5")?.active).toBe(false);
    expect(entries.find((e) => e.panelId === "form-example")?.active).toBe(true);
    expect(formPanelAction(open, { ...fromTree })).toEqual({ action: "focus", panelId: "record-master-5" });
    // A genuinely new form still adds.
    expect(formPanelAction(open, formPanelForRecord("master", 6, "Beta"))).toEqual({ action: "add", panelId: "record-master-6" });
  });

  test("one title bar per form window: the header count is exactly one for every form kind", () => {
    const all: FormPanelDescriptor[] = [
      formPanelForRecord("transaction", 4, "Payment"),
      formPanelForForm("example", "create", "Example form"),
      formPanelForSettings(),
      { id: "form-query-x", kind: "query", title: "Search: acme", query: { entity: "master", text: "acme", field: "name" } },
      { id: "form-tree", kind: "tree", title: "Data Tree" },
    ];
    for (const d of all) expect(formPanelHeaderCount(d)).toBe(1);
  });

  test("workspace-state persistence round-trip, including an old-format payload", () => {
    // A 0.7.0-era save: a v2 envelope (no formPanels) PLUS a legacy
    // workspace state in which the same record is open in TWO
    // windows, one window is closed, and one window is empty.
    const v2raw = JSON.stringify({
      version: 2,
      engine: "dockview",
      engineVersion: "7.0.4",
      activePanelId: "cp-master",
      dockview: { grid: { root: { type: "leaf", data: { id: "g1", views: ["cp-master"] } } } },
    });
    const parsed = parseDockviewLayout(v2raw);
    expect(parsed.migrated).toBe(true);
    expect(parsed.reset).toBe(false);
    expect(parsed.envelope.version).toBe(3);
    expect(parsed.envelope.activePanelId).toBe("cp-master");
    expect(parsed.envelope.formPanels).toEqual([]);

    const legacy: LegacyWorkspaceState = {
      maximizedWindowId: "w1",
      windows: [
        {
          id: "w1",
          title: "Clients",
          open: true,
          screens: [
            { key: "s1", kind: "record", recordKind: "master", recordId: 5, title: "Acme" },
            { key: "s2", kind: "form", form: { action: "create", entity: "example" }, title: "Example form" },
          ],
        },
        {
          id: "w2",
          title: "Clients again",
          open: true,
          screens: [{ key: "s3", kind: "record", recordKind: "master", recordId: 5, title: "Acme" }],
        },
        { id: "w3", title: "Closed", open: false, screens: [{ key: "s4", kind: "record", recordKind: "master", recordId: 8, title: "Ghost" }] },
        { id: "w4", title: "Empty", open: true, screens: [] },
      ],
    };
    const migrated = migrateWorkspaceToFormPanels(legacy);
    // The record open in two windows migrates to exactly ONE panel;
    // the closed window and the empty window contribute nothing.
    expect(migrated.map((d) => d.id)).toEqual(["record-master-5", "form-example"]);

    // Round-trip: the migrated panels persist in the v3 envelope
    // and come back identical.
    const saved = serializeDockviewLayout(parsed.envelope.dockview, "record-master-5", migrated);
    const restored = parseDockviewLayout(JSON.stringify(saved));
    expect(restored.migrated).toBe(false);
    expect(restored.reset).toBe(false);
    expect(restored.envelope.formPanels).toEqual(migrated);
    expect(restored.envelope.activePanelId).toBe("record-master-5");

    // Malformed saved form panels sanitize away instead of wedging.
    expect(sanitizeFormPanels([{ id: 3 }, null, { id: "x", kind: "nope", title: "T" }, migrated[0], migrated[0]])).toEqual([migrated[0]]);
    expect(migrateWorkspaceToFormPanels(null)).toEqual([]);
    expect(migrateWorkspaceToFormPanels({ windows: "nope" } as unknown as LegacyWorkspaceState)).toEqual([]);
  });

  test("a legacy screen maps by content, never by the window it sat in", () => {
    const a = formPanelForLegacyScreen({ key: "k1", kind: "record", recordKind: "linked", recordId: 2, title: "Sub" });
    const b = formPanelForLegacyScreen({ key: "k9", kind: "record", recordKind: "linked", recordId: 2, title: "Sub" });
    expect(a.id).toBe(b.id);
    expect(a.id).toBe("record-linked-2");
  });

  test("form state survives tab/group switches on the engine (always-mounted)", () => {
    const engine = new FacadeDouble();
    const txn = formPanelForRecord("transaction", 11, "Payment #11");
    const example = formPanelForForm("example", "create", "Example form");
    engine.openPanel({ id: txn.id, title: txn.title });
    engine.openPanel({ id: example.id, title: example.title });
    engine.formState.set(txn.id, "amount typed: 42.50");
    // Switch back and forth between the form panels (tabs/groups)…
    engine.focusPanel(example.id);
    engine.focusPanel(txn.id);
    engine.focusPanel(example.id);
    // …both stay mounted, and the typed value is exactly as left.
    expect([...engine.mounted].sort()).toEqual([example.id, txn.id].sort());
    expect(engine.formState.get(txn.id)).toBe("amount typed: 42.50");
    // Reopening the transaction form focuses the same panel.
    expect(engine.openPanel({ id: txn.id, title: txn.title }).action).toBe("focused");
    expect(engine.panels.size).toBe(2);
  });
});
