# Demo host

The deployable .NET Core MVC host for the dashboard library — the app
that will serve demo.ojas.here. One codebase for both copies: the
**demo copy** (no login, demo tables only) and the **login copy**
(sign-in on, all tables) differ only by the deployment setting, and
one API serves both (see `../library/INTEGRATION.md`).

## Shape

Standard Visual Studio host (Program.cs + controllers + the SPA
fallback), with the library plugged in by its one-call registration:
`builder.Services.AddDashboardUi();` and `app.MapDashboardUi();`. The
library's .NET side is a project reference to
`../library/dotnet/OjasKulkarni.Dashboard` — source, not a DLL.

- `Controllers/DashboardController.cs` — the Dashboard actions
  (INTEGRATION.md §3.2): getDashboard, saveLayout, templates,
  deployment switch.
- `Controllers/EntityControllers.cs` — MasterRecords, LinkedRecords,
  Transactions, Activity (§3.1), JSON actions over the store.
- `Controllers/LookupControllers.cs` — the Query window's API
  controllers: `GET /api/{entity}/Lookup?query=&field=&createdDaysAgo=`.
- `Data/DashboardStore.cs` — the one-payload store: the whole
  DashboardData (data + layout state) in `App_Data/dashboard-state.json`,
  seeded on first run from `Data/Seed.cs`. A database-backed store
  replaces this class in the login copy, behind the same operations.
- Contract discovery is the library's: `GET /api/dashboard/contract`.

## Run it locally

```
cd demo-host
dotnet run
```

Then open http://localhost:5000 — the placeholder page lists the live
endpoints. Try `/api/dashboard/contract` and `/Dashboard/Index`.
With the ClientApp built (below), the same address serves the full
dashboard instead of the placeholder.

## The front end — ClientApp/

The dashboard's React front end lives in `ClientApp/` (Vite + React +
Tailwind, INTEGRATION.md §3.3). It is the same dashboard UI as the
Muse space copy — the same App and controller layer — with the
space's action client swapped for a `fetch()` transport (`src/api.ts`)
to the MVC routes above, and the two space-only bits stubbed
(`src/fields.ts`, `src/stubs.tsx`). Its production build lands in
`wwwroot/`, which this host serves — one app, one deploy:

```
cd demo-host/ClientApp
bun install
bun run build
```

`bun run dev` runs the Vite dev server with the controller routes
proxied to the host on :5000. Two space-only actions have no host
equivalent: seedDemoData is a no-op (the host seeds itself) and the
library-source ZIP download stays a Muse-space feature.

## Azure

Live: Web App `demo-ojas-linux` (.NET 10, Linux, East US), custom
domain demo.ojas.here with the Azure managed certificate, deployed
by GitHub Actions from this repo. The workflow builds and publishes
`demo-host/DemoHost.csproj`; the ClientApp build step (build the
front end into `wwwroot` before the publish) is added to the same
workflow so one push ships both halves.
