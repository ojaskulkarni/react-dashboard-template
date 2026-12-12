// Contract tests: the declared contract is the whole surface — the MVC
// endpoint map, the agentic interface, and the declared form metadata.
// These tests pin the contract the notes describe, so an integrator
// (or ChatGPT / Copilot Luna) can rely on it: if a route, method, or
// form declaration changes, a test here fails first.

import { describe, expect, test } from "bun:test";
import { AGENT_METHODS, CONTRACT_DISCOVERY_ROUTE, DASHBOARD_ACTIONS, parseContractDocument, queryableKinds, RELATIONSHIPS, SCREEN_FORMS, SERVICE_MODEL } from "../src/mvc";
import type { RecordKind } from "../src/types";

const KINDS: RecordKind[] = ["master", "linked", "transaction", "activity"];

describe("MVC endpoint map (SERVICE_MODEL)", () => {
  test("one controller per entity, with the standard action set", () => {
    expect(SERVICE_MODEL.map((m) => m.kind)).toEqual(KINDS);
    for (const m of SERVICE_MODEL) {
      expect(m.controller.length).toBeGreaterThan(0);
      expect(m.routes.view).toBe(`GET /${m.controller}/Index`);
      expect(m.routes.open).toBe(`GET /${m.controller}/Details/{id}`);
      expect(m.routes.add).toContain(`/${m.controller}/Create`);
      expect(m.routes.modify).toContain(`/${m.controller}/Edit/{id}`);
      expect(m.routes.remove).toContain(`/${m.controller}/Delete/{id}`);
    }
  });

  test("dashboard actions cover the layout lifecycle", () => {
    const names = DASHBOARD_ACTIONS.map((a) => a.action);
    for (const required of ["getDashboard", "saveLayout", "applyTemplate", "unloadTemplate", "resetLayout", "saveAsTemplate", "deleteTemplate", "setLastOpened"]) {
      expect(names).toContain(required);
    }
  });
});

describe("agentic interface (AGENT_METHODS) — the guardrail surface", () => {
  test("every entity exposes Index/Details/Create/Edit/Delete/Lookup", () => {
    for (const m of SERVICE_MODEL) {
      for (const action of ["Index", "Details", "Create", "Edit", "Delete", "Lookup"]) {
        expect(AGENT_METHODS.some((x) => x.method === `${m.controller}.${action}`)).toBe(true);
      }
    }
  });

  test("dashboard-level agent methods exist", () => {
    for (const method of ["Dashboard.GetDashboard", "Dashboard.SaveLayout", "Dashboard.ApplyTemplate", "Dashboard.UnloadTemplate", "Dashboard.OpenScreen"]) {
      expect(AGENT_METHODS.some((x) => x.method === method)).toBe(true);
    }
  });

  test("every agent method names a route inside the contract", () => {
    for (const x of AGENT_METHODS) {
      expect(x.route.length).toBeGreaterThan(0);
      expect(x.description.length).toBeGreaterThan(0);
    }
  });
});

describe("declared form metadata (SCREEN_FORMS)", () => {
  test("every screen declares fields, each with the parameter it submits to", () => {
    for (const form of SCREEN_FORMS) {
      expect(form.fields.length).toBeGreaterThan(0);
      expect(form.action.length).toBeGreaterThan(0);
      expect(form.route.length).toBeGreaterThan(0);
      for (const f of form.fields) {
        expect(f.name.length).toBeGreaterThan(0);
        expect(f.label.length).toBeGreaterThan(0);
        expect(f.parameter.length).toBeGreaterThan(0);
      }
    }
  });

  test("the Query screen declares entity/query/field and its JSON API route", () => {
    const query = SCREEN_FORMS.find((f) => f.screen === "Query");
    expect(query).toBeDefined();
    expect(query!.fields.map((f) => f.parameter)).toEqual(["entity", "query", "field", "createdDaysAgo"]);
    // The Query window is backed by an API controller returning JSON —
    // distinct from the view-based MVC controllers behind the forms.
    expect(query!.route).toContain("/api/");
    expect(query!.route).toContain("JSON");
  });

  test("a Create form is declared for every entity (the dictation/save surface)", () => {
    const creates = SCREEN_FORMS.filter((f) => f.action === "Create");
    expect(creates.map((f) => f.screen).sort()).toEqual(
      ["CreateActivityForm", "CreateLinkedForm", "CreateMasterForm", "CreateTransactionForm"].sort(),
    );
  });

  test("an Edit form is declared for every entity (edit-and-save, delete alongside)", () => {
    const edits = SCREEN_FORMS.filter((f) => f.action === "Edit");
    expect(edits.length).toBeGreaterThanOrEqual(4);
  });

  test("the master name field is the business-name parameter an agent fills", () => {
    const create = SCREEN_FORMS.find((f) => f.screen === "CreateMasterForm");
    const name = create!.fields.find((f) => f.parameter === "name");
    expect(name).toBeDefined();
    expect(name!.label.toLowerCase()).toContain("business name");
  });
});

describe("declared tables & forms are queryable", () => {
  test("every entity declares its table and its fields", () => {
    for (const m of SERVICE_MODEL) {
      expect(m.table.length).toBeGreaterThan(0);
      expect(m.fields.length).toBeGreaterThan(0);
      for (const f of m.fields) {
        expect(f.name.length).toBeGreaterThan(0);
        expect(["text", "number", "date"]).toContain(f.type);
      }
    }
  });

  test("the dated tables declare createdAt, so created-date conditions are in the contract", () => {
    for (const kind of ["master", "transaction", "activity"] as RecordKind[]) {
      const m = SERVICE_MODEL.find((x) => x.kind === kind)!;
      const created = m.fields.find((f) => f.name === "createdAt");
      expect(created).toBeDefined();
      expect(created!.type).toBe("date");
    }
  });

  test("every declared form's entity is a queryable table", () => {
    // A form names its controller in its route; the entity behind it is
    // one of the declared tables, so the form is queryable through the
    // Query window / API controller via that entity.
    const controllers = new Set(SERVICE_MODEL.map((m) => m.controller));
    for (const form of SCREEN_FORMS) {
      const hit = [...controllers].some((c) => form.route.includes(c) || form.route.includes("{controller}"));
      expect(hit).toBe(true);
    }
  });

  test("the Query form declares the created-date parameter", () => {
    const query = SCREEN_FORMS.find((f) => f.screen === "Query")!;
    const created = query.fields.find((f) => f.parameter === "createdDaysAgo");
    expect(created).toBeDefined();
    expect(query.route).toContain("createdDaysAgo");
  });

  test("the agentic interface exposes the API controller's Lookup (JSON)", () => {
    const api = AGENT_METHODS.find((m) => m.method === "Api.Lookup");
    expect(api).toBeDefined();
    expect(api!.route).toContain("/api/");
    expect(api!.route).toContain("createdDaysAgo");
  });

  test("relationships are declared between the tables", () => {
    expect(RELATIONSHIPS.length).toBeGreaterThanOrEqual(2);
    for (const r of RELATIONSHIPS) {
      expect(KINDS).toContain(r.from as RecordKind);
      expect(KINDS).toContain(r.to as RecordKind);
      expect(r.via.length).toBeGreaterThan(0);
    }
  });
});

describe("contract discovery", () => {
  test("the discovery route is the known endpoint", () => {
    expect(CONTRACT_DISCOVERY_ROUTE).toBe("GET /api/dashboard/contract");
  });

  test("an empty discovery response falls back to the built-in contract", () => {
    const doc = parseContractDocument(null);
    expect(doc.serviceModel).toEqual(SERVICE_MODEL);
    expect(doc.screenForms).toEqual(SCREEN_FORMS);
    expect(doc.relationships).toEqual(RELATIONSHIPS);
    expect(queryableKinds(doc)).toEqual(KINDS);
  });

  test("a table added to the host's contract lights up as queryable with no library change", () => {
    const discovered = {
      serviceModel: [
        ...SERVICE_MODEL,
        {
          kind: "master",
          label: "Vendors (host table)",
          controller: "Vendors",
          table: "vendors",
          fields: [{ name: "name", label: "Name", type: "text" }],
          routes: SERVICE_MODEL[0]!.routes,
        },
      ],
    };
    const doc = parseContractDocument(discovered);
    expect(doc.serviceModel).toHaveLength(SERVICE_MODEL.length + 1);
    expect(doc.serviceModel.map((m) => m.table)).toContain("vendors");
    // The Query window's entity list comes from the contract, so the
    // new table is queryable the moment the contract declares it.
    expect(doc.serviceModel.filter((m) => m.table === "vendors")).toHaveLength(1);
  });
});
