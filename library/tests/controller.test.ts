// Controller-layer tests: views and agents act only through the
// controllers, and the controllers dispatch to the host transport —
// one method per MVC controller action. A recording fake transport
// stands in for the host's API, so these tests prove the dispatch
// (Create/Edit/Delete/Lookup per entity) and the layout persistence
// passthrough without any server.

import { describe, expect, test } from "bun:test";
import { createDashboardController, createEntityController, type DashboardApi } from "../src/controller";
import type { DashboardData } from "../src/types";
import { fixture } from "./fixture";

type Call = { method: string; args: unknown };
function fakeApi(data: DashboardData) {
  const calls: Call[] = [];
  const rec =
    (method: string, result: unknown) =>
    async (args: unknown) => {
      calls.push({ method, args });
      return result;
    };
  const api = {
    getDashboard: rec("getDashboard", data),
    saveLayout: rec("saveLayout", { ok: true }),
    applyTemplate: rec("applyTemplate", { ok: true }),
    unloadTemplate: rec("unloadTemplate", { ok: true }),
    resetLayout: rec("resetLayout", { ok: true }),
    saveAsTemplate: rec("saveAsTemplate", { id: 7 }),
    updateTemplate: rec("updateTemplate", { ok: true }),
    deleteTemplate: rec("deleteTemplate", { ok: true }),
    setLastOpened: rec("setLastOpened", { ok: true }),
    setDeployment: rec("setDeployment", { ok: true }),
    signIn: rec("signIn", { ok: true }),
    addMasterRecord: rec("addMasterRecord", { id: 101 }),
    updateMasterRecord: rec("updateMasterRecord", { ok: true }),
    addLinkedRecord: rec("addLinkedRecord", { id: 102 }),
    updateLinkedRecord: rec("updateLinkedRecord", { ok: true }),
    addTransaction: rec("addTransaction", { id: 103 }),
    updateTransaction: rec("updateTransaction", { ok: true }),
    addActivity: rec("addActivity", { id: 104 }),
    updateActivity: rec("updateActivity", { ok: true }),
    deleteRecord: rec("deleteRecord", { ok: true }),
  } as unknown as DashboardApi;
  return { api, calls };
}

describe("dashboard controller", () => {
  test("load reads through getDashboard", async () => {
    const { api, calls } = fakeApi(fixture);
    const dashboard = createDashboardController(api);
    const data = await dashboard.load();
    expect(data.masterRecords).toHaveLength(2);
    expect(calls.map((c) => c.method)).toEqual(["getDashboard"]);
  });

  test("saveLayout passes every persisted layout field through untouched", async () => {
    const { api, calls } = fakeApi(fixture);
    const dashboard = createDashboardController(api);
    const args = {
      panels: fixture.panels,
      density: fixture.density,
      panelCount: 1,
      entityClickTarget: "form" as const,
      dataTreeOpen: false,
      dataTreeState: fixture.dataTreeState,
      maximizedPanelId: "p-master",
      workspaceState: fixture.workspaceState,
      entityGroups: fixture.entityGroups,
      layoutFilter: "bakery",
    };
    await dashboard.saveLayout(args);
    expect(calls).toHaveLength(1);
    // The whole point of the persistence contract: what the layout saves
    // is exactly what comes back — closed stays closed, maximized and
    // tree state restore, groups/roles and the filter ride along.
    expect(calls[0]!.args).toEqual(args);
  });
});

describe("entity controller — Create/Edit/Delete dispatch", () => {
  test("add dispatches per entity to the Create transport method", async () => {
    const { api, calls } = fakeApi(fixture);
    const entities = createEntityController(api);
    await entities.add("master", { name: "New Biz", meta: "Retail", detail: "" });
    await entities.add("linked", { masterId: 1, label: "Annex", detail: "" });
    await entities.add("transaction", { label: "Sale", amount: "10.00", status: "Paid" });
    await entities.add("activity", { text: "Opened", timeLabel: "08:00" });
    expect(calls.map((c) => c.method)).toEqual(["addMasterRecord", "addLinkedRecord", "addTransaction", "addActivity"]);
    expect(calls[1]!.args).toEqual({ masterId: 1, label: "Annex", detail: "" });
  });

  test("add linked without a master is refused before any call", async () => {
    const { api, calls } = fakeApi(fixture);
    const entities = createEntityController(api);
    await expect(entities.add("linked", { label: "Orphan" })).rejects.toThrow("master record");
    expect(calls).toHaveLength(0);
  });

  test("modify dispatches per entity to the Edit transport method", async () => {
    const { api, calls } = fakeApi(fixture);
    const entities = createEntityController(api);
    await entities.modify("master", 1, { name: "Acme Bakery II", meta: "Small business", detail: "" });
    await entities.modify("transaction", 21, { label: "Flour purchase", amount: "121.00", status: "Paid", dateLabel: "Jan 3", detail: "" });
    expect(calls.map((c) => c.method)).toEqual(["updateMasterRecord", "updateTransaction"]);
    expect((calls[0]!.args as { id: number }).id).toBe(1);
  });

  test("remove goes through the Delete action with kind + id", async () => {
    const { api, calls } = fakeApi(fixture);
    const entities = createEntityController(api);
    await entities.remove("transaction", 22);
    expect(calls).toEqual([{ method: "deleteRecord", args: { kind: "transaction", id: 22 } }]);
  });
});

// The caller context the host passes to the query methods: this
// suite's default caller is a supervisor (results unfiltered, the
// pre-ownership behavior); the ownership suite in
// views-and-ownership.test.ts covers the filtered callers.
const SUPERVISOR = { user: "owner", role: "Admin", supervisor: true };

describe("lookup — the Query window's search (API-controller JSON in the host)", () => {
  test("blank query returns the whole table (the reporting/export base)", () => {
    const { api } = fakeApi(fixture);
    const entities = createEntityController(api);
    expect(entities.lookup(fixture, "master", "", SUPERVISOR)).toHaveLength(2);
    expect(entities.lookup(fixture, "linked", "", SUPERVISOR)).toHaveLength(2);
    expect(entities.lookup(fixture, "transaction", "", SUPERVISOR)).toHaveLength(3);
    expect(entities.lookup(fixture, "activity", "", SUPERVISOR)).toHaveLength(2);
  });

  test("matches by name, label, status, and #key", () => {
    const { api } = fakeApi(fixture);
    const entities = createEntityController(api);
    expect(entities.lookup(fixture, "master", "bakery", SUPERVISOR).map((h) => h.title)).toEqual(["Acme Bakery"]);
    expect(entities.lookup(fixture, "transaction", "pending", SUPERVISOR).map((h) => h.id)).toEqual([22]);
    expect(entities.lookup(fixture, "master", "2", SUPERVISOR).map((h) => h.title)).toEqual(["Globex"]);
    expect(entities.lookup(fixture, "linked", "van", SUPERVISOR).map((h) => h.subtitle)).toEqual(["under Acme Bakery"]);
  });

  test("lookupField searches only the named field (the declared-parameter search)", () => {
    const { api } = fakeApi(fixture);
    const entities = createEntityController(api);
    // "paid" is a status, not a label: field=label finds nothing, field=status finds both.
    expect(entities.lookupField(fixture, "transaction", "label", "paid", SUPERVISOR)).toHaveLength(0);
    expect(entities.lookupField(fixture, "transaction", "status", "paid", SUPERVISOR).map((h) => h.id)).toEqual([21, 23]);
    // The worked example: search the master table on the business name.
    expect(entities.lookupField(fixture, "master", "name", "acme", SUPERVISOR).map((h) => h.title)).toEqual(["Acme Bakery"]);
    expect(entities.lookupField(fixture, "master", "name", "small business", SUPERVISOR)).toHaveLength(0);
    expect(entities.lookupField(fixture, "master", "meta", "small business", SUPERVISOR)).toHaveLength(1);
  });
});

describe("created-date lookup (the API controller's createdDaysAgo condition)", () => {
  // The fixture's "now": Jan 11, 2026. Acme Bakery (a small business —
  // the master table) was created Jan 6, five days earlier.
  const now = new Date(2026, 0, 11, 12, 0, 0);

  test("worked example: 'give me the list of new small businesses created five days ago'", () => {
    const { api } = fakeApi(fixture);
    const entities = createEntityController(api);
    // Entity resolved from the contract: small businesses = master.
    // Condition resolved from the declared createdAt field: 5 days ago.
    const hits = entities.lookupCreated(fixture, "master", 5, SUPERVISOR, now);
    expect(hits.map((h) => h.title)).toEqual(["Acme Bakery"]);
    expect(hits[0]!.subtitle).toBe("Small business");
  });

  test("created today and yesterday resolve to their own days", () => {
    const { api } = fakeApi(fixture);
    const entities = createEntityController(api);
    expect(entities.lookupCreated(fixture, "master", 0, SUPERVISOR, now).map((h) => h.title)).toEqual(["Globex"]);
    expect(entities.lookupCreated(fixture, "master", 1, SUPERVISOR, now)).toHaveLength(0);
    expect(entities.lookupCreated(fixture, "transaction", 5, SUPERVISOR, now).map((h) => h.title)).toEqual(["Flour purchase"]);
    expect(entities.lookupCreated(fixture, "transaction", 0, SUPERVISOR, now).map((h) => h.title)).toEqual(["Oven repair", "Bank fee"]);
    expect(entities.lookupCreated(fixture, "activity", 5, SUPERVISOR, now).map((h) => h.title)).toEqual(["Delivery completed"]);
  });

  test("linked records follow their master record's creation day", () => {
    const { api } = fakeApi(fixture);
    const entities = createEntityController(api);
    expect(entities.lookupCreated(fixture, "linked", 5, SUPERVISOR, now).map((h) => h.title)).toEqual(["Storefront", "Delivery van"]);
    expect(entities.lookupCreated(fixture, "linked", 0, SUPERVISOR, now)).toHaveLength(0);
  });
});
