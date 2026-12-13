using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;

namespace OjasKulkarni.Dashboard;

/// <summary>
/// The library's version marker. The library ships as source, so this
/// constant — mirrored by DASHBOARD_UI_VERSION in the JS package and by
/// the Version in the .csproj — is how a host knows which library
/// source it has included. Upgrade notes live in UPGRADING.md at the
/// package root: copy the new source over the old, then check the notes
/// for contract changes before rebuilding.
/// </summary>
public static class DashboardUi
{
    public const string Version = "0.3.2";

    /// <summary>The route the host's contract is discovered at.</summary>
    public const string ContractRoute = "/api/dashboard/contract";
}

/// <summary>
/// One-call registration for plugging the library into an existing
/// standalone MVC app. The host's Program.cs keeps its standard shape
/// (the Visual Studio template's React endpoint and fallback included);
/// the library adds exactly two calls:
///
///   builder.Services.AddDashboardUi();   // one services call
///   app.MapDashboardUi();                // one endpoint mapping
/// </summary>
public static class DashboardUiRegistration
{
    /// <summary>
    /// The services half of the registration. The library adds no
    /// authentication of its own — auth pass-through: it runs under the
    /// host app's existing sign-in, and the signed-in user's role is
    /// read from the host's claims and matched against the single
    /// settings table (see INTEGRATION.md, "Loading roles &amp;
    /// settings"). Project-specific role loading is adapted in the host
    /// at integration time; the library itself stays standalone.
    /// </summary>
    public static IServiceCollection AddDashboardUi(this IServiceCollection services)
    {
        // The Ask-panel bridge dispatches through the host's own
        // controllers; hosts register their IAskBridge implementation
        // here (or before this call). Nothing else needs registering:
        // the dashboard's controllers are the host's own.
        return services;
    }

    /// <summary>
    /// The endpoint half of the registration: contract discovery. The
    /// host serves its declared contract (entities, forms,
    /// relationships — DashboardContract) as JSON at
    /// /api/dashboard/contract, and the dashboard reads it at runtime:
    /// a table added to the host's contract lights up in the data tree,
    /// Lookup, and the Query window with no library change.
    ///
    /// Agent posts dispatched through the bridge land on the host's
    /// normal controller actions, so they pass through the same
    /// antiforgery and validation pipeline as browser posts — the
    /// bridge adds no side channel around them.
    /// </summary>
    public static IEndpointRouteBuilder MapDashboardUi(this IEndpointRouteBuilder app)
    {
        app.MapGet(DashboardUi.ContractRoute, () => Results.Json(new
        {
            serviceModel = DashboardContract.ServiceModel,
            screenForms = DashboardContract.ScreenForms,
            relationships = DashboardContract.Relationships,
        }));
        return app;
    }
}
