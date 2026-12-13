// Fetch transport for the demo host — the DashboardApi implementation
// for the standalone MVC host (demo-host). Same method surface the
// dashboard's controller layer calls in the Muse space copy, but each
// method is a plain fetch() to the host's MVC controller actions
// (INTEGRATION.md §3): the dashboard talks only to the controllers,
// the controllers own the data, and nothing here touches a database
// or an API beyond those actions.
//
// Space-only actions with no host equivalent are handled explicitly,
// in the open — never silently faked:
//   - seedDemoData is a no-op (the demo host seeds itself on first run).
//   - getLibrarySource throws: the library source ZIP is a Muse-space
//     feature — in the repo world the source is the repo itself.
//   - saveAskPromptConfig persists to localStorage, and getDashboard
//     merges the saved configuration back in, so the Settings → Ask
//     prompt configuration round-trips exactly as the server copy's
//     does. getDashboard also supplies the payload fields the host's
//     stored state predates (roleTemplates, activePanelId,
//     entityFormUrls) as empty defaults.
//   - saveLayout's dockviewLayout (the Dockview engine's serialized
//     arrangement; since library 0.8.0 the v3 envelope, which also
//     carries the form panels) persists to localStorage the same
//     way, and getDashboard merges it back in: the host has no
//     dockview_layout column, so the arrangement round-trips in the
//     browser exactly as the Ask prompt configuration does. The
//     field is stripped from the SaveLayout POST — the host neither
//     stores nor echoes it. The one-time migration of the host's
//     legacy workspaceState into form panels is pure controller
//     logic: it reads the workspace state from this same payload
//     and persists the result through this same saveLayout (the
//     cleared workspaceState rides the POST; the v3 envelope lands
//     in localStorage), so it runs exactly once here too.
//   - importProfile is composed from the host's own SaveLayout
//     action: a layout profile is a layout payload, so importing one
//     is saving it as the current layout.
//   - applyRoleTemplate throws: the host carries no role template
//     definitions (getDashboard reports an empty list), so the app
//     never offers one; the method says so if it is ever called.
//   - getFeed, askWebSearch, askAboutImage, and queryEntityTable
//     return honest empty/unavailable results in the exact shapes the
//     controller and panels handle: the demo host has no web access
//     and no server-side table endpoint, and it never invents items,
//     answers, or rows.

import { mergeAskPromptConfig, type AskPromptConfig, type DashboardData, type LayoutProfile } from "./controller";
import type { DashboardData as HostDashboardData } from "../../../library/src/types";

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

// ------------------------------------------------- Ask prompt config
// The demo host has no saveAskPromptConfig action, so the prompt
// configuration the user saves in Settings lives in localStorage and
// is merged into every getDashboard result — the same round-trip the
// server copy performs through its dashboard state.

const ASK_PROMPT_CONFIG_KEY = "demoHost.askPromptConfig";

function readLocalAskPromptConfig(): Partial<AskPromptConfig> | null {
  try {
    const raw = localStorage.getItem(ASK_PROMPT_CONFIG_KEY);
    return raw ? (JSON.parse(raw) as Partial<AskPromptConfig>) : null;
  } catch {
    return null;
  }
}

// ------------------------------------------ Dockview arrangement
// The demo host has no dockview_layout column, so the panel engine's
// serialized arrangement the app saves with every layout change
// lives in localStorage and is merged into every getDashboard
// result — the same round-trip as the Ask prompt configuration
// above, so a layout save -> reload restores the arrangement in
// this browser exactly as the server copy's does from its state.
// The bridge treats the string as opaque: the v2 envelope of 0.7.0
// and the v3 envelope of 0.8.0 (form panels included) round-trip
// identically.

const DOCKVIEW_LAYOUT_KEY = "demoHost.dockviewLayout";

function readLocalDockviewLayout(): string | null {
  try {
    return localStorage.getItem(DOCKVIEW_LAYOUT_KEY);
  } catch {
    return null;
  }
}

function writeLocalDockviewLayout(layout: string): void {
  try {
    localStorage.setItem(DOCKVIEW_LAYOUT_KEY, layout);
  } catch {
    // Storage unavailable (private mode, quota): the arrangement
    // still applies for this session; it just won't survive a
    // reload in this browser.
  }
}

/** The host's Index payload, plus the newer fields it may or may not
 * carry depending on when its stored state was written. */
type HostDashboardPayload = HostDashboardData & {
  askPromptConfig?: Partial<AskPromptConfig>;
  roleTemplates?: DashboardData["roleTemplates"];
  activePanelId?: string;
  entityFormUrls?: DashboardData["entityFormUrls"];
  dockviewLayout?: string;
  openViewsInPanels?: boolean;
};

type FeedItem = { title: string; url: string; source: string; publishedLabel: string };

export const api = {
  getDashboard: async (_args: Record<string, never>): Promise<DashboardData> => {
    const raw = await getJson<HostDashboardPayload>("/Dashboard/Index");
    return {
      ...raw,
      relationships: raw.relationships ?? [],
      ownershipConfig: raw.ownershipConfig ?? {},
      savedViews: raw.savedViews ?? [],
      askPromptConfig: mergeAskPromptConfig(readLocalAskPromptConfig() ?? raw.askPromptConfig ?? null),
      roleTemplates: raw.roleTemplates ?? [],
      activePanelId: raw.activePanelId ?? "",
      entityFormUrls: raw.entityFormUrls ?? {},
      // The host's state model predates this field, so its Index payload
      // omits it; the library contract requires it and the space's DB
      // default is true. Default it here — without it every record click
      // silently takes the full-page fallback instead of a form panel.
      openViewsInPanels: raw.openViewsInPanels ?? true,
      dockviewLayout: readLocalDockviewLayout() ?? raw.dockviewLayout ?? "",
    };
  },

  saveLayout: async (args: Record<string, unknown>) => {
    // The host's SaveLayout has no dockviewLayout field to bind:
    // the arrangement is kept in localStorage (above) and stripped
    // from the POST, while every other field saves exactly as the
    // server copy's does. An absent field leaves the stored
    // arrangement untouched, matching the server's semantics.
    const { dockviewLayout, ...rest } = args;
    if (typeof dockviewLayout === "string") writeLocalDockviewLayout(dockviewLayout);
    await postJson("/Dashboard/SaveLayout", rest);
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

  applyRoleTemplate: async (args: { role: string }): Promise<never> => {
    throw new Error(
      `Role templates aren't available in this demo copy — the standalone demo host carries no template definition for the role “${args.role}”.`,
    );
  },

  importProfile: async (args: { profile: LayoutProfile }) => {
    // A layout profile is a layout payload: importing one is saving
    // it as the current layout through the host's SaveLayout action,
    // with the imported profile marked as the active template — the
    // same state the server copy's importProfile writes.
    const pr = args.profile;
    await postJson("/Dashboard/SaveLayout", {
      panels: pr.panels,
      density: pr.density,
      panelCount: pr.panelCount,
      markCustomized: true,
      activeTemplateKey: "imported",
      activeTemplateName: pr.name,
      ...(pr.colorScheme !== undefined ? { colorScheme: pr.colorScheme } : {}),
      ...(pr.background !== undefined ? { background: pr.background } : {}),
      ...(pr.layoutMode !== undefined ? { layoutMode: pr.layoutMode } : {}),
      ...(pr.entityClickTarget !== undefined ? { entityClickTarget: pr.entityClickTarget } : {}),
      ...(pr.openViewsInPanels !== undefined ? { openViewsInPanels: pr.openViewsInPanels } : {}),
      ...(pr.dataTreeOpen !== undefined ? { dataTreeOpen: pr.dataTreeOpen } : {}),
      ...(pr.dataTreeState !== undefined ? { dataTreeState: pr.dataTreeState } : {}),
      ...(pr.workspaceState !== undefined ? { workspaceState: pr.workspaceState } : {}),
      ...(pr.entityGroups !== undefined ? { entityGroups: pr.entityGroups } : {}),
      ...(pr.layoutFilter !== undefined ? { layoutFilter: pr.layoutFilter } : {}),
      ...(pr.relationships !== undefined ? { relationships: pr.relationships } : {}),
      ...(pr.ownershipConfig !== undefined ? { ownershipConfig: pr.ownershipConfig } : {}),
      ...(pr.savedViews !== undefined ? { savedViews: pr.savedViews } : {}),
    });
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

  // --------------------------------------- no host endpoint: honest
  // empty/unavailable results, in the shapes the app handles.

  getFeed: async (args: { topic: string; force?: boolean }): Promise<{ topic: string; items: FeedItem[]; asOf: string; status: "live" | "empty" | "error"; message: string }> => ({
    topic: args.topic,
    items: [] as FeedItem[],
    asOf: "",
    status: "empty" as const,
    message:
      "The live feed isn't available in this demo copy — the standalone demo host has no web access, so it never invents items. The full copy fetches real items from the web for the topic.",
  }),

  askWebSearch: async (args: { query: string }): Promise<{ query: string; items: FeedItem[]; status: "live" | "empty" | "error"; message: string }> => ({
    query: args.query,
    items: [] as FeedItem[],
    status: "error" as const,
    message:
      "Web search isn't available in this demo copy — the standalone demo host has no web access. Ask me about the dashboard's own data instead.",
  }),

  askAboutImage: async (_args: { dataBase64: string; mimeType: string; question: string }) => ({
    answer:
      "I can't read images in this demo copy — the standalone demo host has no image service behind Ask. In the full copy, Ask answers your question about a pasted image, or describes it and extracts its text when no question is given.",
  }),

  saveAskPromptConfig: async (args: { config: AskPromptConfig }) => {
    try {
      localStorage.setItem(ASK_PROMPT_CONFIG_KEY, JSON.stringify(args.config));
    } catch {
      // Storage unavailable (private mode, quota): the save still
      // reports the configuration it was given; it just won't
      // survive a reload in this browser.
    }
    return { ok: true as const, askPromptConfig: args.config };
  },

  queryEntityTable: async (args: {
    entity: "master" | "linked" | "transaction" | "activity";
    field: string;
    text: string;
    createdDaysAgo: number;
    limit: number;
    view: string;
    purpose: "lookup" | "graph";
  }) => ({
    entity: args.entity,
    table: "",
    source: "table" as const,
    total: 0,
    views: [] as { key: string; label: string }[],
    activeView: "",
    rows: [] as { id: number; title: string; sub: string; values: Record<string, string> }[],
  }),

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
