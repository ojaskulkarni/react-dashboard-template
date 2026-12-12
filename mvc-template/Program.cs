// MVC template — a standalone .NET Core MVC host for the dashboard
// library, copied from demo-host to run as its own app for comparison.
// Standard Visual Studio host shape with
// the library plugged in through its one-call registration — one
// services call, one endpoint mapping (see library/INTEGRATION.md
// section 6b and library/sample-host for the reference shape).
//
// Call chain (INTEGRATION.md section 2): the dashboard's React views
// call this app's MVC controllers; the controllers serve the demo
// data (demo copy: demo tables only, no login). Nothing here talks
// to a database directly in the demo copy — DashboardStore keeps the
// one dashboard-state payload in a JSON file next to the app.

using MvcTemplate.Data;
using OjasKulkarni.Dashboard;

var builder = WebApplication.CreateBuilder(args);

// The host's own services: MVC controllers and the demo data store.
builder.Services.AddControllersWithViews();
builder.Services.AddSingleton<DashboardStore>();

// The demo copy has no login; the host still registers cookie auth so
// the login copy (same codebase, deployment setting flipped) can use
// it unchanged. The library does auth pass-through either way.
builder.Services.AddAuthentication("Cookies").AddCookie();

// <- The library: one services call.
builder.Services.AddDashboardUi();

var app = builder.Build();

app.UseHttpsRedirection();
app.UseStaticFiles();
app.UseRouting();

app.UseAuthentication();
app.UseAuthorization();

// <- The library: one endpoint mapping. Serves contract discovery at
// GET /api/dashboard/contract.
app.MapDashboardUi();

// The host's own routes: the MVC controllers the dashboard calls
// (Dashboard, MasterRecords, LinkedRecords, Transactions, Activity,
// and the API Lookup controllers), plus the standard fallback that
// serves the React app — the dashboard is the app's main endpoint.
app.MapControllerRoute(
    name: "default",
    pattern: "{controller=Home}/{action=Index}/{id?}");

app.MapFallbackToFile("index.html");

app.Run();
