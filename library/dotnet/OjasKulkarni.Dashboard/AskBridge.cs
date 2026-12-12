namespace OjasKulkarni.Dashboard;

/// <summary>
/// The Ask-panel bridge: the server-side half of the agentic interface.
/// The Ask panel (in the JS package) sends the agent's resolved calls
/// here; the bridge dispatches them to the same MVC controller actions
/// the UI uses — Index / Details / Create / Edit / Delete / Lookup per
/// entity, plus the Dashboard actions — and returns the result for the
/// view to re-render.
///
/// The bridge contains no agent intelligence: it is a dispatcher over
/// the declared contract (DashboardContract). Which action a request
/// maps to, and with which parameters, is decided by the agent outside
/// the library, working from the declared form metadata.
/// </summary>
public sealed record AgentCall(string Method, string Controller, string Action, IReadOnlyDictionary<string, string> Parameters);

public interface IAskBridge
{
    /// <summary>Dispatch one agent call to its controller action.</summary>
    Task<object?> DispatchAsync(AgentCall call, CancellationToken cancellationToken = default);
}
