// Shared fixture: a small but complete DashboardData payload the tests
// run against — two master records (one with linked records), three
// transactions (two under a master, one unassigned), two activity
// entries, one panel, and layout state exercising every persisted
// field (tree, workspace window, groups & roles, layout filter).

import type { DashboardData } from "../src/types";

export const fixture: DashboardData = {
  activeTemplateKey: "none",
  activeTemplateName: "Default",
  panels: [
    {
      id: "p-master",
      type: "master",
      title: "Master records",
      body: "",
      metric: "",
      accent: "indigo",
      entity: "none",
      span: 1,
      height: "normal",
      visible: true,
      values: [],
      progressValue: 0,
      items: [],
      masterItems: [],
      rows: [],
      segments: [],
      entries: [],
      querySpec: null,
    },
    {
      id: "p-query",
      type: "query",
      title: "Master records created 5 days ago",
      body: "",
      metric: "",
      accent: "teal",
      entity: "none",
      span: 2,
      height: "normal",
      visible: true,
      values: [],
      progressValue: 0,
      items: [],
      masterItems: [],
      rows: [],
      segments: [],
      entries: [],
      querySpec: { entity: "master", text: "", field: "", createdDaysAgo: 5, view: "chart", group: "" },
    },
  ],
  density: "comfortable",
  panelCount: 2,
  updatedAt: "2026-01-01T00:00:00.000Z",
  builtinTemplates: [],
  customTemplates: [],
  // Creation dates are fixed so created-date tests are deterministic:
  // against a "now" of Jan 11, Acme Bakery and the flour purchase were
  // created five days earlier (Jan 6); the rest were created that day.
  masterRecords: [
    {
      id: 1,
      name: "Acme Bakery",
      meta: "Small business",
      detail: "Bread and pastries",
      linked: [
        { id: 11, label: "Storefront", detail: "Main street" },
        { id: 12, label: "Delivery van", detail: "One van" },
      ],
      createdAt: "2026-01-06T12:00:00",
    },
    { id: 2, name: "Globex", meta: "Corporation", detail: "", linked: [], createdAt: "2026-01-11T12:00:00" },
  ],
  transactions: [
    { id: 21, masterId: 1, dateLabel: "Jan 3", label: "Flour purchase", amount: "120.00", status: "Paid", detail: "", createdAt: "2026-01-06T12:00:00" },
    { id: 22, masterId: 1, dateLabel: "Jan 4", label: "Oven repair", amount: "340.00", status: "Pending", detail: "", createdAt: "2026-01-11T12:00:00" },
    { id: 23, masterId: null, dateLabel: "Jan 5", label: "Bank fee", amount: "15.00", status: "Paid", detail: "", createdAt: "2026-01-11T12:00:00" },
  ],
  activity: [
    { id: 31, timeLabel: "09:00", text: "Bakery opened", detail: "", createdAt: "2026-01-11T12:00:00" },
    { id: 32, timeLabel: "10:30", text: "Delivery completed", detail: "", createdAt: "2026-01-06T12:00:00" },
  ],
  lastOpenedKey: "",
  serviceBase: "http://localhost:5000",
  colorScheme: "indigo",
  background: "light",
  layoutMode: "docked",
  entityClickTarget: "layout",
  dataTreeOpen: true,
  dataTreeState: { maximized: false, openSections: ["root"], openMasters: [1] },
  maximizedPanelId: "",
  workspaceState: {
    windows: [
      {
        id: "w1",
        title: "Acme Bakery · related",
        open: true,
        minimized: true,
        summary: false,
        screens: [
          { key: "record-master-1", kind: "record", recordKind: "master", recordId: 1, title: "Acme Bakery" },
          { key: "query-transaction", kind: "query", title: "Query: transaction", query: { entity: "transaction", text: "", field: "" } },
          { key: "form-create-transaction", kind: "form", title: "Add transaction — form", form: { action: "create", entity: "transaction" } },
        ],
        activeKey: "record-master-1",
        arrangement: "docked",
        zoom: 0.75,
      },
    ],
    maximizedWindowId: "",
  },
  entityGroups: {
    groups: [
      { id: "g-all", name: "Everyday", roles: [] },
      { id: "g-admin", name: "Admin only", roles: ["Admin"] },
    ],
    assignments: { "master-1": "g-all", "transaction-21": "g-admin" },
    users: [
      { username: "owner", role: "Admin" },
      { username: "clerk", role: "Clerk" },
    ],
  },
  layoutFilter: "",
  deploymentMode: "demo",
  loginUser: "",
  loginConfigured: false,
};
