// Layout-state and helper tests: the persistence rules (closed stays
// closed, everything restores as left), the groups & roles rule, and
// the pure data helpers the panels, summary view, and charts share.

import { describe, expect, test } from "bun:test";
import { apiPieSegments, entityBarValues, entityCount, groupedCounts, groupsVisibleForRole, isCreatedDaysAgo, roleForUser } from "../src/helpers";
import { fixture } from "./fixture";

describe("layout persistence shape", () => {
  test("entity click target is part of the payload, defaulting to the layout", () => {
    expect(fixture.entityClickTarget).toBe("layout");
  });

  test("a minimized window keeps its title and screens for the taskbar chip", () => {
    const win = fixture.workspaceState.windows[0]!;
    expect(win.minimized).toBe(true);
    expect(win.title).toBe("Acme Bakery · related");
    expect(win.screens.map((s) => s.kind)).toEqual(["record", "query", "form"]);
    expect(win.zoom).toBeGreaterThanOrEqual(0.5);
    expect(win.zoom).toBeLessThanOrEqual(1.5);
  });

  test("screens cover every hosted view kind incl. demo form pages", () => {
    const kinds = new Set(fixture.workspaceState.windows.flatMap((w) => w.screens.map((s) => s.kind)));
    expect(kinds.has("record")).toBe(true);
    expect(kinds.has("query")).toBe(true);
    expect(kinds.has("form")).toBe(true);
    const form = fixture.workspaceState.windows[0]!.screens.find((s) => s.kind === "form");
    expect(form!.form).toEqual({ action: "create", entity: "transaction" });
  });

  test("tree state round-trips: maximized flag, sections, masters", () => {
    expect(fixture.dataTreeState).toEqual({ maximized: false, openSections: ["root"], openMasters: [1] });
    expect(fixture.dataTreeOpen).toBe(true);
  });

  test("the layout filter is a plain string on the payload", () => {
    expect(typeof fixture.layoutFilter).toBe("string");
  });
});

describe("groups & roles", () => {
  test("roleForUser reads the user → role table, defaulting to the first user", () => {
    expect(roleForUser(fixture.entityGroups, "clerk")).toBe("Clerk");
    expect(roleForUser(fixture.entityGroups, "owner")).toBe("Admin");
    expect(roleForUser(fixture.entityGroups, "nobody")).toBe("Admin");
  });

  test("a group with no roles shows for everyone; a roled group only for its roles", () => {
    expect(groupsVisibleForRole(fixture.entityGroups, "Clerk").map((g) => g.id)).toEqual(["g-all"]);
    expect(groupsVisibleForRole(fixture.entityGroups, "Admin").map((g) => g.id)).toEqual(["g-all", "g-admin"]);
  });

  test("assignments key records as kind-id", () => {
    expect(fixture.entityGroups.assignments["master-1"]).toBe("g-all");
    expect(fixture.entityGroups.assignments["transaction-21"]).toBe("g-admin");
  });
});

describe("pure data helpers", () => {
  test("entityCount counts each table", () => {
    expect(entityCount(fixture, "master")).toBe(2);
    expect(entityCount(fixture, "linked")).toBe(2);
    expect(entityCount(fixture, "transactions")).toBe(3);
    expect(entityCount(fixture, "activity")).toBe(2);
    expect(entityCount(fixture, "none")).toBeNull();
  });

  test("apiPieSegments: master slices combine linked + transactions, plus unassigned", () => {
    const segs = apiPieSegments(fixture, "master");
    expect(segs).toContainEqual({ label: "Acme Bakery", value: 4 }); // 2 linked + 2 transactions
    expect(segs).toContainEqual({ label: "Unassigned transactions", value: 1 });
  });

  test("apiPieSegments: transactions group by status", () => {
    expect(apiPieSegments(fixture, "transactions")).toEqual([
      { label: "Paid", value: 2 },
      { label: "Pending", value: 1 },
    ]);
  });

  test("entityBarValues returns per-entity series and null for none", () => {
    expect(entityBarValues(fixture, "linked")).toEqual([2, 0]);
    expect(entityBarValues(fixture, "none")).toBeNull();
  });
});

describe("created-date helpers & query panels", () => {
  const now = new Date(2026, 0, 11, 12, 0, 0);

  test("isCreatedDaysAgo matches the calendar day N days before now", () => {
    expect(isCreatedDaysAgo("2026-01-06T12:00:00", 5, now)).toBe(true);
    expect(isCreatedDaysAgo("2026-01-06T23:59:00", 5, now)).toBe(true);
    expect(isCreatedDaysAgo("2026-01-06T12:00:00", 0, now)).toBe(false);
    expect(isCreatedDaysAgo("2026-01-11T00:01:00", 0, now)).toBe(true);
    expect(isCreatedDaysAgo("2026-01-10T12:00:00", 1, now)).toBe(true);
  });

  test("groupedCounts produces the grouped statistics a query panel charts", () => {
    expect(groupedCounts(["Paid", "Pending", "Paid", "Paid", "Pending"])).toEqual([
      { label: "Paid", value: 3 },
      { label: "Pending", value: 2 },
    ]);
    expect(groupedCounts([])).toEqual([]);
  });

  test("a query panel's spec persists with the layout (entity, condition, view, group)", () => {
    const panel = fixture.panels.find((p) => p.type === "query");
    expect(panel).toBeDefined();
    expect(panel!.querySpec).toEqual({ entity: "master", text: "", field: "", createdDaysAgo: 5, view: "chart", group: "" });
    // Non-query panels carry no spec.
    expect(fixture.panels.find((p) => p.type === "master")!.querySpec).toBeNull();
  });
});
