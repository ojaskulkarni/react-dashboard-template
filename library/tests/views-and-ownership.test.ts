// Ownership, saved views, relationships, export/import, the caller
// context, the grid-engine seam, and the library's standalone
// independence — the 0.3.0 round.
//
// The caller context (user, role, supervisor flag) is PASSED IN by
// the host MVC app; the library never determines it (deriving it
// from the host's sign-in is the host's business). A non-supervisor
// caller's query results default to their own ownership — the
// records whose created-by field names them. The created-by field
// is declared in every demo table's metadata and the mock data
// carries it, so the filter is tested against that metadata here.
// The field is configurable per entity (Settings → Relationships &
// filters) and removable per entity.

import { describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createEntityController } from "../src/controller";
import {
  SERVICE_MODEL,
  SCREEN_FORMS,
  buildViewsExport,
  canAuthorViews,
  filterRowsByOwnership,
  gridEngineAvailable,
  gridRendererFor,
  mergeViewsImport,
  removeSavedView,
  ownershipFieldFor,
  ownershipPasses,
  parseViewsExport,
  registerGridRenderer,
  relationshipsOf,
  scopedCaller,
  type CallerContext,
} from "../src/mvc";
import type { DashboardData } from "../src/types";
import { fixture } from "./fixture";

const SUPERVISOR: CallerContext = { user: "owner", role: "Admin", supervisor: true };
const CLERK: CallerContext = { user: "clerk", role: "Clerk", supervisor: false };
const OWNER_AS_CLERK: CallerContext = { user: "owner", role: "Clerk", supervisor: false };

/** The fixture with the demo tables' mock created-by data: the
 * created-by field declared in the metadata, carried in each
 * record's detail exactly as the demo seed writes it. */
function ownedFixture(): DashboardData {
  const data = structuredClone(fixture);
  data.masterRecords[0]!.detail = "Bread and pastries\nCreated by: owner";
  data.masterRecords[1]!.detail = "Created by: clerk";
  data.transactions[0]!.detail = "Created by: owner";
  data.transactions[1]!.detail = "Created by: clerk";
  // transactions[2] (Bank fee) carries no creator — unrecorded.
  data.activity[0]!.detail = "Created by: clerk";
  data.activity[1]!.detail = "Created by: owner";
  return data;
}

describe("created-by metadata (the demo tables)", () => {
  test("every entity declares a createdBy field, and every record form carries it", () => {
    for (const kind of ["master", "linked", "transaction", "activity"] as const) {
      const model = SERVICE_MODEL.find((m) => m.kind === kind);
      expect(model?.fields.some((f) => f.name === "createdBy"), kind).toBe(true);
    }
    const recordForms = SCREEN_FORMS.filter((f) => f.screen !== "Query" && f.screen !== "ExampleForm");
    expect(recordForms.length).toBeGreaterThanOrEqual(8);
    for (const form of recordForms) {
      expect(form.fields.some((f) => f.name === "createdBy"), form.screen).toBe(true);
    }
  });

  test("the ownership field defaults to createdBy for every entity", () => {
    for (const kind of ["master", "linked", "transaction", "activity"] as const) {
      expect(ownershipFieldFor(kind)).toBe("createdBy");
      expect(ownershipFieldFor(kind, ownedFixture().ownershipConfig)).toBe("createdBy");
    }
  });
});

describe("ownership default for non-supervisors", () => {
  test("ownershipPasses: supervisor passes everything; a non-supervisor passes their own and unrecorded records only", () => {
    expect(ownershipPasses("clerk", SUPERVISOR)).toBe(true);
    expect(ownershipPasses("clerk", CLERK)).toBe(true);
    expect(ownershipPasses("clerk", OWNER_AS_CLERK)).toBe(false);
    expect(ownershipPasses("", OWNER_AS_CLERK)).toBe(true);
    // Case-insensitive on the recorded creator.
    expect(ownershipPasses("CLERK", CLERK)).toBe(true);
  });

  test("lookup with a non-supervisor caller returns only their records (plus unrecorded ones)", () => {
    const data = ownedFixture();
    const controller = createEntityController();
    const asClerk = controller.lookup(data, "master", "", CLERK);
    expect(asClerk.map((h) => h.title)).toEqual(["Globex"]);
    const asOwner = controller.lookup(data, "master", "", OWNER_AS_CLERK);
    expect(asOwner.map((h) => h.title)).toEqual(["Acme Bakery"]);
    const asSupervisor = controller.lookup(data, "master", "", SUPERVISOR);
    expect(asSupervisor.map((h) => h.title).sort()).toEqual(["Acme Bakery", "Globex"]);
    // Transactions: clerk sees the oven repair (theirs) and the bank
    // fee (no creator recorded), not the owner's flour purchase.
    const tx = controller.lookup(data, "transaction", "", CLERK);
    expect(tx.map((h) => h.title).sort()).toEqual(["Bank fee", "Oven repair"]);
  });

  test("lookupCreated applies the same ownership default", () => {
    const data = ownedFixture();
    const controller = createEntityController();
    const now = new Date("2026-01-11T12:00:00");
    const hits = controller.lookupCreated(data, "master", 5, CLERK, now);
    // Acme was created 5 days before "now" but belongs to owner.
    expect(hits).toEqual([]);
    const sup = controller.lookupCreated(data, "master", 5, SUPERVISOR, now);
    expect(sup.map((h) => h.title)).toEqual(["Acme Bakery"]);
  });

  test("filterRowsByOwnership filters panel rows the same way", () => {
    const rows = [
      { id: 1, kind: "master" as const, title: "A", values: { createdBy: "owner" } },
      { id: 2, kind: "master" as const, title: "B", values: { createdBy: "clerk" } },
      { id: 3, kind: "master" as const, title: "C", values: {} },
    ];
    expect(filterRowsByOwnership(rows, "master", CLERK).map((r) => r.title)).toEqual(["B", "C"]);
    expect(filterRowsByOwnership(rows, "master", SUPERVISOR)).toHaveLength(3);
  });
});

describe("the ownership filter is configurable per entity", () => {
  test("a Settings override can point the filter at another field, or remove it", () => {
    const data = ownedFixture();
    const controller = createEntityController();
    // Point the master filter at the meta field: neither master's
    // meta names the clerk, and both records HAVE a meta — so the
    // clerk sees no masters at all under this configuration.
    data.ownershipConfig = { master: { field: "meta" } };
    expect(ownershipFieldFor("master", data.ownershipConfig)).toBe("meta");
    expect(controller.lookup(data, "master", "", CLERK)).toEqual([]);
    // Removed entirely: no ownership filter for masters.
    data.ownershipConfig = { master: { field: "" } };
    expect(ownershipFieldFor("master", data.ownershipConfig)).toBeNull();
    expect(controller.lookup(data, "master", "", CLERK)).toHaveLength(2);
    // Other entities keep their default.
    expect(ownershipFieldFor("transaction", data.ownershipConfig)).toBe("createdBy");
  });
});

describe("the user-scope dropdown (scopedCaller)", () => {
  test("no selection is the default: a non-supervisor falls to the signed-in user, a supervisor stays unfiltered", () => {
    expect(scopedCaller(CLERK, "")).toEqual(CLERK);
    expect(scopedCaller(SUPERVISOR, "")).toEqual(SUPERVISOR);
  });

  test("any caller — supervisor or not — can toggle a panel to another user", () => {
    expect(scopedCaller(SUPERVISOR, "clerk")).toEqual({ user: "clerk", role: "Admin", supervisor: false });
    expect(scopedCaller(CLERK, "owner")).toEqual({ user: "owner", role: "Clerk", supervisor: false });
    // The scoped panel then runs exactly that user's ownership
    // filter, whoever picked it: the clerk scoped to "owner" sees
    // the owner's masters (plus unrecorded ones), not their own.
    const controller = createEntityController();
    const data = ownedFixture();
    const hits = controller.lookup(data, "master", "", scopedCaller(CLERK, "owner"));
    expect(hits.map((h) => h.title)).toEqual(["Acme Bakery"]);
  });

  test("'all' opens the panel to every user's records for any caller", () => {
    expect(scopedCaller(SUPERVISOR, "all")).toEqual(SUPERVISOR);
    // For a non-supervisor the all-users scope is a VIEW scope:
    // the ownership filter passes everything, while the real
    // caller (used for authoring/update gates) is untouched.
    const allScope = scopedCaller(CLERK, "all");
    expect(allScope.user).toBe("clerk");
    const rows = [
      { id: 1, kind: "master" as const, title: "A", values: { createdBy: "owner" } },
      { id: 2, kind: "master" as const, title: "B", values: { createdBy: "clerk" } },
    ];
    expect(filterRowsByOwnership(rows, "master", allScope)).toHaveLength(2);
    // Scoping never mutates the real caller: the clerk is still a
    // non-supervisor for every authorization gate.
    expect(CLERK).toEqual({ user: "clerk", role: "Clerk", supervisor: false });
    expect(canAuthorViews(CLERK)).toBe(false);
  });

  test("only a supervisor caller can author saved views", () => {
    expect(canAuthorViews(SUPERVISOR)).toBe(true);
    expect(canAuthorViews(CLERK)).toBe(false);
  });
});

describe("relationships and saved views (configuration data)", () => {
  test("relationshipsOf falls back to the contract defaults until Settings saves mappings", () => {
    const defaults = relationshipsOf(fixture);
    expect(defaults.map((r) => `${r.from}->${r.to}`)).toEqual(["master->linked", "master->transaction"]);
    const data = structuredClone(fixture);
    data.relationships = [{ id: "r1", from: "transaction", to: "master", via: "masterId", description: "Belongs to" }];
    expect(relationshipsOf(data)).toEqual(data.relationships);
  });

  test("export → import round-trips relationships, filter config, and views — between users too", () => {
    const data = ownedFixture();
    const relationships = [{ id: "r1", from: "master" as const, to: "activity" as const, via: "masterId", description: "Master timeline" }];
    const ownershipConfig = { activity: { field: "" } };
    const savedViews = [
      { id: "v1", name: "Clerk's week", owner: "clerk", entity: "activity" as const, related: "", field: "", text: "", createdDaysAgo: 7, sqlView: "" },
    ];
    const file = buildViewsExport({ relationships, ownershipConfig, savedViews, exportedBy: SUPERVISOR.user });
    expect(file.exportedBy).toBe("owner");
    const parsed = parseViewsExport(JSON.stringify(file));
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    // Another user imports the export: relationships and filter
    // config replace theirs; the view merges in and keeps its
    // original owner's name.
    const current = {
      relationships: [] as typeof relationships,
      ownershipConfig: {},
      savedViews: [
        { id: "v0", name: "Mine", owner: "clerk", entity: "master" as const, related: "", field: "", text: "", createdDaysAgo: null, sqlView: "" },
      ],
    };
    const merged = mergeViewsImport(current, parsed.value);
    expect(merged.relationships).toEqual(relationships);
    expect(merged.ownershipConfig).toEqual({ activity: { field: "" } });
    expect(merged.savedViews.map((v) => v.name)).toEqual(["Mine", "Clerk's week"]);
    expect(merged.savedViews[1]!.owner).toBe("clerk");
    expect(merged.addedViews).toBe(1);
    // Re-importing the same file adds nothing (duplicate names skip).
    const again = mergeViewsImport({ relationships: merged.relationships, ownershipConfig: merged.ownershipConfig, savedViews: merged.savedViews }, parsed.value);
    expect(again.addedViews).toBe(0);
    expect(again.skippedViews).toBe(1);
    // The source data really did carry these, end to end.
    expect(data.masterRecords[0]!.detail).toContain("Created by: owner");
  });

  test("delete removes a saved view from the persisted list (0.8.6) — order kept, input untouched, unknown id a no-op", () => {
    const views = [
      { id: "v0", name: "Mine", owner: "clerk", entity: "master" as const, related: "", field: "", text: "", createdDaysAgo: null, sqlView: "" },
      { id: "v1", name: "E2E Food", owner: "owner", entity: "master" as const, related: "", field: "", text: "Food", createdDaysAgo: null, sqlView: "" },
      { id: "v2", name: "Retest view", owner: "owner", entity: "activity" as const, related: "", field: "", text: "", createdDaysAgo: 7, sqlView: "" },
    ];
    // The delete the Settings control performs: the returned
    // list is what the caller persists as savedViews, so the
    // view is gone from the persisted configuration.
    const after = removeSavedView(views, "v1");
    expect(after.map((v) => v.id)).toEqual(["v0", "v2"]);
    expect(after.map((v) => v.name)).toEqual(["Mine", "Retest view"]);
    // The input list is never mutated (the caller's current
    // state stays intact until the save lands).
    expect(views.map((v) => v.id)).toEqual(["v0", "v1", "v2"]);
    expect(after).not.toBe(views);
    // Deleting the remaining views empties the list; an id that
    // is not saved changes nothing.
    expect(removeSavedView(after, "v0").map((v) => v.id)).toEqual(["v2"]);
    expect(removeSavedView(views, "nope").map((v) => v.id)).toEqual(["v0", "v1", "v2"]);
    expect(removeSavedView([], "v1")).toEqual([]);
  });

  test("parseViewsExport rejects files that are not views exports", () => {
    expect(parseViewsExport("not json").ok).toBe(false);
    expect(parseViewsExport(JSON.stringify({ kind: "something-else" })).ok).toBe(false);
    expect(parseViewsExport(JSON.stringify({ version: 1, kind: "dashboard-views", relationships: [{ id: "x", from: "nope", to: "master", via: "f", description: "" }] })).ok).toBe(false);
  });
});

describe("grid engine seam (Kendo with a regular-list fallback)", () => {
  test("no renderer registered → the kendo engine is unavailable and panels fall back to the list", () => {
    expect(gridEngineAvailable("list")).toBe(true);
    expect(gridEngineAvailable("kendo")).toBe(false);
    expect(gridRendererFor("kendo")).toBeNull();
  });

  test("a host registers its Kendo grid renderer and the engine becomes available", () => {
    const renderer = () => null;
    registerGridRenderer("kendo", renderer);
    expect(gridEngineAvailable("kendo")).toBe(true);
    expect(gridRendererFor("kendo")).toBe(renderer);
    // The "list" engine is the built-in regular list: always
    // available, and hosts never need to register anything for it.
    expect(gridEngineAvailable("list")).toBe(true);
  });
});

describe("standalone library independence", () => {
  test("library sources import nothing outside the package (no demo host, no space backend)", () => {
    const srcDir = join(import.meta.dir, "..", "src");
    for (const file of readdirSync(srcDir).filter((f) => f.endsWith(".ts") || f.endsWith(".tsx"))) {
      const text = readFileSync(join(srcDir, file), "utf8");
      for (const match of text.matchAll(/from\s+"([^"]+)"/g)) {
        const spec = match[1]!;
        // Relative imports stay inside the package; the only bare
        // specifiers allowed are the declared peer dependencies.
        if (spec.startsWith(".")) continue;
        expect(["react", "react-dom", "recharts", "dockview", "dockview-react"], `${file} imports ${spec}`).toContain(spec);
      }
      expect(text.includes("@hatch/space-sdk"), file).toBe(false);
      expect(text.includes("app.db"), file).toBe(false);
    }
  });

  test("the package declares no runtime dependencies — the host supplies the peers", () => {
    const pkg = JSON.parse(readFileSync(join(import.meta.dir, "..", "package.json"), "utf8")) as {
      dependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    expect(pkg.dependencies ?? {}).toEqual({});
    expect(Object.keys(pkg.peerDependencies ?? {}).sort()).toEqual(["dockview", "dockview-react", "react", "react-dom", "recharts"]);
  });
});
