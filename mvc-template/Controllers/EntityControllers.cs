using System.Text.Json.Nodes;
using MvcTemplate.Data;
using Microsoft.AspNetCore.Mvc;

namespace MvcTemplate.Controllers;

/// <summary>
/// The entity controllers of library/INTEGRATION.md section 3.1, one
/// per entity, in the standard VS MVC action set: Index, Details,
/// Create, Edit, Delete. In this React host the actions speak JSON —
/// the dashboard's React views render the forms and lists, and the
/// controller layer is the only thing that touches the data, exactly
/// as the contract's call chain requires (Views -> MVC controllers
/// -> data). GET Create/Edit return the record (or an empty template)
/// the form opens with; the POST halves are the record actions of
/// section 3.3 (addMasterRecord, updateMasterRecord, deleteRecord…).
/// </summary>
public abstract class StoreController : Controller
{
    protected DashboardStore Store { get; }

    protected StoreController(DashboardStore store) => Store = store;

    protected static JsonArray ArrayOf(JsonObject state, string key)
        => state[key] as JsonArray ?? new JsonArray();

    protected static JsonObject? FindById(JsonArray array, int id)
        => array.FirstOrDefault(x => x?["id"]?.GetValue<int>() == id) as JsonObject;

    protected static int NextId(JsonArray array)
        => array.Count == 0 ? 1 : array.Max(x => x?["id"]?.GetValue<int>() ?? 0) + 1;

    protected static void MergeInto(JsonObject target, JsonObject body)
    {
        foreach (var (key, value) in body)
        {
            if (key == "id") continue;
            target[key] = value?.DeepClone();
        }
    }

    /// <summary>Index/Details/Create/Edit/Delete over one top-level array of the payload.</summary>
    protected IActionResult ListOf(string key) => Json(ArrayOf(Store.Get(), key));

    protected IActionResult DetailsOf(string key, int id)
    {
        var record = FindById(ArrayOf(Store.Get(), key), id);
        return record is null ? NotFound() : Json(record);
    }

    protected IActionResult CreateIn(string key, JsonObject body)
    {
        var state = Store.Get();
        var array = ArrayOf(state, key);
        body["id"] = NextId(array);
        if (body["createdAt"] is null) body["createdAt"] = DateTime.UtcNow.ToString("o");
        array.Add(body);
        state[key] = array;
        Store.Replace(state);
        return Json(body);
    }

    protected IActionResult EditIn(string key, int id, JsonObject body)
    {
        var state = Store.Get();
        var record = FindById(ArrayOf(state, key), id);
        if (record is null) return NotFound();
        MergeInto(record, body);
        Store.Replace(state);
        return Json(record);
    }

    protected IActionResult DeleteFrom(string key, int id)
    {
        var state = Store.Get();
        var array = ArrayOf(state, key);
        var record = FindById(array, id);
        if (record is null) return NotFound();
        array.Remove(record);
        Store.Replace(state);
        return Json(Store.Get());
    }
}

/// <summary>Master records — GET /MasterRecords/Index, Details/{id}, Create, Edit/{id}, Delete/{id}.</summary>
public sealed class MasterRecordsController : StoreController
{
    public MasterRecordsController(DashboardStore store) : base(store) { }

    [HttpGet] public IActionResult Index() => ListOf("masterRecords");
    [HttpGet] public IActionResult Details(int id) => DetailsOf("masterRecords", id);
    [HttpGet] public IActionResult Create() => Json(new JsonObject());
    [HttpPost] public IActionResult Create([FromBody] JsonObject body) => CreateIn("masterRecords", body);
    [HttpGet] public IActionResult Edit(int id) => DetailsOf("masterRecords", id);
    [HttpPost] public IActionResult Edit(int id, [FromBody] JsonObject body) => EditIn("masterRecords", id, body);
    [HttpPost] public IActionResult Delete(int id) => DeleteFrom("masterRecords", id);
}

/// <summary>Transactions — the subsidiary/ledger detail lines.</summary>
public sealed class TransactionsController : StoreController
{
    public TransactionsController(DashboardStore store) : base(store) { }

    [HttpGet] public IActionResult Index() => ListOf("transactions");
    [HttpGet] public IActionResult Details(int id) => DetailsOf("transactions", id);
    [HttpGet] public IActionResult Create() => Json(new JsonObject());
    [HttpPost] public IActionResult Create([FromBody] JsonObject body) => CreateIn("transactions", body);
    [HttpGet] public IActionResult Edit(int id) => DetailsOf("transactions", id);
    [HttpPost] public IActionResult Edit(int id, [FromBody] JsonObject body) => EditIn("transactions", id, body);
    [HttpPost] public IActionResult Delete(int id) => DeleteFrom("transactions", id);
}

/// <summary>Activity entries — the activity log.</summary>
public sealed class ActivityController : StoreController
{
    public ActivityController(DashboardStore store) : base(store) { }

    [HttpGet] public IActionResult Index() => ListOf("activity");
    [HttpGet] public IActionResult Details(int id) => DetailsOf("activity", id);
    [HttpGet] public IActionResult Create() => Json(new JsonObject());
    [HttpPost] public IActionResult Create([FromBody] JsonObject body) => CreateIn("activity", body);
    [HttpGet] public IActionResult Edit(int id) => DetailsOf("activity", id);
    [HttpPost] public IActionResult Edit(int id, [FromBody] JsonObject body) => EditIn("activity", id, body);
    [HttpPost] public IActionResult Delete(int id) => DeleteFrom("activity", id);
}

/// <summary>
/// Linked records — they live underneath their master record in the
/// payload, so Index flattens them and Create needs the masterId of
/// the master they belong to.
/// </summary>
public sealed class LinkedRecordsController : StoreController
{
    public LinkedRecordsController(DashboardStore store) : base(store) { }

    private JsonArray AllLinked(JsonObject state)
    {
        var all = new JsonArray();
        foreach (var master in ArrayOf(state, "masterRecords"))
        {
            if (master?["linked"] is JsonArray linked)
            {
                foreach (var item in linked)
                {
                    all.Add(item?.DeepClone());
                }
            }
        }
        return all;
    }

    private (JsonObject State, JsonObject? Master, JsonObject? Record) Locate(int id)
    {
        var state = Store.Get();
        foreach (var node in ArrayOf(state, "masterRecords"))
        {
            var master = node as JsonObject;
            if (master?["linked"] is JsonArray linked)
            {
                var record = FindById(linked, id);
                if (record is not null) return (state, master, record);
            }
        }
        return (state, null, null);
    }

    [HttpGet] public IActionResult Index() => Json(AllLinked(Store.Get()));

    [HttpGet]
    public IActionResult Details(int id)
    {
        var (_, _, record) = Locate(id);
        return record is null ? NotFound() : Json(record);
    }

    [HttpGet] public IActionResult Create() => Json(new JsonObject());

    [HttpPost]
    public IActionResult Create([FromBody] JsonObject body)
    {
        var masterId = body["masterId"]?.GetValue<int>() ?? 0;
        var state = Store.Get();
        var master = FindById(ArrayOf(state, "masterRecords"), masterId);
        if (master is null) return NotFound();
        var linked = master["linked"] as JsonArray ?? new JsonArray();
        body.Remove("masterId");
        body["id"] = NextId(AllLinked(state));
        linked.Add(body);
        master["linked"] = linked;
        Store.Replace(state);
        return Json(body);
    }

    [HttpGet] public IActionResult Edit(int id) => Details(id);

    [HttpPost]
    public IActionResult Edit(int id, [FromBody] JsonObject body)
    {
        var (state, _, record) = Locate(id);
        if (record is null) return NotFound();
        MergeInto(record, body);
        Store.Replace(state);
        return Json(record);
    }

    [HttpPost]
    public IActionResult Delete(int id)
    {
        var (state, master, record) = Locate(id);
        if (master is null || record is null) return NotFound();
        (master["linked"] as JsonArray)?.Remove(record);
        Store.Replace(state);
        return Json(Store.Get());
    }
}
