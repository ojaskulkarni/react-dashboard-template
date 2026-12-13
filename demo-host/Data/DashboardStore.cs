using System.Text.Json;
using System.Text.Json.Nodes;

namespace DemoHost.Data;

/// <summary>
/// Demo-copy persistence. The whole dashboard payload — the data plus
/// the layout state (library/INTEGRATION.md sections 4-5) — lives in
/// one JSON file, App_Data/dashboard-state.json, the same "one row"
/// idea the reference implementation uses, as a file. First run seeds
/// it from <see cref="Seed"/>. Thread-safe via a lock; the demo copy
/// is single-user by design. The login copy swaps this class for a
/// database-backed store behind the same two operations.
/// </summary>
public sealed class DashboardStore
{
    private readonly string _path;
    private readonly object _gate = new();
    private JsonObject _state;

    public DashboardStore(IWebHostEnvironment env)
    {
        var dir = Path.Combine(env.ContentRootPath, "App_Data");
        Directory.CreateDirectory(dir);
        _path = Path.Combine(dir, "dashboard-state.json");
        if (File.Exists(_path))
        {
            _state = JsonNode.Parse(File.ReadAllText(_path)) as JsonObject ?? Seed.Create();
            RefreshBuiltinTemplates();
        }
        else
        {
            _state = Seed.Create();
            Save();
        }
    }

    /// <summary>
    /// Built-in templates are code-defined content (they ship with the
    /// app, in <see cref="Seed"/>), not user data: refresh them from
    /// the seed on load, so a state file written by an older build
    /// picks up new or changed built-ins. Custom templates and every
    /// other part of the saved state are left untouched. The refreshed
    /// list becomes durable on the next save, like any other state.
    /// </summary>
    private void RefreshBuiltinTemplates()
    {
        if (Seed.Create()["builtinTemplates"] is JsonArray builtins)
        {
            _state["builtinTemplates"] = builtins.DeepClone();
        }
    }

    /// <summary>The full payload, as getDashboard returns it.</summary>
    public JsonObject Get()
    {
        lock (_gate)
        {
            return (JsonObject)_state.DeepClone();
        }
    }

    /// <summary>
    /// saveLayout semantics: only the fields present in the patch are
    /// written; the rest of the saved state is untouched.
    /// </summary>
    public void Merge(JsonObject patch)
    {
        lock (_gate)
        {
            foreach (var (key, value) in patch)
            {
                _state[key] = value?.DeepClone();
            }
            _state["updatedAt"] = DateTime.UtcNow.ToString("o");
            Save();
        }
    }

    /// <summary>Replaces the whole payload (record mutations rewrite the data arrays).</summary>
    public void Replace(JsonObject state)
    {
        lock (_gate)
        {
            _state = state;
            _state["updatedAt"] = DateTime.UtcNow.ToString("o");
            Save();
        }
    }

    private void Save()
    {
        File.WriteAllText(_path, _state.ToJsonString(new JsonSerializerOptions { WriteIndented = true }));
    }
}
