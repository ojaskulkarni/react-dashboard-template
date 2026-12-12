# Sample host

A minimal, working integration of the dashboard library into an
existing standalone MVC app, kept in the repo so an integrator (or an
AI agent — ChatGPT, GitHub Copilot Luna) can see the whole plug-in
shape at a glance:

- `Program.cs` — the standard Visual Studio host (React endpoint +
  SPA fallback, the host's own controllers and sign-in) with the
  library's **one-call registration**: `builder.Services.AddDashboardUi();`
  and `app.MapDashboardUi();`. Nothing else in the file belongs to the
  library.
- `SampleHost.csproj` — references the library's .NET side as
  **source** (a project reference), so it builds with the host; there
  is no DLL to host. The JS side is the `@ojaskulkarni/dashboard-ui`
  package, built by the host's existing Vite setup.

What the two calls do (see `../dotnet/OjasKulkarni.Dashboard/DashboardUi.cs`):

- `AddDashboardUi()` — registers what the Ask-panel bridge needs.
  Auth is pass-through: the library uses the host app's existing
  sign-in and reads the signed-in user's role from the host's claims,
  matched against the single settings table in the host app itself.
- `MapDashboardUi()` — serves **contract discovery** at
  `GET /api/dashboard/contract`: this host's declared contract
  (entities, forms, relationships), read by the dashboard at runtime.
  Add a table to the contract and it lights up in the data tree,
  Lookup, and the Query window with no library change.

Agent posts dispatched through the bridge land on the host's normal
controller actions, so they go through the same antiforgery and
validation pipeline as browser posts.

The host's own pieces an integrator still writes (all outside the
library): the entity controllers (Index / Details / Create / Edit /
Delete / Lookup per declared table), the Dashboard controller actions
(getDashboard / saveLayout / …), and persistence for the single
settings row. `../INTEGRATION.md` documents the full contract.
