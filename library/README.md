# @ojaskulkarni/dashboard-ui

A reusable dashboard template library: customizable panels, a data tree,
record (Details/Edit) pages, an MDI screens workspace, entity groups &
roles, and a full Settings surface — all driven by an **MVC controller
layer** designed against a .NET Core MVC service.

It follows the same distribution pattern as `@ojaskulkarni/portal-ui`:
a **versioned library**, published via GitHub Packages — never a hosted
runtime. Source lives once in the repo; each project pins a version and
upgrades deliberately. Improvements are made in the library first, the
version is bumped and published, then each consuming project bumps its
pin and redeploys.

## Hosting model

The library does **not** create or need another hosting app. It drops
into an MVC-based app hosted the standard Visual Studio way:

- The host is the usual ASP.NET Core + React project from the Visual
  Studio template — `Program.cs` already sets up the React endpoint
  (controllers, static files, and the SPA fallback) the way the other
  apps already have it.
- The library provides the dashboard layout **inside that existing
  host** and acts as the **default hosting for the dashboard** in the
  app: the host's fallback serves the dashboard, and the dashboard is
  the app's default screen.
- The front end builds with the standard JS/Vite setup the other apps
  already use; the library's own build is a Vite library build
  (`vite.lib.config.ts`, same shape as portal-ui's).

## What's in the package

| File | Contents |
| --- | --- |
| `src/types.ts` | The data contract: `DashboardData`, `Panel`, records, layout/workspace/group state |
| `src/mvc.ts` | The MVC endpoint map: per-entity controllers and actions (Index / Details / Create / Edit / Delete) plus the Dashboard controller actions |
| `src/controller.ts` | The controller layer: `createDashboardController` / `createEntityController` over a host-supplied `DashboardApi` transport |
| `src/helpers.ts` | Pure computations shared by panels, charts, and the summary view |
| `INTEGRATION.md` | The full integration contract — read this (or hand it to ChatGPT or GitHub Copilot Luna) to integrate: contract, form metadata, layouts, groups & roles, the agentic interface and its guardrails, and the hosting rules, with an AI-agent notes section first |
| `dotnet/` | The .NET side as C# source (`OjasKulkarni.Dashboard`: Contract.cs + AskBridge.cs + DashboardUi.cs — the one-call registration and version marker) — include the project in the host solution; it builds with the host app |
| `sample-host/` | A sample host project showing the working plug-in: the standard VS Program.cs with just the two registration calls (`AddDashboardUi` / `MapDashboardUi`) added |
| `src/ask.ts` | The Ask panel's command surface as pure functions: the spoken/typed command recognizers (field navigation, "add this text", set-field, walkthrough), the walkthrough step machine, required-field validation, and the declared voice surface (icon-only mic dictation + speaker toggle) |
| `CHANGELOG.md` | What changed in each version |
| `UPGRADING.md` | Upgrade notes per version — the library ships as source, so upgrades are copy-and-rebuild; the version marker (`DASHBOARD_UI_VERSION` / `DashboardUi.Version`) says what you have |
| `tests/` | Automated tests covering the full feature set — the contract, controller dispatch (Create/Edit/Delete/Lookup, created-date Lookup), layout persistence, groups & roles, contract discovery, the plug-in shape, and helpers. Run: `bun test` (or `npm test`) |

## Requirements

- **React `^18.3.1 || ^19.0.0`** (and the same range for
  `react-dom`) — the library's declared peer range; it is built and
  tested against React 19 and stays compatible with 18.3.1+.
- **recharts `^3.0.0`** for the chart panels.
- **Dockview `7.0.4` exactly** (`dockview` + `dockview-react`) —
  the panel engine since 0.7.0, pinned as peers: the host's UI
  layer supplies them, and the version only moves after the full
  test suite passes (see INTEGRATION.md §5c). MIT core only.
- A .NET 8+ MVC host for the .NET side (the C# project targets
  net8.0 and is consumable unchanged by a .NET 10 host).

## Quick start

```sh
npm install @ojaskulkarni/dashboard-ui
```

```ts
import {
  createDashboardController,
  createEntityController,
  SERVICE_MODEL,
  type DashboardApi,
} from "@ojaskulkarni/dashboard-ui";

// One method per MVC controller action — typically fetch() calls to
// your MVC endpoints (see INTEGRATION.md §3 for the endpoint map).
const api: DashboardApi = { /* … */ };

export const dashboardController = createDashboardController(api);
export const entityController = createEntityController(api);
```

Then implement the MVC controllers listed in `SERVICE_MODEL` /
`DASHBOARD_ACTIONS` on the server side, persist the layout state, and
render the dashboard as the host's default screen. INTEGRATION.md walks
through every step, including the exact `Program.cs` host shape.

## Versioning

Pin an exact version in each consuming project. Current version:
**0.3.0** — the generic template; expect later versions to become more
specific to the team's work (entity names, panels, and groups) without
changing the controller contract. The integration contract — including
the hookup steps written for GitHub Copilot Luna 6.0 — is
INTEGRATION.md.
