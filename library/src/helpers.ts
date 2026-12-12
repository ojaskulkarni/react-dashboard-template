// Pure data helpers: everything here is computed from a DashboardData
// payload, with no I/O. Panels, the workspace summary view, and charts
// all share these so every presentation of the same data agrees.

import type { DashboardData, EntityGroups, EntityKind } from "./types";

/**
 * The groups a role sees in the layout: a group with an empty `roles`
 * list shows for every role; otherwise only the listed roles. This is
 * the whole role rule — roles filter which groups appear in the layout
 * (tree, Lookup); they never lock a function or a record.
 */
export function groupsVisibleForRole(entityGroups: EntityGroups, role: string): EntityGroups["groups"] {
  return entityGroups.groups.filter((g) => g.roles.length === 0 || g.roles.includes(role));
}

/** The signed-in user's role from the user → role table (first user is
 * the fallback, matching the one-default-user rule). */
export function roleForUser(entityGroups: EntityGroups, username: string): string {
  return entityGroups.users.find((u) => u.username === username)?.role ?? entityGroups.users[0]?.role ?? "Admin";
}

/** Pie segments for an entity: what the Breakdown panel and the summary
 * view chart. master → linked + transactions per master record; linked →
 * linked per master; transactions → grouped by status; activity →
 * grouped by time label. */
export function apiPieSegments(data: DashboardData, entity: EntityKind = "master"): { label: string; value: number }[] {
  if (entity === "linked") {
    return data.masterRecords
      .map((m) => ({ label: m.name.replace(/^Master:\s*/, ""), value: m.linked.length }))
      .filter((s) => s.value > 0);
  }
  if (entity === "transactions") {
    const groups = new Map<string, number>();
    for (const t of data.transactions) groups.set(t.status || "No status", (groups.get(t.status || "No status") ?? 0) + 1);
    return [...groups.entries()].map(([label, value]) => ({ label, value }));
  }
  if (entity === "activity") {
    const groups = new Map<string, number>();
    for (const a of data.activity) groups.set(a.timeLabel || "Untimed", (groups.get(a.timeLabel || "Untimed") ?? 0) + 1);
    return [...groups.entries()].map(([label, value]) => ({ label, value }));
  }
  const slices = data.masterRecords.map((m) => ({
    label: m.name.replace(/^Master:\s*/, ""),
    value: m.linked.length + data.transactions.filter((t) => t.masterId === m.id).length,
  }));
  const unassigned = data.transactions.filter((t) => t.masterId == null).length;
  if (unassigned > 0) slices.push({ label: "Unassigned transactions", value: unassigned });
  return slices.filter((s) => s.value > 0);
}

/** Bar values for a chart bound to an entity; null = use the panel's own values. */
export function entityBarValues(data: DashboardData, entity: EntityKind): number[] | null {
  if (entity === "master") return data.masterRecords.map((m) => m.linked.length + data.transactions.filter((t) => t.masterId === m.id).length);
  if (entity === "linked") return data.masterRecords.map((m) => m.linked.length);
  if (entity === "transactions")
    return data.transactions.map((t) => {
      const n = Number(String(t.amount).replace(/[^0-9.]/g, ""));
      return Number.isFinite(n) && n > 0 ? n : 1;
    });
  if (entity === "activity") {
    const groups = new Map<string, number>();
    for (const a of data.activity) groups.set(a.timeLabel || "Untimed", (groups.get(a.timeLabel || "Untimed") ?? 0) + 1);
    return [...groups.values()];
  }
  return null;
}

/** Whether an ISO creation instant falls on the calendar day
 * `daysAgo` days before `now` — the created-date condition the Query
 * window and the agentic interface apply ("created five days ago"). */
export function isCreatedDaysAgo(iso: string, daysAgo: number, now: Date = new Date()): boolean {
  const target = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysAgo);
  const d = new Date(iso);
  return d.getFullYear() === target.getFullYear() && d.getMonth() === target.getMonth() && d.getDate() === target.getDate();
}

/** Grouped statistics over a set of values: counts per distinct value,
 * in first-seen order — the segments a query panel's chart shows for
 * its filtered list (e.g. transactions grouped by status). */
export function groupedCounts(values: string[]): { label: string; value: number }[] {
  const groups = new Map<string, number>();
  for (const v of values) groups.set(v, (groups.get(v) ?? 0) + 1);
  return [...groups.entries()].map(([label, value]) => ({ label, value }));
}

/** Record count for a stat bound to an entity; null for "none". */
export function entityCount(data: DashboardData, entity: EntityKind): number | null {
  if (entity === "master") return data.masterRecords.length;
  if (entity === "linked") return data.masterRecords.reduce((s, m) => s + m.linked.length, 0);
  if (entity === "transactions") return data.transactions.length;
  if (entity === "activity") return data.activity.length;
  return null;
}
