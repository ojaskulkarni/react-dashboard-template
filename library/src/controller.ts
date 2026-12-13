// Controller layer for @ojaskulkarni/dashboard-ui.
//
// Views never call the API directly — everything goes through this
// controller layer, mirroring .NET Core MVC: the host's MVC controllers
// sit as a proxy between the dashboard and the data, and the forms are
// generated and called through the controllers' actions (Index, Details,
// Create, Edit, Delete), never through ad-hoc calls from the views.
//
// The call chain is strict: views → MVC controllers → API → tables.
// Nothing — not the views, not this layer — connects directly to the
// database.
//
// A host project supplies a `DashboardApi` transport: one method per
// controller action, typically fetch() calls to the MVC endpoints in
// mvc.ts (or to the .NET service that hosts them). The factories below
// turn that transport into the dashboard + entity controllers the views
// consume.

import { declaredFieldValue, ownershipFieldFor, ownershipPasses } from "./mvc";
import type { CallerContext, DashboardData, RecordKind, SaveLayoutArgs } from "./types";

export interface EntityFields {
  name?: string;
  label?: string;
  text?: string;
  meta?: string;
  detail?: string;
  dateLabel?: string;
  amount?: string;
  status?: string;
  timeLabel?: string;
  masterId?: number | null;
}

export interface LookupHit {
  kind: RecordKind;
  id: number;
  title: string;
  subtitle: string;
  badge: string;
}

/** The transport a host implements — one method per MVC controller action. */
export interface DashboardApi {
  getDashboard(args: Record<string, never>): Promise<DashboardData>;
  saveLayout(args: SaveLayoutArgs & { markCustomized?: boolean }): Promise<{ ok: true }>;
  applyTemplate(args: { builtinKey: string | null; customId: number | null }): Promise<{ ok: true }>;
  unloadTemplate(args: Record<string, never>): Promise<{ ok: true }>;
  resetLayout(args: Record<string, never>): Promise<{ ok: true }>;
  saveAsTemplate(args: { name: string; description: string; panels: DashboardData["panels"]; colorScheme: string }): Promise<{ id: number }>;
  updateTemplate(args: { id: number; name: string; description: string; panels: DashboardData["panels"] | null; colorScheme?: string }): Promise<{ ok: true }>;
  deleteTemplate(args: { id: number }): Promise<{ ok: true }>;
  setLastOpened(args: { key: string }): Promise<{ ok: true }>;
  setDeployment(args: { mode: "demo" | "login"; loginUser?: string; loginPass?: string }): Promise<{ ok: true }>;
  signIn(args: { username: string; password: string }): Promise<{ ok: true }>;
  addMasterRecord(args: { name: string; meta: string; detail: string }): Promise<{ id: number }>;
  updateMasterRecord(args: { id: number; name: string; meta: string; detail: string }): Promise<{ ok: true }>;
  addLinkedRecord(args: { masterId: number; label: string; detail: string }): Promise<{ id: number }>;
  updateLinkedRecord(args: { id: number; label: string; detail: string }): Promise<{ ok: true }>;
  addTransaction(args: { label: string; dateLabel: string; amount: string; status: string; detail: string; masterId: number | null }): Promise<{ id: number }>;
  updateTransaction(args: { id: number; label: string; dateLabel: string; amount: string; status: string; detail: string }): Promise<{ ok: true }>;
  addActivity(args: { text: string; timeLabel: string; detail: string }): Promise<{ id: number }>;
  updateActivity(args: { id: number; text: string; timeLabel: string; detail: string }): Promise<{ ok: true }>;
  deleteRecord(args: { kind: RecordKind; id: number }): Promise<{ ok: true }>;
  /** The generic table endpoint (table-only entities): the client sends only the entity, a declared field name, query text, an optional declared view key, and the purpose ("lookup" | "graph" — Graph runs the config's graph query when it has one, else the base query). */
  queryEntityTable(args: { entity: RecordKind; field?: string; text?: string; createdDaysAgo?: number; limit?: number; view?: string; purpose?: "lookup" | "graph" }): Promise<{ entity: RecordKind; table: string; source: "table"; total: number; views: { key: string; label: string }[]; activeView: string; rows: { id: number; title: string; sub: string; values: Record<string, string> }[] }>;
}

export function createDashboardController(api: DashboardApi) {
  return {
    load: () => api.getDashboard({}),
    queryEntityTable: (args: { entity: RecordKind; field?: string; text?: string; createdDaysAgo?: number; limit?: number; view?: string; purpose?: "lookup" | "graph" }) => api.queryEntityTable(args),
    saveLayout: (args: SaveLayoutArgs & { markCustomized?: boolean }) => api.saveLayout(args),
    applyTemplate: (args: { builtinKey: string | null; customId: number | null }) => api.applyTemplate(args),
    unloadTemplate: () => api.unloadTemplate({}),
    resetLayout: () => api.resetLayout({}),
    saveAsTemplate: (args: { name: string; description: string; panels: DashboardData["panels"]; colorScheme: string }) => api.saveAsTemplate(args),
    updateTemplate: (args: { id: number; name: string; description: string; panels: DashboardData["panels"] | null; colorScheme?: string }) => api.updateTemplate(args),
    deleteTemplate: (id: number) => api.deleteTemplate({ id }),
    setLastOpened: (key: string) => api.setLastOpened({ key }),
    setDeployment: (args: { mode: "demo" | "login"; loginUser?: string; loginPass?: string }) => api.setDeployment(args),
    signIn: (args: { username: string; password: string }) => api.signIn(args),
  };
}

const matches = (query: string, ...fields: (string | number)[]) => {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return fields.some((f) => String(f).toLowerCase().includes(q) || String(f) === q);
};

/** A hit's record's ownership-field value, read from the loaded
 * data (core columns first, then the detail's "Label: value"
 * lines — the declaredFieldValue rule). */
function hitOwnershipValue(data: DashboardData, kind: RecordKind, id: number, field: string): string {
  switch (kind) {
    case "master": {
      const m = data.masterRecords.find((x) => x.id === id);
      return m ? declaredFieldValue(kind, { name: m.name, meta: m.meta, detail: m.detail }, m.detail, field) : "";
    }
    case "linked": {
      for (const m of data.masterRecords) {
        const l = m.linked.find((x) => x.id === id);
        if (l) return declaredFieldValue(kind, { label: l.label, detail: l.detail, masterId: String(m.id) }, l.detail, field);
      }
      return "";
    }
    case "transaction": {
      const t = data.transactions.find((x) => x.id === id);
      return t ? declaredFieldValue(kind, { label: t.label, dateLabel: t.dateLabel, amount: t.amount, status: t.status, detail: t.detail }, t.detail, field) : "";
    }
    case "activity": {
      const a = data.activity.find((x) => x.id === id);
      return a ? declaredFieldValue(kind, { text: a.text, timeLabel: a.timeLabel, detail: a.detail }, a.detail, field) : "";
    }
  }
}

/** Apply the caller's ownership default to lookup hits: a
 * non-supervisor caller (the context the host passes) sees only
 * the records whose ownership field names them — plus records
 * with no creator recorded. Supervisors see everything. This is
 * the one filter every query path (Lookup, field Lookup,
 * created-date Lookup — hence the Query window, query panels,
 * and Ask) runs through. */
export function applyOwnershipToHits(data: DashboardData, kind: RecordKind, hits: LookupHit[], caller: CallerContext): LookupHit[] {
  if (caller.supervisor) return hits;
  const field = ownershipFieldFor(kind, data.ownershipConfig);
  if (!field) return hits;
  return hits.filter((h) => ownershipPasses(hitOwnershipValue(data, kind, h.id, field), caller));
}

export function createEntityController(api: DashboardApi) {
  return {
    /** Generic add — the entity controller's Create action (GET opens the form, POST submits). */
    async add(kind: RecordKind, fields: EntityFields): Promise<{ id: number }> {
      switch (kind) {
        case "master":
          return await api.addMasterRecord({ name: fields.name ?? "", meta: fields.meta ?? "", detail: fields.detail ?? "" });
        case "linked":
          if (fields.masterId == null) throw new Error("A linked record needs a master record.");
          return await api.addLinkedRecord({ masterId: fields.masterId, label: fields.label ?? "", detail: fields.detail ?? "" });
        case "transaction":
          return await api.addTransaction({
            label: fields.label ?? "",
            dateLabel: fields.dateLabel ?? "",
            amount: fields.amount ?? "",
            status: fields.status ?? "",
            detail: fields.detail ?? "",
            masterId: fields.masterId ?? null,
          });
        case "activity":
          return await api.addActivity({ text: fields.text ?? "", timeLabel: fields.timeLabel ?? "", detail: fields.detail ?? "" });
      }
    },

    /** Generic modify — the Edit form's submit through the MVC Edit action. */
    async modify(kind: RecordKind, id: number, fields: EntityFields): Promise<{ ok: true }> {
      switch (kind) {
        case "master":
          return await api.updateMasterRecord({ id, name: fields.name ?? "", meta: fields.meta ?? "", detail: fields.detail ?? "" });
        case "linked":
          return await api.updateLinkedRecord({ id, label: fields.label ?? "", detail: fields.detail ?? "" });
        case "transaction":
          return await api.updateTransaction({
            id,
            label: fields.label ?? "",
            dateLabel: fields.dateLabel ?? "",
            amount: fields.amount ?? "",
            status: fields.status ?? "",
            detail: fields.detail ?? "",
          });
        case "activity":
          return await api.updateActivity({ id, text: fields.text ?? "", timeLabel: fields.timeLabel ?? "", detail: fields.detail ?? "" });
      }
    },

    /** Generic delete — the MVC Delete action for the entity's controller. */
    async remove(kind: RecordKind, id: number): Promise<{ ok: true }> {
      return await api.deleteRecord({ kind, id });
    },

    /** Generic lookup — search any entity by name/label/text or key (#id). Pure over the loaded data.
     * The caller context (user, role, supervisor flag) is passed in by the host: a non-supervisor
     * caller's results are ownership-filtered (see applyOwnershipToHits). */
    lookup(data: DashboardData, kind: RecordKind, query: string, caller: CallerContext): LookupHit[] {
      return applyOwnershipToHits(data, kind, this.lookupUnfiltered(data, kind, query), caller);
    },

    /** The lookup itself, before the caller's ownership default is applied. */
    lookupUnfiltered(data: DashboardData, kind: RecordKind, query: string): LookupHit[] {
      switch (kind) {
        case "master":
          return data.masterRecords
            .filter((m) => matches(query, m.name, m.meta, m.id))
            .map((m) => ({ kind, id: m.id, title: m.name, subtitle: m.meta, badge: `${m.linked.length} linked` }));
        case "linked":
          return data.masterRecords
            .flatMap((m) => m.linked.map((l) => ({ master: m, linked: l })))
            .filter((x) => matches(query, x.linked.label, x.linked.id, x.master.name))
            .map((x) => ({ kind, id: x.linked.id, title: x.linked.label, subtitle: `under ${x.master.name}`, badge: "" }));
        case "transaction":
          return data.transactions
            .filter((t) => matches(query, t.label, t.status, t.dateLabel, t.id))
            .map((t) => ({
              kind,
              id: t.id,
              title: t.label,
              subtitle: [t.dateLabel, t.status].filter(Boolean).join(" · "),
              badge: t.amount,
            }));
        case "activity":
          return data.activity
            .filter((a) => matches(query, a.text, a.timeLabel, a.id))
            .map((a) => ({ kind, id: a.id, title: a.text, subtitle: a.timeLabel, badge: "" }));
      }
    },

    /**
     * Field-scoped lookup — the Query screen's declared search action
     * with the `field` parameter filled in (e.g. field=name,
     * query="bakery"). This is the call an agent makes for "search on
     * the business name": same action, parameters set from the request;
     * the view re-renders with the matches.
     */
    lookupField(data: DashboardData, kind: RecordKind, field: string, query: string, caller: CallerContext): LookupHit[] {
      return applyOwnershipToHits(data, kind, this.lookupFieldUnfiltered(data, kind, field, query), caller);
    },

    /** The field lookup itself, before the caller's ownership default. */
    lookupFieldUnfiltered(data: DashboardData, kind: RecordKind, field: string, query: string): LookupHit[] {
      switch (kind) {
        case "master":
          return data.masterRecords
            .filter((m) => matches(query, field === "meta" ? m.meta : field === "detail" ? m.detail : m.name))
            .map((m) => ({ kind, id: m.id, title: m.name, subtitle: m.meta, badge: `${m.linked.length} linked` }));
        case "linked":
          return data.masterRecords
            .flatMap((m) => m.linked.map((l) => ({ master: m, linked: l })))
            .filter((x) => matches(query, field === "detail" ? x.linked.detail : x.linked.label))
            .map((x) => ({ kind, id: x.linked.id, title: x.linked.label, subtitle: `under ${x.master.name}`, badge: "" }));
        case "transaction":
          return data.transactions
            .filter((t) =>
              matches(query, field === "status" ? t.status : field === "amount" ? t.amount : field === "dateLabel" ? t.dateLabel : field === "detail" ? t.detail : t.label),
            )
            .map((t) => ({
              kind,
              id: t.id,
              title: t.label,
              subtitle: [t.dateLabel, t.status].filter(Boolean).join(" · "),
              badge: t.amount,
            }));
        case "activity":
          return data.activity
            .filter((a) => matches(query, field === "timeLabel" ? a.timeLabel : field === "detail" ? a.detail : a.text))
            .map((a) => ({ kind, id: a.id, title: a.text, subtitle: a.timeLabel, badge: "" }));
      }
    },

    /**
     * Created-date lookup — the API controller's Lookup with the
     * createdDaysAgo condition filled in. This is the call an agent
     * makes for "give me the list of new small businesses created five
     * days ago": the entity resolves from the contract (master) and
     * the condition from the declared createdAt field; records created
     * on that calendar day come back. Linked records carry no creation
     * date of their own in the contract, so for them the condition
     * applies to the master record they belong to.
     */
    lookupCreated(data: DashboardData, kind: RecordKind, daysAgo: number, caller: CallerContext, now: Date = new Date()): LookupHit[] {
      return applyOwnershipToHits(data, kind, this.lookupCreatedUnfiltered(data, kind, daysAgo, now), caller);
    },

    /** The created-date lookup itself, before the caller's ownership default. */
    lookupCreatedUnfiltered(data: DashboardData, kind: RecordKind, daysAgo: number, now: Date = new Date()): LookupHit[] {
      const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
      const onDay = (iso: string) => {
        const d = new Date(iso);
        return d.getFullYear() === target.getFullYear() && d.getMonth() === target.getMonth() && d.getDate() === target.getDate();
      };
      switch (kind) {
        case "master":
          return data.masterRecords
            .filter((x) => onDay(x.createdAt))
            .map((x) => ({ kind, id: x.id, title: x.name, subtitle: x.meta, badge: `${x.linked.length} linked` }));
        case "linked":
          return data.masterRecords
            .filter((x) => onDay(x.createdAt))
            .flatMap((x) => x.linked.map((l) => ({ kind, id: l.id, title: l.label, subtitle: `under ${x.name}`, badge: "" })));
        case "transaction":
          return data.transactions
            .filter((x) => onDay(x.createdAt))
            .map((x) => ({ kind, id: x.id, title: x.label, subtitle: [x.dateLabel, x.status].filter(Boolean).join(" · "), badge: x.amount }));
        case "activity":
          return data.activity
            .filter((x) => onDay(x.createdAt))
            .map((x) => ({ kind, id: x.id, title: x.text, subtitle: x.timeLabel, badge: "" }));
      }
    },
  };
}
