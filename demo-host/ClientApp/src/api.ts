// Fetch transport for the demo host — the DashboardApi implementation
// for the standalone MVC host (demo-host). Same method surface the
// dashboard's controller layer calls in the Muse space copy, but each
// method is a plain fetch() to the host's MVC controller actions
// (INTEGRATION.md §3): the dashboard talks only to the controllers,
// the controllers own the data, and nothing here touches a database
// or an API beyond those actions.
//
// Two space-only actions have no host equivalent and are handled
// explicitly: seedDemoData is a no-op (the demo host seeds itself on
// first run), and getLibrarySource throws, because the library source
// ZIP is a Muse-space feature — in the repo world the source is the
// repo itself.

import type { DashboardData } from "../../../library/src/types";

async function getJson<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return (await r.json()) as T;
}

async function postJson<T>(url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method: "POST",
    headers: body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`${r.status} ${url}`);
  return (await r.json()) as T;
}

const ok = { ok: true as const };

const CONTROLLER_FOR_KIND: Record<string, string> = {
  master: "MasterRecords",
  linked: "LinkedRecords",
  transaction: "Transactions",
  activity: "Activity",
};

export const api = {
  getDashboard: (_args: Record<string, never>) => getJson<DashboardData>("/Dashboard/Index"),

  saveLayout: async (args: Record<string, unknown>) => {
    await postJson("/Dashboard/SaveLayout", args);
    return ok;
  },

  applyTemplate: async (args: { builtinKey: string | null; customId: number | null }) => {
    if (args.customId != null) {
      // The host's ApplyTemplate resolves built-in templates by key;
      // a saved template is applied by saving its panels as the layout.
      const data = await getJson<DashboardData>("/Dashboard/Index");
      const tpl = data.customTemplates.find((t) => t.id === args.customId);
      if (tpl) {
        await postJson("/Dashboard/SaveLayout", {
          panels: tpl.panels,
          panelCount: tpl.panels.length,
          colorScheme: tpl.colorScheme,
          activeTemplateKey: `custom-${tpl.id}`,
          activeTemplateName: tpl.name,
        });
      }
    } else {
      await postJson("/Dashboard/ApplyTemplate", { key: args.builtinKey ?? "default" });
    }
    return ok;
  },

  unloadTemplate: async (_args: Record<string, never>) => {
    await postJson("/Dashboard/UnloadTemplate");
    return ok;
  },

  resetLayout: async (_args: Record<string, never>) => {
    await postJson("/Dashboard/ResetLayout");
    return ok;
  },

  saveAsTemplate: async (args: { name: string; description: string }) => {
    await postJson("/Dashboard/SaveAsTemplate", { name: args.name, description: args.description });
    const data = await getJson<DashboardData>("/Dashboard/Index");
    const mine = data.customTemplates.filter((t) => t.name === args.name);
    return { id: mine.length ? mine[mine.length - 1].id : 0 };
  },

  updateTemplate: async (args: { id: number; name: string; description: string; panels: unknown }) => {
    await postJson("/Dashboard/UpdateTemplate", {
      id: args.id,
      name: args.name,
      description: args.description,
      overwrite: args.panels != null,
    });
    return ok;
  },

  deleteTemplate: async (args: { id: number }) => {
    await postJson("/Dashboard/DeleteTemplate", args);
    return ok;
  },

  setLastOpened: async (args: { key: string }) => {
    await postJson("/Dashboard/SetLastOpened", args);
    return ok;
  },

  setDeployment: async (args: { mode: string; loginUser?: string; loginPass?: string }) => {
    await postJson("/Dashboard/SetDeployment", {
      mode: args.mode,
      loginUser: args.loginUser ?? null,
      loginConfigured: args.mode === "login",
    });
    return ok;
  },

  signIn: async (args: { username: string; password: string }) => {
    const r = await postJson<{ ok: boolean; error?: string }>("/Dashboard/SignIn", args);
    if (!r.ok) throw new Error(r.error ?? "Sign-in failed");
    return ok;
  },

  seedDemoData: async (_args: Record<string, never>) => ok,

  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  getLibrarySource: async (_args: Record<string, never>): Promise<any> => {
    throw new Error("Library source download is only available in the Muse space copy — in the repo, the source is the repo itself.");
  },

  addMasterRecord: async (args: { name: string; meta: string; detail: string }) => {
    const rec = await postJson<{ id: number }>("/MasterRecords/Create", args);
    return { id: rec.id };
  },

  updateMasterRecord: async (args: { id: number; name: string; meta: string; detail: string }) => {
    await postJson(`/MasterRecords/Edit/${args.id}`, { name: args.name, meta: args.meta, detail: args.detail });
    return ok;
  },

  addLinkedRecord: async (args: { masterId: number; label: string; detail: string }) => {
    const rec = await postJson<{ id: number }>("/LinkedRecords/Create", args);
    return { id: rec.id };
  },

  updateLinkedRecord: async (args: { id: number; label: string; detail: string }) => {
    await postJson(`/LinkedRecords/Edit/${args.id}`, { label: args.label, detail: args.detail });
    return ok;
  },

  addTransaction: async (args: { label: string; dateLabel: string; amount: string; status: string; detail: string; masterId: number | null }) => {
    const rec = await postJson<{ id: number }>("/Transactions/Create", args);
    return { id: rec.id };
  },

  updateTransaction: async (args: { id: number; label: string; dateLabel: string; amount: string; status: string; detail: string }) => {
    await postJson(`/Transactions/Edit/${args.id}`, {
      label: args.label,
      dateLabel: args.dateLabel,
      amount: args.amount,
      status: args.status,
      detail: args.detail,
    });
    return ok;
  },

  addActivity: async (args: { text: string; timeLabel: string; detail: string }) => {
    const rec = await postJson<{ id: number }>("/Activity/Create", args);
    return { id: rec.id };
  },

  updateActivity: async (args: { id: number; text: string; timeLabel: string; detail: string }) => {
    await postJson(`/Activity/Edit/${args.id}`, { text: args.text, timeLabel: args.timeLabel, detail: args.detail });
    return ok;
  },

  deleteRecord: async (args: { kind: string; id: number }) => {
    const controller = CONTROLLER_FOR_KIND[args.kind];
    if (!controller) throw new Error(`Unknown record kind ${args.kind}`);
    await postJson(`/${controller}/Delete/${args.id}`);
    return ok;
  },
};
