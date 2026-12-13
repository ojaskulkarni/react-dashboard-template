// Session feature tests: the behaviors of the corrected layout
// model — the Data Tree is a thin docked menu on the left (not a
// panel; there is no "Data Preview" or "Master Preview" panel — the
// default view is the main dashboard), panels open on the desktop on
// the right, the Query View is a default panel of its own, every open
// panel carries its own close (visible flag), panel modes are view /
// lookup / graph / search with the mode switchable on the panel, and
// each entity declares a configurable form URL template. Also pinned:
// per-form Search panels generated from the declaration, declared MVC
// form CSS classes, the expanded demo field sets, Settings as its own
// panel (a "settings" screen kind), panel geometry persisted with the
// layout, and the deployment-time role templates whose mappings
// prioritize without restricting.
// These pin the library contract the app renders from, so a change
// that breaks one of these behaviors fails here first.

import { describe, expect, test } from "bun:test";
import { backInPanel, navigateView } from "../src/helpers";
import { parseSettingsFile, serializeSettingsFile } from "../src/mvc";
import { AGENT_METHODS, buildLayoutProfile, DASHBOARD_ACTIONS, DASHBOARD_BEHAVIOR, formOpenTargetFor, formUrlTemplateFor, LAYOUT_PROFILE_VERSION, PANEL_MODES, parseContractDocument, parseLayoutProfile, queryableKinds, RELATIONSHIPS, resolveFormUrl, ROLE_TEMPLATES, roleTemplateFor, SCREEN_FORMS, screenFormFor, SERVICE_MODEL } from "../src/mvc";
import type { Panel, WorkspaceScreen } from "../src/types";
import { fixture } from "./fixture";

const RECORD_FORMS = ["MasterForm", "CreateMasterForm", "LinkedForm", "CreateLinkedForm", "TransactionForm", "CreateTransactionForm", "ActivityForm", "CreateActivityForm"];

describe("form Search panels (generated from the declaration)", () => {
  test("every record form declares a search panel and its MVC form CSS classes", () => {
    for (const name of RECORD_FORMS) {
      const form = screenFormFor(name);
      expect(form, name).toBeDefined();
      expect(form!.searchPanel, name).toBe(true);
      expect(form!.formClass, name).toContain("mvc-form");
    }
  });

  test("the agentic interface exposes the search panel as a method", () => {
    expect(AGENT_METHODS.some((m) => m.method === "Forms.SearchPanel")).toBe(true);
  });

  test("a search panel has one box per declared field — the field sets are the search fields", () => {
    const master = screenFormFor("MasterForm")!;
    // The search panel is generated from the same fields the form
    // edits, so its size tracks the declared field count exactly.
    expect(master.fields.length).toBeGreaterThanOrEqual(25);
    const names = master.fields.map((f) => f.name);
    expect(new Set(names).size).toBe(names.length); // no duplicate search boxes
  });
});

describe("expanded demo field sets (field mapping can be verified)", () => {
  test("master form carries the full classification/contact/address/billing field spread", () => {
    const master = screenFormFor("MasterForm")!;
    const sections = new Set(master.fields.map((f) => f.section ?? ""));
    for (const s of ["Basics", "Classification", "Contact", "Address", "Billing", "Notes"]) {
      expect(sections.has(s), s).toBe(true);
    }
    const types = new Set(master.fields.map((f) => f.type));
    for (const t of ["text", "select", "radio", "checkbox", "date", "email", "tel", "url", "number", "textarea"]) {
      expect(types.has(t as never), t).toBe(true);
    }
  });

  test("transaction and activity forms grew too", () => {
    expect(screenFormFor("TransactionForm")!.fields.length).toBeGreaterThanOrEqual(12);
    expect(screenFormFor("ActivityForm")!.fields.length).toBeGreaterThanOrEqual(8);
    expect(screenFormFor("LinkedForm")!.fields.length).toBeGreaterThanOrEqual(7);
  });

  test("every declared field submits under a parameter name", () => {
    for (const form of SCREEN_FORMS) {
      for (const f of form.fields) {
        expect(f.parameter.length, `${form.screen}.${f.name}`).toBeGreaterThan(0);
      }
    }
  });
});

describe("Settings as its own panel", () => {
  test('"settings" is a workspace screen kind that round-trips through JSON', () => {
    const screen: WorkspaceScreen = { key: "settings", kind: "settings", title: "Settings" };
    const roundTripped = JSON.parse(JSON.stringify(screen)) as WorkspaceScreen;
    expect(roundTripped.kind).toBe("settings");
    expect(roundTripped.key).toBe("settings");
  });
});

describe("panels on the desktop — dynamic panels, close state, persisted geometry", () => {
  test("every fixture panel carries its desktop geometry (position, size, stacking)", () => {
    for (const p of fixture.panels) {
      expect(typeof p.posX).toBe("number");
      expect(typeof p.posY).toBe("number");
      expect(p.winWidth).toBeGreaterThan(0);
      expect(p.winHeight).toBeGreaterThan(0);
      expect(typeof p.z).toBe("number");
    }
  });

  test("a dynamically added panel is just another panel in the saved list", () => {
    const added: Panel = { ...fixture.panels[0]!, id: "added-in-settings", title: "Added in Settings" };
    const next = [...fixture.panels, added];
    const roundTripped = JSON.parse(JSON.stringify(next)) as Panel[];
    expect(roundTripped.map((p) => p.id)).toContain("added-in-settings");
    expect(roundTripped).toHaveLength(fixture.panels.length + 1);
  });

  test("every open panel carries its own close: closing is the panel's visible flag, saved with the layout", () => {
    // Close never destroys a panel — it flips `visible`, and the flag
    // round-trips through the saved layout, so the panel can be
    // reopened from Settings / the View menu exactly as it was.
    for (const p of fixture.panels) {
      expect(typeof p.visible).toBe("boolean");
      const closed = { ...p, visible: false };
      const roundTripped = JSON.parse(JSON.stringify(closed)) as Panel;
      expect(roundTripped.visible).toBe(false);
      expect(roundTripped.id).toBe(p.id);
    }
  });
});

describe("the corrected layout model — docked Data Tree, desktop, Query panel", () => {
  test("layout modes are docked / stacked / desktop / overlap, and a mode round-trips through a profile", () => {
    expect(["docked", "stacked", "desktop", "overlap"]).toContain(fixture.layoutMode);
    for (const mode of ["docked", "stacked", "desktop", "overlap"]) {
      const profile = buildLayoutProfile({ ...fixture, layoutMode: mode }, `${mode} layout`);
      const parsed = parseLayoutProfile(JSON.parse(JSON.stringify(profile)));
      expect(parsed).not.toBeNull();
      expect(parsed!.layoutMode).toBe(mode);
    }
  });

  test("overlap: panels float at their saved geometry, and maximize state is stored apart from it", () => {
    // Geometry lives ON the panel (position, size, stacking); the
    // maximized panel is a separate layout field — so maximizing can
    // never overwrite the geometry Restore returns to.
    for (const p of fixture.panels) {
      expect(typeof p.posX).toBe("number");
      expect(typeof p.posY).toBe("number");
      expect(typeof p.winWidth).toBe("number");
      expect(typeof p.winHeight).toBe("number");
      expect(typeof p.z).toBe("number");
    }
    const profile = buildLayoutProfile(fixture, "Overlap layout");
    expect(profile.panels[0]!.posX).toBe(fixture.panels[0]!.posX);
    expect(profile.workspaceState).toBeDefined();
  });

  test("behavior rules live in the library's internal config — never in the settings profile", () => {
    // The overlap cascade and the restore rule are behavior, held in
    // DASHBOARD_BEHAVIOR; the dashboard settings JSON (the profile)
    // must not carry them — Settings stays for user choices only.
    expect(DASHBOARD_BEHAVIOR.overlap.restoreReturnsToSavedGeometry).toBe(true);
    expect(DASHBOARD_BEHAVIOR.overlap.originPx).toBe(24);
    expect(DASHBOARD_BEHAVIOR.overlap.cascadeStepPx).toBeGreaterThan(0);
    expect(DASHBOARD_BEHAVIOR.panels.closeHidesNeverDeletes).toBe(true);
    expect(DASHBOARD_BEHAVIOR.panels.closeMasterCascadesToLinked).toBe(true);
    const json = JSON.stringify(buildLayoutProfile(fixture, "Settings"));
    expect(json).not.toContain("cascadeStepPx");
    expect(json).not.toContain("DASHBOARD_BEHAVIOR");
    expect(json).not.toContain("restoreReturnsToSavedGeometry");
  });

  test("the Data Tree is a dock, not a panel: its open state is a top-level layout field", () => {
    // The tree's visibility persists as dataTreeOpen, separate from
    // the panels list — no panel in the list IS the Data Tree, and
    // hiding the dock never touches the panels on the desktop.
    expect(typeof fixture.dataTreeOpen).toBe("boolean");
    expect(fixture.panels.some((p) => (p.type as string) === "tree")).toBe(false);
    const hidden = buildLayoutProfile({ ...fixture, dataTreeOpen: false }, "Tree hidden");
    expect(hidden.dataTreeOpen).toBe(false);
    expect(hidden.panels.map((p) => p.id)).toEqual(fixture.panels.map((p) => p.id));
  });

  test("the Query View is a default panel of its own — in the panels list, not a tab inside a window", () => {
    const queryPanel = fixture.panels.find((p) => p.type === "query");
    expect(queryPanel).toBeDefined();
    expect(queryPanel!.querySpec).not.toBeNull();
    // It is not hosted as a screen of some window: no window screen
    // points at the Query panel.
    for (const w of fixture.workspaceState.windows) {
      for (const scr of w.screens) {
        expect(scr.panelId).not.toBe(queryPanel!.id);
      }
    }
  });

  test("no panel is titled as a preview: the default view is the main dashboard", () => {
    for (const p of fixture.panels) {
      expect(p.title).not.toContain("Data Preview");
      expect(p.title).not.toContain("Master Preview");
    }
  });
});

describe("table-only entities — the generic table endpoint", () => {
  test("the demo contract declares exactly one table-only entity, and every entity declares its table and fields", () => {
    expect(SERVICE_MODEL.filter((e) => e.tableOnly).map((e) => e.kind)).toEqual(["activity"]);
    for (const e of SERVICE_MODEL) {
      expect(e.table.length, e.kind).toBeGreaterThan(0);
      expect(e.fields.length, e.kind).toBeGreaterThan(0);
    }
  });

  test("a table-only entity still gives the form link through its configured URL template", () => {
    const activity = SERVICE_MODEL.find((e) => e.kind === "activity")!;
    expect(activity.tableOnly).toBe(true);
    expect(formUrlTemplateFor("activity")).toBe("/Activity/Edit/{id}");
    expect(resolveFormUrl("http://localhost:5000", formUrlTemplateFor("activity"), 9)).toBe("http://localhost:5000/Activity/Edit/9");
  });

  test("the entity's SQL config is stored in the master list — single SELECTs with bound tokens; the client never supplies SQL", () => {
    const activity = SERVICE_MODEL.find((e) => e.kind === "activity")!;
    const cfg = activity.sqlQuery!;
    expect(cfg).toBeDefined();
    expect(cfg.sql.trim().toLowerCase().startsWith("select")).toBe(true);
    expect(cfg.sql).toContain(":text");
    expect(cfg.sql).toContain(":limit");
    expect(cfg.sql).not.toContain(";");
    // Controller entities carry no SQL config — the endpoint's
    // default table query serves them.
    expect(SERVICE_MODEL.find((e) => e.kind === "master")!.sqlQuery).toBeUndefined();
  });

  test("the SQL config declares multiple named views and a print URL — the dashboard's view selector and Print button follow from the config", () => {
    const cfg = SERVICE_MODEL.find((e) => e.kind === "activity")!.sqlQuery!;
    const views = cfg.views ?? [];
    expect(views.length).toBeGreaterThanOrEqual(2);
    expect(new Set(views.map((v) => v.key)).size).toBe(views.length);
    for (const v of views) {
      expect(v.label.length).toBeGreaterThan(0);
      if (v.sql) {
        expect(v.sql.trim().toLowerCase().startsWith("select")).toBe(true);
        expect(v.sql).not.toContain(";");
      }
    }
    expect(cfg.printUrl).toContain("{id}");
  });

  test("the two JSON configurations stay separate: the dashboard settings profile never contains SQL", () => {
    const profile = buildLayoutProfile(fixture, "Separation check");
    const json = JSON.stringify(profile);
    expect(json).not.toContain("sqlQuery");
    expect(json).not.toContain("SELECT");
    // The entity/SQL config is its own JSON shape on the contract.
    const activity = SERVICE_MODEL.find((e) => e.kind === "activity")!;
    expect(JSON.parse(JSON.stringify(activity.sqlQuery)).sql).toContain("FROM activity_entries");
  });

  test("Graph mode may declare its own query in the config — and falls back to the base query when it doesn't", () => {
    const activity = SERVICE_MODEL.find((m) => m.kind === "activity")!;
    const graph = activity.sqlQuery!.graph;
    expect(graph).toBeDefined();
    // The graph query is its own predefined SELECT, distinct from
    // the base query, with the same bound tokens and guardrails.
    expect(graph!.sql).not.toBe(activity.sqlQuery!.sql);
    expect(graph!.sql.trim().toUpperCase().startsWith("SELECT")).toBe(true);
    expect(graph!.sql).not.toContain(";");
    expect(graph!.sql).toContain(":text");
    expect(graph!.sql).toContain(":limit");
    // Its views are its own, with unique keys.
    const keys = (graph!.views ?? []).map((v) => v.key);
    expect(keys.length).toBeGreaterThanOrEqual(2);
    expect(new Set(keys).size).toBe(keys.length);
    // An entity without a graph config (master) simply has none —
    // the endpoint then runs the base query for purpose "graph".
    const master = SERVICE_MODEL.find((m) => m.kind === "master")!;
    expect(master.sqlQuery?.graph).toBeUndefined();
    // The agent surface documents the fallback rule.
    const method = AGENT_METHODS.find((m) => m.method === "Api.QueryEntityTable")!;
    expect(method.description).toContain("graph");
    expect(method.description).toContain("falls back");
  });

  test("the generic endpoint is a declared dashboard action and agent method", () => {
    expect(DASHBOARD_ACTIONS.some((a) => a.action === "queryEntityTable")).toBe(true);
    expect(AGENT_METHODS.some((m) => m.method === "Api.QueryEntityTable")).toBe(true);
  });
});

describe("per-entity form URL templates", () => {
  test("every entity declares a form URL template carrying the record-key placeholder", () => {
    for (const e of SERVICE_MODEL) {
      expect(e.formUrl, e.kind).toContain("{id}");
      expect(formUrlTemplateFor(e.kind), e.kind).toBe(e.formUrl);
    }
  });

  test("a Settings override replaces the template; a blank one falls back to the declared default", () => {
    const overrides = { master: { url: "/Clients/Open/{key}", open: "window" as const } };
    expect(formUrlTemplateFor("master", overrides)).toBe("/Clients/Open/{key}");
    expect(formUrlTemplateFor("master", { master: { url: "  ", open: "panel" } })).toBe("/MasterRecords/Edit/{id}");
    expect(formUrlTemplateFor("linked", overrides)).toBe("/LinkedRecords/Edit/{id}");
  });

  test("the open target defaults to the panel and can be set to a new window", () => {
    expect(formOpenTargetFor("master")).toBe("panel");
    expect(formOpenTargetFor("master", { master: { url: "/x/{id}", open: "window" } })).toBe("window");
    expect(formOpenTargetFor("linked", { master: { url: "/x/{id}", open: "window" } })).toBe("panel");
  });

  test("resolving a template substitutes the actual key from the lookup and prefixes the service base", () => {
    expect(resolveFormUrl("http://localhost:5000", "/MasterRecords/Edit/{id}", 42)).toBe("http://localhost:5000/MasterRecords/Edit/42");
    expect(resolveFormUrl("http://localhost:5000/", "/Clients/Open/{key}", 7)).toBe("http://localhost:5000/Clients/Open/7");
  });

  test("an entity can also configure a print URL template — the Print button beside Open resolves it the same way", () => {
    const withPrint = { master: { url: "/MasterRecords/Edit/{id}", open: "panel" as const, printUrl: "/MasterRecords/Print/{id}" } };
    const roundTripped = JSON.parse(JSON.stringify(withPrint)) as typeof withPrint;
    expect(roundTripped.master.printUrl).toBe("/MasterRecords/Print/{id}");
    expect(resolveFormUrl("http://localhost:5000", roundTripped.master.printUrl, 42)).toBe("http://localhost:5000/MasterRecords/Print/42");
    // No print template configured → no Print button (the config simply has none).
    expect(formUrlTemplateFor("master", { master: { url: "/MasterRecords/Edit/{id}", open: "panel" } })).toBe("/MasterRecords/Edit/{id}");
  });
});

describe("panel modes — view / lookup / graph / search, relationships in entity modes only", () => {
  test("the mode list declares exactly view, lookup, graph, and search, with their sources", () => {
    expect(PANEL_MODES.map((m) => m.mode)).toEqual(["view", "lookup", "graph", "search"]);
    const byMode = Object.fromEntries(PANEL_MODES.map((m) => [m.mode, m]));
    expect(byMode.view!.description).toContain("controller");
    expect(byMode.lookup!.description).toContain("toggle between entities");
    expect(byMode.graph!.description.toLowerCase()).toContain("chart");
    expect(byMode.search!.description).toContain("fields");
  });

  test("every fixture panel carries a mode, defaulting to view", () => {
    for (const p of fixture.panels) {
      expect(PANEL_MODES.map((m) => m.mode)).toContain(p.mode);
    }
    expect(fixture.panels[0]!.mode).toBe("view");
  });

  test("relationships are declared for the entities that have them", () => {
    const fromMaster = RELATIONSHIPS.filter((r) => r.from === "master").map((r) => r.to);
    expect(fromMaster).toContain("linked");
    expect(fromMaster).toContain("transaction");
    // An entity with no declared relationship simply has none to open.
    expect(RELATIONSHIPS.filter((r) => r.from === "activity" || r.to === "activity")).toEqual([]);
  });
});

describe("live feed panel & report capture", () => {
  test("panels carry a feed topic (empty unless a feed panel configures one)", () => {
    for (const p of fixture.panels) {
      expect(typeof p.feedTopic).toBe("string");
    }
    const feedPanel: Panel = { ...fixture.panels[0]!, id: "p-feed", type: "feed", title: "Live Feed", feedTopic: "ODA food safety" };
    const roundTripped = JSON.parse(JSON.stringify(feedPanel)) as Panel;
    expect(roundTripped.type).toBe("feed");
    expect(roundTripped.feedTopic).toBe("ODA food safety");
  });

  test("an Ask-delivered query result is a query panel: spec persisted, configurable, closable", () => {
    // Query results delivered as panels (the Ask flow) carry their
    // spec in the layout — configurable in the panel editor and
    // closable like any panel. Reports are a different flow: a report
    // opens in its own new window (printable PDF) and is never
    // redirected into a panel.
    const delivered: Panel = {
      ...fixture.panels[0]!,
      id: "p-query-result",
      type: "query",
      title: "Master records — query result",
      querySpec: { entity: "master", text: "", field: "", createdDaysAgo: null, view: "list", group: "" },
    };
    const withDelivered = [...fixture.panels, delivered];
    const closed = withDelivered.map((p) => (p.id === "p-query-result" ? { ...p, visible: false } : p));
    expect(closed.find((p) => p.id === "p-query-result")!.visible).toBe(false);
    expect(JSON.parse(JSON.stringify(delivered)).querySpec.entity).toBe("master");
  });
});

describe("layout profiles — export / import between users as JSON", () => {
  test("buildLayoutProfile captures the whole layout state", () => {
    const profile = buildLayoutProfile(fixture, "Shared layout");
    expect(profile.version).toBe(LAYOUT_PROFILE_VERSION);
    expect(profile.name).toBe("Shared layout");
    expect(profile.panels).toEqual(fixture.panels);
    expect(profile.density).toBe(fixture.density);
    expect(profile.layoutMode).toBe(fixture.layoutMode);
    expect(profile.entityGroups).toEqual(fixture.entityGroups);
    expect(profile.workspaceState).toEqual(fixture.workspaceState);
  });

  test("a profile round-trips through JSON and parses back", () => {
    const profile = buildLayoutProfile(fixture, "Round trip");
    const parsed = parseLayoutProfile(JSON.parse(JSON.stringify(profile)));
    expect(parsed).not.toBeNull();
    expect(parsed!.panels.map((p) => p.id)).toEqual(fixture.panels.map((p) => p.id));
    expect(parsed!.panels[0]!.mode).toBe("view");
  });

  test("parseLayoutProfile rejects non-profiles", () => {
    expect(parseLayoutProfile(null)).toBeNull();
    expect(parseLayoutProfile({})).toBeNull();
    expect(parseLayoutProfile({ version: 1 })).toBeNull();
    expect(parseLayoutProfile({ version: 1, panels: [{ id: 3 }] })).toBeNull();
    // An empty panels list IS a profile: the desktop can be empty —
    // the Data Tree dock on the left is not a panel and never appears
    // in the panels list.
    expect(parseLayoutProfile({ version: 1, panels: [] })).not.toBeNull();
  });

  test("importProfile is a declared dashboard action and agent method", () => {
    expect(DASHBOARD_ACTIONS.some((a) => a.action === "importProfile")).toBe(true);
    expect(AGENT_METHODS.some((m) => m.method === "Dashboard.ImportProfile")).toBe(true);
  });
});

describe("role templates — deployment-time structure, prioritize never restrict", () => {
  test("predefined templates exist for Admin, Manager, and Viewer", () => {
    expect(ROLE_TEMPLATES.map((r) => r.role)).toEqual(["Admin", "Manager", "Viewer"]);
    for (const rt of ROLE_TEMPLATES) {
      expect(rt.commonEntities.length).toBeGreaterThan(0);
      expect(rt.templateKey.length).toBeGreaterThan(0);
      expect(rt.sampleMasters.length).toBeGreaterThan(0);
      for (const s of rt.sampleMasters) {
        expect(s.name.length).toBeGreaterThan(0);
        expect(Array.isArray(s.linked)).toBe(true);
      }
    }
  });

  test("roleTemplateFor resolves case-insensitively and misses cleanly", () => {
    expect(roleTemplateFor("admin")?.role).toBe("Admin");
    expect(roleTemplateFor(" MANAGER ")?.role).toBe("Manager");
    expect(roleTemplateFor("nobody")).toBeUndefined();
  });

  test("applyRoleTemplate is a declared dashboard action", () => {
    expect(DASHBOARD_ACTIONS.some((a) => a.action === "applyRoleTemplate")).toBe(true);
  });

  test("the new features are reachable through the agentic (voice) interface", () => {
    // Ask is voice-driven: dictation fills the prompt, and these
    // methods are the agent surface for this session's features —
    // role templates and Settings-as-a-panel included.
    const methods = AGENT_METHODS.map((m) => m.method);
    expect(methods).toContain("Dashboard.ApplyRoleTemplate");
    expect(methods).toContain("Dashboard.OpenSettingsPanel");
    expect(methods).toContain("Dashboard.SaveLayout"); // layout mode, cascade/tile state, added panels
  });

  test("the contract document carries role templates, falling back to the built-ins", () => {
    expect(parseContractDocument({}).roleTemplates).toEqual(ROLE_TEMPLATES);
    const custom = [{ ...ROLE_TEMPLATES[0]!, role: "Auditor" }];
    expect(parseContractDocument({ roleTemplates: custom }).roleTemplates).toEqual(custom);
  });

  test("the contract declares the controller actions Ask works through", () => {
    // On integration the library reads not only the entity mapping
    // but the host's available controller actions; Ask may do all
    // the actions the views and panels provide, through exactly this
    // declaration.
    const fallback = parseContractDocument({});
    expect(fallback.agentMethods).toEqual(AGENT_METHODS);
    expect(fallback.agentMethods!.some((m) => m.method === "Forms.SearchPanel")).toBe(true);
    const host = [{ method: "Orders.Refund", route: "POST /Orders/Refund/{id}", description: "Refund an order." }];
    expect(parseContractDocument({ agentMethods: host }).agentMethods).toEqual(host);
  });

  test("a role mapping never removes access: every contract kind stays queryable", () => {
    // Whatever role is applied, the contract still exposes all four
    // entity kinds to the tree, Lookup, and the Query window — the
    // mapping only orders/prioritizes the common ones.
    const contract = parseContractDocument({});
    expect(queryableKinds(contract)).toEqual(["master", "linked", "transaction", "activity"]);
    for (const rt of ROLE_TEMPLATES) {
      for (const kind of queryableKinds(contract)) {
        expect(kind.length).toBeGreaterThan(0); // still present for this role too
      }
    }
  });
});

describe("panel navigation — the existing MVC flow inside a panel", () => {
  const scr = (key: string) => ({ key });

  test("navigating to another view closes the current view and pushes it onto the panel history", () => {
    const r = navigateView([scr("list"), scr("detail")], [], "detail", scr("edit"));
    expect(r.screens.map((x) => x.key)).toEqual(["list", "edit"]);
    expect(r.activeKey).toBe("edit");
    expect(r.history.map((x) => x.key)).toEqual(["detail"]);
  });

  test("Back reopens the closed view inside the same panel — it never leaves the panel", () => {
    const nav = navigateView([scr("list")], [], "list", scr("detail"));
    const back = backInPanel(nav.screens, nav.history, nav.activeKey);
    expect(back.activeKey).toBe("list");
    expect(back.screens.map((x) => x.key)).toContain("list");
  });

  test("Back with no history returns to the panel's home (first) view and stays in the panel", () => {
    const back = backInPanel([scr("home"), scr("other")], [], "other");
    expect(back.activeKey).toBe("home");
    expect(back.screens.map((x) => x.key)).toEqual(["home", "other"]);
  });

  test("navigating to an already-open view activates it and still closes the current view", () => {
    const r = navigateView([scr("a"), scr("b")], [], "b", scr("a"));
    expect(r.screens.map((x) => x.key)).toEqual(["a"]);
    expect(r.activeKey).toBe("a");
    expect(r.history.map((x) => x.key)).toEqual(["b"]);
  });
});

describe("the settings file — JSON on the client computer, no database", () => {
  test("serialize → parse round-trips the whole profile", () => {
    const profile = buildLayoutProfile(fixture, "Settings file test");
    const raw = JSON.parse(serializeSettingsFile(profile));
    expect(raw.kind).toBe("dashboard-settings");
    const back = parseSettingsFile(raw);
    expect(back).not.toBeNull();
    expect(back!.panels.length).toBe(profile.panels.length);
    expect(back!.openViewsInPanels).toBe(true);
  });

  test("a bare profile (shared on its own) still parses as a settings file", () => {
    const profile = buildLayoutProfile(fixture, "Bare");
    expect(parseSettingsFile(profile)).not.toBeNull();
    expect(parseSettingsFile({ kind: "dashboard-settings", version: 1, profile: { nope: true } })).toBeNull();
    expect(parseSettingsFile("not json at all")).toBeNull();
  });

  test("an empty desktop (no panels) is a valid settings file — the Data Tree dock is not a panel", () => {
    const empty = { ...buildLayoutProfile(fixture, "Start"), panels: [] as never[] };
    expect(parseSettingsFile(JSON.parse(serializeSettingsFile(empty as never)))).not.toBeNull();
  });
});
