// Sample host — a working integration of @ojaskulkarni/dashboard-ui +
// OjasKulkarni.Dashboard into an existing standalone MVC app.
//
// This is the standard Visual Studio host shape (the "React" project
// template's Program.cs: services, the React endpoint, and the SPA
// fallback) with the library plugged in through its one-call
// registration — one services call, one endpoint mapping. Everything
// else in this file is the host's own, unchanged.

using OjasKulkarni.Dashboard;

var builder = WebApplication.CreateBuilder(args);

// The host's own services — its MVC controllers, its data access, and
// its existing sign-in (cookie authentication shown; whatever the host
// already uses works the same: the library does auth pass-through and
// reads the signed-in user's role from the host's claims).
builder.Services.AddControllersWithViews();
builder.Services.AddAuthentication("Cookies").AddCookie();

// ← The library: one services call.
builder.Services.AddDashboardUi();

var app = builder.Build();

app.UseHttpsRedirection();
app.UseStaticFiles();
app.UseRouting();

app.UseAuthentication();
app.UseAuthorization();

// ← The library: one endpoint mapping. This serves contract discovery
// (GET /api/dashboard/contract): the dashboard reads this host's
// declared contract — entities, forms, relationships — at runtime, so
// a table added to DashboardContract lights up in the data tree,
// Lookup, and the Query window with no library change.
app.MapDashboardUi();

// The host's own routes, unchanged: its MVC controllers (which the
// dashboard's views call through the controller layer) and the
// standard fallback that serves the React app — the dashboard is the
// app's main endpoint for the dashboard.
app.MapControllerRoute(
    name: "default",
    pattern: "{controller=Home}/{action=Index}/{id?}");

app.MapFallbackToFile("index.html");

app.Run();
