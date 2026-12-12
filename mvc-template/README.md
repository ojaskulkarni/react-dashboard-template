# MVC Template — standalone MVC host for the dashboard library

A copy of `demo-host/` (Dec 12, 2026), renamed to the `MvcTemplate`
namespace, so the MVC side can be hosted as **its own separate
application** and compared side by side with the dashboard application
at demo.ojas.here.

- Same code, same seeded data as demo-host: the copy carries the same
  `Data/Seed.cs` demo data, and each app keeps its own runtime state
  file (`App_Data/dashboard-state.json`, created on first run) — the
  data lives in both places, as intended.
- The library's .NET side is included as source via the project
  reference `..\library\dotnet\OjasKulkarni.Dashboard` — this folder
  sits at the same depth as demo-host, so the reference resolves
  unchanged.
- No React front end in this copy: `wwwroot/index.html` is the
  placeholder page. The MVC endpoints are the point of this app:
  `/Dashboard/Index`, `/MasterRecords/Index`, `/api/MasterRecords/Lookup`,
  `/api/dashboard/contract`, and the rest of the controller set.

## Run locally

Needs the .NET 10 SDK.

```
dotnet run --project mvc-template/MvcTemplate.csproj
```

Then open http://localhost:5000 (see Properties/launchSettings.json).

## Host it separately

Create a second Azure Web App (same B1 plan, .NET 10, Linux) and deploy
this project to it the same way demo-host is deployed — its own GitHub
Actions workflow targeting `mvc-template/MvcTemplate.csproj`, or a
manual publish. It runs independently of demo-ojas-linux; neither app
depends on the other at runtime.
