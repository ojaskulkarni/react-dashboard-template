// Layout-state and helper tests: the persistence rules (closed stays
// closed, everything restores as left), the groups & roles rule, and
// the pure data helpers the panels, summary view, and charts share.

import { describe, expect, test } from "bun:test";
import { apiPieSegments, applyQueryConditions, backInPanel, dockPanelOrder, entityBarValues, entityCount, groupedCounts, groupsVisibleForRole, isCreatedDaysAgo, navigateView, parseDetailFieldValues, roleForUser, savedViewFromQuery } from "../src/helpers";
import { buildViewsExport, DASHBOARD_BEHAVIOR, defaultStartupFor, effectiveOwnerScopeValue, ownerScopeLine, parseViewsExport, resolveStartupLayout, setDemoSupervisorOverride, supervisorModeEnabled, type StartupConfig } from "../src/mvc";
import type { CallerContext } from "../src/types";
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

describe("panel dragging — dock left and dock right", () => {
  const ids = ["a", "b", "c", "d"];
  test("dropping on the target's left half docks before it (its left side)", () => {
    expect(dockPanelOrder(ids, "d", "b", "left")).toEqual(["a", "d", "b", "c"]);
    expect(dockPanelOrder(ids, "a", "c", "left")).toEqual(["b", "a", "c", "d"]);
  });
  test("dropping on the target's right half docks after it (its right side)", () => {
    expect(dockPanelOrder(ids, "a", "c", "right")).toEqual(["b", "c", "a", "d"]);
    expect(dockPanelOrder(ids, "d", "a", "right")).toEqual(["a", "d", "b", "c"]);
  });
  test("dropping a panel on itself or an unknown panel changes nothing", () => {
    expect(dockPanelOrder(ids, "b", "b", "left")).toEqual(ids);
    expect(dockPanelOrder(ids, "x", "b", "right")).toEqual(ids);
  });
});

describe("in-panel navigation — Back returns to the panel it came from", () => {
  test("search panel → open record form → Back → lands back on the original search panel", () => {
    // The search panel is a view inside the panel; opening a record
    // form from it navigates WITHIN the panel (the search view is
    // kept on the history stack, state and all).
    const search = { key: "search", title: "Search panel", query: "bakery" };
    const form = { key: "record-master-1", title: "Master record form" };
    const nav = navigateView([search], [], search.key, form);
    expect(nav.activeKey).toBe("record-master-1");
    expect(nav.history).toEqual([search]);
    const back = backInPanel(nav.screens, nav.history, nav.activeKey);
    // Back lands on the very same search view object — same panel,
    // same state (its query is still "bakery").
    expect(back.activeKey).toBe("search");
    expect(back.screens.find((s) => s.key === back.activeKey)).toBe(search);
    expect(back.history).toEqual([]);
  });
});

describe("query builder conditions", () => {
  const rows = [
    { id: 1, values: { name: "Acme Bakery", status: "Active", city: "Akron" } },
    { id: 2, values: { name: "Bakery Outlet", status: "Pending", city: "" } },
    { id: 3, values: { name: "Cafe Luna", status: "Active", city: "Akron" } },
  ];
  test("conditions combine with AND semantics over the declared fields", () => {
    expect(applyQueryConditions(rows, [{ field: "name", op: "contains", value: "bakery" }]).map((r) => r.id)).toEqual([1, 2]);
    expect(
      applyQueryConditions(rows, [
        { field: "name", op: "contains", value: "bakery" },
        { field: "status", op: "equals", value: "active" },
      ]).map((r) => r.id),
    ).toEqual([1]);
    expect(applyQueryConditions(rows, [{ field: "city", op: "empty", value: "" }]).map((r) => r.id)).toEqual([2]);
    expect(applyQueryConditions(rows, [{ field: "name", op: "starts", value: "cafe" }]).map((r) => r.id)).toEqual([3]);
    expect(applyQueryConditions(rows, [])).toEqual(rows);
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

describe("conditions evaluate against the values the UI displays (0.8.4)", () => {
  // The row builder's rule, as the dashboard applies it: core
  // columns keyed by their DECLARED field names, extended-profile
  // values parsed out of the detail under every label the field
  // is known by (contract label + form label).
  const masterFields = [
    { name: "name", labels: ["Name (business name)"] },
    { name: "meta", labels: ["Meta", "Meta line"] },
    { name: "category", labels: ["Category"] },
    { name: "status", labels: ["Status"] },
    { name: "createdBy", labels: ["Created by"] },
  ];
  const masterRow = (id: number, name: string, detail: string) => ({
    id,
    values: { name, meta: "", detail, ...parseDetailFieldValues(masterFields, detail) },
  });

  test("Category contains “Food” matches the record whose displayed category is “Food & Beverage”", () => {
    // The live e2e symptom: the category condition returned 0
    // records although records display category "Food & Beverage",
    // while conditions on Name worked.
    const rows = [
      masterRow(1, "Acme Coffee Roasters", "Coffee roaster and cafe supplier.\nCategory: Food & Beverage\nStatus: Active\nCreated by: owner"),
      masterRow(2, "Globex Tools", "Category: Hardware\nStatus: Active\nCreated by: alex"),
      masterRow(3, "Initech", "Status: Pending\nCreated by: owner"),
    ];
    expect(applyQueryConditions(rows, [{ field: "category", op: "contains", value: "Food" }]).map((r) => r.id)).toEqual([1]);
    expect(applyQueryConditions(rows, [{ field: "category", op: "equals", value: "food & beverage" }]).map((r) => r.id)).toEqual([1]);
    expect(applyQueryConditions(rows, [{ field: "name", op: "contains", value: "acme" }]).map((r) => r.id)).toEqual([1]);
    // A record with no category line at all only matches the
    // empty check — it never silently matches a value condition.
    expect(applyQueryConditions(rows, [{ field: "category", op: "empty", value: "" }]).map((r) => r.id)).toEqual([3]);
  });

  test("a value written under the FORM's label is found under the field's name (the Meta line case)", () => {
    // The master form folds its meta extra under its own label
    // ("Meta line"); the contract calls the field "Meta". Both
    // labels name the same field, so the displayed value is the
    // condition's value.
    const rows = [masterRow(1, "Acme", "Meta line: Wholesale accounts\nCategory: Food & Beverage")];
    expect(rows[0]!.values.meta).toBe("Wholesale accounts");
    expect(applyQueryConditions(rows, [{ field: "meta", op: "contains", value: "wholesale" }]).map((r) => r.id)).toEqual([1]);
  });

  test("core columns are keyed by their declared names — dateLabel, timeLabel, masterId (never display aliases)", () => {
    // Rows built the canonical way: a transaction's date sits
    // under "dateLabel", an activity entry's when under
    // "timeLabel", a linked record's master under "masterId" —
    // the names the builder offers as condition fields. (The
    // pre-0.8.4 row builder used the aliases "date" / "time" /
    // "master", so conditions on those fields matched nothing.)
    const txns = [{ id: 1, values: { label: "Invoice 12", dateLabel: "Dec 2, 2026", amount: "$40.00", status: "Paid" } }];
    expect(applyQueryConditions(txns, [{ field: "dateLabel", op: "contains", value: "dec" }]).map((r) => r.id)).toEqual([1]);
    const acts = [{ id: 2, values: { text: "Called the client", timeLabel: "Today, 9:00 AM", detail: "" } }];
    expect(applyQueryConditions(acts, [{ field: "timeLabel", op: "contains", value: "today" }]).map((r) => r.id)).toEqual([2]);
    const linked = [{ id: 3, values: { label: "Main contact", detail: "", masterId: "7" } }];
    expect(applyQueryConditions(linked, [{ field: "masterId", op: "equals", value: "7" }]).map((r) => r.id)).toEqual([3]);
  });

  test("parseDetailFieldValues: first declared field wins a shared prefix; values keep their full text", () => {
    const fields = [
      { name: "status", labels: ["Status"] },
      { name: "statusNote", labels: ["Status note"] },
    ];
    const out = parseDetailFieldValues(fields, "Status note: waiting on paperwork\nStatus: Active\nUnrelated line");
    expect(out).toEqual({ statusNote: "waiting on paperwork", status: "Active" });
    expect(parseDetailFieldValues(fields, "")).toEqual({});
  });
});

describe("save query persists a named saved view (0.8.4)", () => {
  const conditions = [
    { field: "category", op: "contains" as const, value: "Food" },
    { field: "status", op: "equals" as const, value: "Active" },
  ];

  test("a blank name saves nothing — saving asks for a name first", () => {
    expect(savedViewFromQuery({ name: "  ", owner: "owner", entity: "master", conditions })).toBeNull();
    expect(savedViewFromQuery({ name: "", owner: "owner", entity: "master", conditions })).toBeNull();
  });

  test("the saved view IS the query: entity, conditions, created window, relationship, and owner travel into it", () => {
    const view = savedViewFromQuery({ name: "Food clients", owner: "owner", entity: "master", related: "linked", createdDaysAgo: 30, conditions });
    expect(view).not.toBeNull();
    expect(view!.name).toBe("Food clients");
    expect(view!.owner).toBe("owner");
    expect(view!.entity).toBe("master");
    expect(view!.related).toBe("linked");
    expect(view!.createdDaysAgo).toBe(30);
    expect(view!.conditions).toEqual(conditions);
    // The legacy field/text pair derives from the first condition.
    expect(view!.field).toBe("category");
    expect(view!.text).toBe("Food");
    // Blank placeholder conditions (no field picked) never travel.
    const sparse = savedViewFromQuery({ name: "Sparse", owner: "owner", entity: "master", conditions: [{ field: "", op: "contains", value: "x" }] });
    expect(sparse!.conditions).toEqual([]);
    expect(sparse!.field).toBe("");
  });

  test("applying the saved view filters a panel's results by its conditions — and the view survives the config export round trip", () => {
    const view = savedViewFromQuery({ name: "Food clients", owner: "owner", entity: "master", conditions })!;
    const rows = [
      { id: 1, values: { name: "Acme Coffee Roasters", category: "Food & Beverage", status: "Active" } },
      { id: 2, values: { name: "Globex Tools", category: "Hardware", status: "Active" } },
      { id: 3, values: { name: "Initech", category: "Food & Beverage", status: "Pending" } },
    ];
    // What promoting / opening the view does to a panel's results:
    // the panel runs the view's own conditions.
    expect(applyQueryConditions(rows, view.conditions ?? []).map((r) => r.id)).toEqual([1]);
    // The view persists in the configuration data (the export is
    // the same JSON shape Settings stores / imports): the round
    // trip keeps the name and the conditions intact, so a refresh
    // still filters by them.
    const exported = buildViewsExport({ relationships: [], ownershipConfig: {}, savedViews: [view], exportedBy: "owner" });
    const parsed = parseViewsExport(JSON.stringify(exported));
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.value.savedViews).toEqual([view]);
      expect(applyQueryConditions(rows, parsed.value.savedViews[0]!.conditions ?? []).map((r) => r.id)).toEqual([1]);
    }
  });
});

describe("Query View Scope line follows the supervisor override (0.8.5)", () => {
  // The demo defect: the Scope line read "your own records
  // (signed in as owner)" with the View -> TESTING supervisor
  // toggle both On and Off, including after reload, while the
  // panel header, tree note, and result counts followed it.
  // The line now derives from the same effective caller those
  // surfaces read; flipping the override flips the text.
  const caller = (): CallerContext => ({ user: "owner", role: "Admin", supervisor: supervisorModeEnabled() });

  test("flipping the override flips the scope text live, both ways", () => {
    try {
      setDemoSupervisorOverride(false);
      expect(effectiveOwnerScopeValue(caller(), "")).toBe("owner");
      expect(ownerScopeLine(caller(), "")).toContain("your own records (signed in as owner)");
      setDemoSupervisorOverride(true);
      expect(effectiveOwnerScopeValue(caller(), "")).toBe("all");
      expect(ownerScopeLine(caller(), "")).toContain("every user's records — supervisor");
      setDemoSupervisorOverride(false);
      expect(ownerScopeLine(caller(), "")).toContain("your own records (signed in as owner)");
    } finally {
      setDemoSupervisorOverride(null);
    }
  });

  test("an explicit panel scope keeps its filtering and still names the supervisor state", () => {
    try {
      setDemoSupervisorOverride(false);
      const off = ownerScopeLine(caller(), "owner");
      expect(off).toContain("your own records (signed in as owner)");
      expect(off).not.toContain("supervisor mode is on");
      setDemoSupervisorOverride(true);
      const on = ownerScopeLine(caller(), "owner");
      // The panel still runs its explicit own-records scope —
      // the line never claims a wider scope than it runs — and
      // the text visibly changes with the toggle.
      expect(on).toContain("your own records (signed in as owner)");
      expect(on).toContain("supervisor mode is on");
      expect(on).not.toBe(off);
      expect(effectiveOwnerScopeValue(caller(), "owner")).toBe("owner");
      expect(ownerScopeLine(caller(), "clerk")).toContain("only clerk's records");
      expect(ownerScopeLine(caller(), "clerk")).toContain("supervisor mode is on");
      expect(ownerScopeLine(caller(), "all")).toContain("every user's records — supervisor");
    } finally {
      setDemoSupervisorOverride(null);
    }
  });
});

describe("default startup layout (0.8.5) — docked, four chart panels, role-configurable", () => {
  const admin: CallerContext = { user: "owner", role: "Admin", supervisor: true };
  const clerk: CallerContext = { user: "clerk", role: "Clerk", supervisor: false };

  test("fresh state applies the base default: docked, four chart panels, all visible", () => {
    const startup = resolveStartupLayout(null, clerk);
    expect(startup).not.toBeNull();
    const layout = startup as ReturnType<typeof defaultStartupFor>;
    expect(layout.layoutMode).toBe("docked");
    expect(DASHBOARD_BEHAVIOR.startup.layoutMode).toBe("docked");
    expect(layout.panels).toHaveLength(4);
    expect(layout.panels.every((pn) => pn.type === "chart")).toBe(true);
    expect(layout.panels.every((pn) => pn.visible === true)).toBe(true);
    expect(layout.panels.map((pn) => pn.entity)).toEqual(["master", "transaction", "linked", "activity"]);
    // Fresh copies on every call — the config is never mutated
    // or shared.
    expect(defaultStartupFor(clerk).panels).not.toBe(layout.panels);
    expect(defaultStartupFor(clerk)).toEqual(layout);
  });

  test("a role override changes the applied default; a supervisor caller uses the supervisor entry", () => {
    // Viewer is declared in the shipped config with two panels.
    const viewer = defaultStartupFor({ user: "v", role: "Viewer", supervisor: false });
    expect(viewer.panels).toHaveLength(2);
    expect(viewer.layoutMode).toBe("docked");
    // An integrator's own config: Admin gets a different set
    // and count than the base default.
    const custom: StartupConfig = {
      layoutMode: "docked",
      panels: [{ type: "chart", entity: "master", title: "Base chart", accent: "teal" }],
      byRole: {
        Admin: {
          panels: [
            { type: "chart", entity: "master", title: "Admin 1", accent: "teal" },
            { type: "chart", entity: "transaction", title: "Admin 2", accent: "indigo" },
            { type: "chart", entity: "linked", title: "Admin 3", accent: "amber" },
          ],
        },
        supervisor: { panels: [{ type: "chart", entity: "activity", title: "Supervisor chart", accent: "rose" }] },
      },
    };
    expect(defaultStartupFor(admin, custom).panels.map((pn) => pn.title)).toEqual(["Admin 1", "Admin 2", "Admin 3"]);
    // Role match is case-insensitive, like roleTemplateFor.
    expect(defaultStartupFor({ ...admin, role: "admin" }, custom).panels).toHaveLength(3);
    // A supervisor whose role has no entry uses "supervisor".
    expect(defaultStartupFor({ user: "s", role: "Manager", supervisor: true }, custom).panels.map((pn) => pn.title)).toEqual(["Supervisor chart"]);
    expect(defaultStartupFor(clerk, custom).panels.map((pn) => pn.title)).toEqual(["Base chart"]);
  });

  test("an existing saved layout is not overridden — the saved state wins, returned untouched", () => {
    const saved = { layoutMode: "overlap" as const, panels: [{ type: "notes" as const, title: "Mine" }] };
    expect(resolveStartupLayout(saved, admin)).toBe(saved);
    expect(resolveStartupLayout(saved, clerk)).toBe(saved);
  });

  test("an unknown role falls back to the base default", () => {
    const unknown = defaultStartupFor({ user: "x", role: "Wizard", supervisor: false });
    expect(unknown).toEqual(defaultStartupFor(clerk));
    expect(unknown.panels).toHaveLength(4);
    expect(resolveStartupLayout(null, { user: "x", role: "Wizard", supervisor: false })).toEqual(unknown);
  });
});
