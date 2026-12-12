using System.Text.Json.Nodes;
using MvcTemplate.Data;
using Microsoft.AspNetCore.Mvc;

namespace MvcTemplate.Controllers;

/// <summary>
/// The Query window's API controllers (library/INTEGRATION.md
/// sections 3.1 and 6a): GET /api/{entity}/Lookup returns matching
/// rows as JSON. Anything declared in the contract is queryable —
/// a text search (optionally on one field) and created-date
/// conditions on the declared createdAt field, e.g.
/// /api/MasterRecords/Lookup?createdDaysAgo=5 for "new small
/// businesses created five days ago". These are API controllers
/// returning JSON, distinct from the view-based MVC controllers.
/// </summary>
public abstract class LookupControllerBase : ControllerBase
{
    protected DashboardStore Store { get; }

    protected LookupControllerBase(DashboardStore store) => Store = store;

    protected IActionResult LookupIn(string key, string? query, string? field, int? createdDaysAgo)
    {
        var state = Store.Get();
        var rows = key == "linkedRecords"
            ? FlattenLinked(state)
            : (state[key] as JsonArray ?? new JsonArray()).Select(x => x as JsonObject);

        var result = new JsonArray();
        foreach (var row in rows)
        {
            if (row is null) continue;
            if (!MatchesText(row, query, field)) continue;
            if (!MatchesCreated(row, createdDaysAgo)) continue;
            result.Add(row.DeepClone());
        }
        return new JsonResult(result);
    }

    private static IEnumerable<JsonObject?> FlattenLinked(JsonObject state)
    {
        if (state["masterRecords"] is not JsonArray masters) yield break;
        foreach (var master in masters)
        {
            if (master?["linked"] is JsonArray linked)
            {
                foreach (var item in linked)
                {
                    yield return item as JsonObject;
                }
            }
        }
    }

    private static bool MatchesText(JsonObject row, string? query, string? field)
    {
        if (string.IsNullOrWhiteSpace(query)) return true;
        if (!string.IsNullOrWhiteSpace(field))
        {
            return Contains(row[field], query);
        }
        foreach (var (_, value) in row)
        {
            if (Contains(value, query)) return true;
        }
        return false;
    }

    private static bool Contains(JsonNode? value, string query)
    {
        return value is JsonValue v
            && v.TryGetValue<string>(out var text)
            && text.Contains(query, StringComparison.OrdinalIgnoreCase);
    }

    private static bool MatchesCreated(JsonObject row, int? createdDaysAgo)
    {
        if (createdDaysAgo is null) return true;
        if (row["createdAt"] is not JsonValue v || !v.TryGetValue<string>(out var text)) return false;
        if (!DateTimeOffset.TryParse(text, out var created)) return false;
        var target = DateTime.UtcNow.Date.AddDays(-createdDaysAgo.Value);
        return created.UtcDateTime.Date == target;
    }
}

[Route("api/MasterRecords")]
public sealed class MasterRecordsApiController : LookupControllerBase
{
    public MasterRecordsApiController(DashboardStore store) : base(store) { }

    [HttpGet("Lookup")]
    public IActionResult Lookup(string? query, string? field, int? createdDaysAgo)
        => LookupIn("masterRecords", query, field, createdDaysAgo);
}

[Route("api/LinkedRecords")]
public sealed class LinkedRecordsApiController : LookupControllerBase
{
    public LinkedRecordsApiController(DashboardStore store) : base(store) { }

    [HttpGet("Lookup")]
    public IActionResult Lookup(string? query, string? field, int? createdDaysAgo)
        => LookupIn("linkedRecords", query, field, createdDaysAgo);
}

[Route("api/Transactions")]
public sealed class TransactionsApiController : LookupControllerBase
{
    public TransactionsApiController(DashboardStore store) : base(store) { }

    [HttpGet("Lookup")]
    public IActionResult Lookup(string? query, string? field, int? createdDaysAgo)
        => LookupIn("transactions", query, field, createdDaysAgo);
}

[Route("api/Activity")]
public sealed class ActivityApiController : LookupControllerBase
{
    public ActivityApiController(DashboardStore store) : base(store) { }

    [HttpGet("Lookup")]
    public IActionResult Lookup(string? query, string? field, int? createdDaysAgo)
        => LookupIn("activity", query, field, createdDaysAgo);
}
