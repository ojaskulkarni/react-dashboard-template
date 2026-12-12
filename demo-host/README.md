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

## What is not here yet

The dashboard's React bundle. The front end is a small Vite app (the
host's ClientApp) that mounts the library (`../library/src`) with a
`DashboardApi` transport implemented as `fetch()` calls to the routes
above (INTEGRATION.md §3.3), built into `wwwroot`. Until that build
exists, the fallback serves the placeholder `wwwroot/index.html`.

## Azure (when the front end is built)

Same pattern as the other sites: an Azure Web App for this project,
the repo connected for deployment, the `demo` CNAME at Porkbun
pointing at it, and the Azure managed certificate — demo.ojas.here.
