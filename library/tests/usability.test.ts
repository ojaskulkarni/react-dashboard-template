// Usability refinement round (0.6.0): the behavior the owner's
// hands-on test asked for, pinned as pure-function contracts —
// cascade geometry for unplaced overlap panels, bring-to-front
// that pins a clicked panel where the user sees it, the tree's
// open-forms list, the panel Back stack, the Ask confirmation
// vocabulary, and the package entry point the CI pack check found
// broken in 0.5.0.

import { describe, expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";

import {
  ASK_CONFIRMATION,
  ASK_DICTATION,
  DASHBOARD_BEHAVIOR,
  openFormEntries,
  overlapPanelGeometry,
  panelIsPlaced,
  parseAskConfirmationReply,
  popPanelSnapshot,
  pushPanelSnapshot,
  type PanelBackStacks,
} from "../src/index";

const OVERLAP = { originPx: 24, cascadeStepPx: 34, defaultPanelWidthPx: 430, defaultPanelHeightPx: 300 };
// A panel as the layout stores it: untouched defaults (origin, z 1,
// no size) mean "not placed yet — cascade me".
const unplaced = { posX: 24, posY: 24, winWidth: 0, winHeight: 0, z: 1 };
const placed = { posX: 500, posY: 260, winWidth: 380, winHeight: 240, z: 3 };

describe("overlap cascade geometry (regression: overlap must cascade)", () => {
  test("an unplaced panel takes its cascade slot — offset per index, at restored size", () => {
    const g0 = overlapPanelGeometry(unplaced, 0, OVERLAP);
    const g2 = overlapPanelGeometry(unplaced, 2, OVERLAP);
    expect(g0).toEqual({ x: 24, y: 24, w: 430, h: 300 });
    expect(g2.x).toBe(24 + 2 * 34);
    expect(g2.y).toBe(24 + 2 * 34);
    // Cascaded panels overlap but are offset — never a docked row.
    expect(g2.x).toBeGreaterThan(g0.x);
    expect(g2.x).toBeLessThan(g0.x + g0.w);
  });

  test("a placed panel keeps its saved geometry — cascade never re-arranges it", () => {
    expect(panelIsPlaced(placed, OVERLAP)).toBe(true);
    expect(panelIsPlaced(unplaced, OVERLAP)).toBe(false);
    expect(overlapPanelGeometry(placed, 3, OVERLAP)).toEqual({ x: 500, y: 260, w: 380, h: 240 });
  });

  test("an unplaced panel with a saved size cascades at that size, not the default", () => {
    const g = overlapPanelGeometry({ ...unplaced, winWidth: 512, winHeight: 288 }, 1, OVERLAP);
    expect(g).toEqual({ x: 24 + 34, y: 24 + 34, w: 512, h: 288 });
  });
});

describe("the tree's open-forms list", () => {
  const windows = [
    {
      id: "w1",
      title: "Orders",
      open: true,
      activeKey: "record-master-3",
      screens: [
        { key: "record-master-3", kind: "record" as const, title: "Acme Corp", recordKind: "master" as const, recordId: 3 },
        { key: "tree", kind: "tree" as const, title: "Data tree" },
      ],
    },
    {
      id: "w2",
      title: "Closed window",
      open: false,
      activeKey: "record-linked-9",
      screens: [{ key: "record-linked-9", kind: "record" as const, title: "Invoice 9", recordKind: "linked" as const, recordId: 9 }],
    },
    {
      id: "w3",
      title: "Forms",
      open: true,
      activeKey: "panel-2",
      screens: [
        { key: "form-create-master", kind: "form" as const, title: "Add master — form", form: { action: "create" as const, entity: "master" } },
        { key: "panel-2", kind: "panel" as const, title: "Transactions" },
      ],
    },
  ];

  test("lists record and form screens from open windows only, with the active one flagged", () => {
    const entries = openFormEntries(windows);
    expect(entries.map((e) => e.screenKey)).toEqual(["record-master-3", "form-create-master"]);
    expect(entries[0]).toMatchObject({ windowId: "w1", title: "Acme Corp", active: true });
    expect(entries[0]!.detail).toContain("master record");
    expect(entries[1]!.active).toBe(false);
    expect(entries[1]!.detail).toContain("master form");
  });

  test("no open windows means an empty list — the section simply does not render", () => {
    expect(openFormEntries([])).toEqual([]);
    expect(openFormEntries([{ id: "w", title: "W", open: false, activeKey: "", screens: [] }])).toEqual([]);
  });
});

describe("panel Back stack", () => {
  const panel = (mode: string) => ({ id: "p1", mode }) as never;

  test("push then pop returns the panel to exactly its previous view state", () => {
    let stacks: PanelBackStacks = {};
    stacks = pushPanelSnapshot(stacks, panel("table"));
    stacks = pushPanelSnapshot(stacks, panel("chart"));
    const first = popPanelSnapshot(stacks, "p1");
    expect((first.panel as unknown as { mode: string }).mode).toBe("chart");
    const second = popPanelSnapshot(first.stacks, "p1");
    expect((second.panel as unknown as { mode: string }).mode).toBe("table");
    expect(popPanelSnapshot(second.stacks, "p1").panel).toBeNull();
  });

  test("stacks are per panel and capped", () => {
    let stacks: PanelBackStacks = {};
    for (let i = 0; i < 30; i++) stacks = pushPanelSnapshot(stacks, { id: "p1", mode: `m${i}` } as never);
    expect(stacks["p1"]!.length).toBeLessThanOrEqual(25);
    expect(stacks["p2"]).toBeUndefined();
  });
});

describe("Ask confirmation gate vocabulary (item 18)", () => {
  test("clear yes answers confirm, clear no answers cancel, anything else is a new command", () => {
    for (const yes of ["yes", "Yes.", "confirm", "go ahead", "do it", "proceed"]) expect(parseAskConfirmationReply(yes)).toBe("confirm");
    for (const no of ["no", "cancel", "stop", "never mind", "don't", "do not"]) expect(parseAskConfirmationReply(no)).toBe("cancel");
    expect(parseAskConfirmationReply("how many orders are open?")).toBeNull();
    expect(parseAskConfirmationReply("yesterday's totals")).toBeNull();
  });

  test("the gate is required for updates and the prompt names the change", () => {
    expect(ASK_CONFIRMATION.requiredForUpdates).toBe(true);
    expect(ASK_CONFIRMATION.prompt("Delete the master record “Acme”.")).toContain("Delete the master record “Acme”.");
    expect(ASK_CONFIRMATION.prompt("X")).toContain("Nothing has changed yet");
  });
});

describe("patient dictation (item 17)", () => {
  test("continuous listening with a ten-second silence tolerance", () => {
    expect(ASK_DICTATION.continuous).toBe(true);
    expect(ASK_DICTATION.silenceToleranceMs).toBeGreaterThanOrEqual(8000);
  });
});

describe("package entry point (item 13: the CI pack-check fix, mirrored into source)", () => {
  test("exports, main, and module all point at the file the build produces", () => {
    const pkg = JSON.parse(readFileSync(join(import.meta.dir, "..", "package.json"), "utf8")) as {
      main?: string;
      module?: string;
      exports?: Record<string, { import?: string; types?: string }>;
    };
    expect(pkg.exports?.["."]?.import).toBe("./dist/index.js");
    expect(pkg.main).toBe("./dist/index.js");
    expect(pkg.module).toBe("./dist/index.js");
    expect(pkg.exports?.["."]?.types).toBe("./dist/index.d.ts");
  });
});

describe("the round's behavior rules and docs", () => {
  test("DASHBOARD_BEHAVIOR.ui carries the usability rules as internal config, not Settings", () => {
    expect(DASHBOARD_BEHAVIOR.ui.panelHeaderBackLink).toBe(true);
    expect(DASHBOARD_BEHAVIOR.ui.internalCaptionsRender).toBe(false);
    expect(DASHBOARD_BEHAVIOR.ui.bringToFrontAtEveryLevel).toBe(true);
    expect(DASHBOARD_BEHAVIOR.ui.recordsOpenTopLevel).toBe(true);
    expect(DASHBOARD_BEHAVIOR.ui.reuseOpenRecordPanel).toBe(true);
    expect(DASHBOARD_BEHAVIOR.ui.queryBuilderShowsRelationships).toBe(true);
    expect(DASHBOARD_BEHAVIOR.ui.queryBuilderMaximizeHidesOthers).toBe(true);
  });

  test("INTEGRATION.md documents the Settings two-tier split", () => {
    const doc = readFileSync(join(import.meta.dir, "..", "INTEGRATION.md"), "utf8");
    expect(doc).toContain("Advanced & configuration");
    expect(doc).toContain("everyday");
    expect(doc).toContain("DASHBOARD_BEHAVIOR.ui");
  });
});
